//! The connections of the daemon, and its end. Each connection has a thread, and reads and writes block.

use std::any::Any;
use std::collections::BTreeMap;
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use std::{process, thread};

use aula_daemon_contract::{Answer, Output, Request, Run, Running, Status, read, write};
use aula_runtime::{Files, Kept, Limits, Module, Program, RunError, RunStop};

use crate::machine;
use crate::remote::Remote;

/// The stack of the thread of a command: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// What a daemon runs, and when it ends.
pub struct Daemon {
    /// The JavaScript of the commands.
    pub modules: BTreeMap<String, Module>,
    /// The name of the module that exports `run`.
    pub entry: &'static str,
    /// The files of each command.
    pub files: Arc<dyn Files>,
    /// The program `tsc`, with the types of the language in its folder.
    pub tsc: PathBuf,
    /// The cores of the computer that the commands share.
    pub cores: u32,
    /// The daemon ends when no command ran for this time.
    pub idle: Duration,
}

struct Shared {
    daemon: Daemon,
    kept: Arc<Kept>,
    state: Mutex<State>,
    /// `state` changed.
    changed: Condvar,
    log: Mutex<Box<dyn Write + Send>>,
}

struct State {
    /// The commands that run, by their number.
    running: BTreeMap<u64, Command>,
    last_command: u64,
    /// The clients of `Request::Stop` that have no answer yet.
    stops: usize,
    /// The end of the last command, or the start of the daemon.
    quiet_since: Instant,
    /// The daemon ends, and starts no command.
    ends: bool,
}

struct Command {
    shown: Running,
    stop: RunStop,
    client: UnixStream,
}

impl Daemon {
    /// Runs the commands of the clients that connect to `listener`, until the daemon ends. `leave` runs one time, before
    /// a client can see that the daemon ends: after it, a new client must not find this listener. The lines of the log
    /// go to `log`.
    ///
    /// # Errors
    ///
    /// `leave` fails, or the system starts no thread.
    pub fn serve(
        self,
        listener: UnixListener,
        leave: impl FnOnce() -> io::Result<()>,
        log: impl Write + Send + 'static,
    ) -> io::Result<()> {
        let shared = Arc::new(Shared {
            kept: Arc::new(Kept::new(self.cores)),
            daemon: self,
            state: Mutex::new(State {
                running: BTreeMap::new(),
                last_command: 0,
                stops: 0,
                quiet_since: Instant::now(),
                ends: false,
            }),
            changed: Condvar::new(),
            log: Mutex::new(Box::new(log)),
        });
        shared.log(&format!("started: pid {}", process::id()));
        let accepts = Arc::clone(&shared);
        thread::Builder::new().spawn(move || accept(&accepts, &listener))?;
        let why = shared.wait_for_end(leave)?;
        shared.stop_all();
        shared.log(&format!("ended: {why}"));
        Ok(())
    }
}

impl Shared {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn log(&self, line: &str) {
        let mut log = self.log.lock().unwrap_or_else(PoisonError::into_inner);
        // A log that takes no line does not stop the commands.
        let _ = writeln!(log, "{line}").and_then(|()| log.flush());
    }

    /// Waits until a client asks for the stop, or until no command ran for `idle`. Then it runs `leave`, and no command
    /// starts from now on. It gives the reason.
    fn wait_for_end(&self, leave: impl FnOnce() -> io::Result<()>) -> io::Result<&'static str> {
        let mut state = self.state();
        let why = loop {
            if state.stops > 0 {
                break "a client asked for it";
            }
            state = if state.running.is_empty() {
                let left = self.daemon.idle.saturating_sub(state.quiet_since.elapsed());
                if left.is_zero() {
                    break "no command ran";
                }
                self.changed.wait_timeout(state, left).unwrap_or_else(PoisonError::into_inner).0
            } else {
                self.changed.wait(state).unwrap_or_else(PoisonError::into_inner)
            };
        };
        // With the lock: no command starts between the two.
        leave()?;
        state.ends = true;
        Ok(why)
    }

    /// Stops the commands that run. It waits for their end, and for the answers to the clients that asked for the stop.
    fn stop_all(&self) {
        self.changed.notify_all();
        let state = self.state();
        for command in state.running.values() {
            command.stop.stop();
            // A command can wait for a client that does not read its output.
            let _ = command.client.shutdown(Shutdown::Both);
        }
        let busy = |state: &mut State| !state.running.is_empty() || state.stops > 0;
        drop(self.changed.wait_while(state, busy).unwrap_or_else(PoisonError::into_inner));
    }
}

/// Gives each connection a thread.
fn accept(shared: &Arc<Shared>, listener: &UnixListener) {
    for client in listener.incoming() {
        let of_client = Arc::clone(shared);
        let started = client.and_then(|client| {
            let work = move || connection(&of_client, client);
            thread::Builder::new().stack_size(STACK).spawn(work)
        });
        if let Err(error) = started {
            // Too many open files, or too many threads: some end when a command ends.
            shared.log(&format!("a client got no answer: {error}"));
            thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Does the request of one client. A connection that breaks needs no answer.
fn connection(shared: &Shared, mut client: UnixStream) {
    match read::<Request>(&mut client) {
        Ok(Some(Request::Run(run))) => run_command(shared, client, &run),
        Ok(Some(Request::Status)) => {
            let running = shared.state().running.values().map(|one| one.shown.clone()).collect();
            let _ = write(&mut client, &Answer::Status(Status { pid: process::id(), running }));
        }
        Ok(Some(Request::Stop)) => {
            let mut state = shared.state();
            state.stops += 1;
            shared.changed.notify_all();
            let busy = |state: &mut State| !state.ends || !state.running.is_empty();
            drop(shared.changed.wait_while(state, busy).unwrap_or_else(PoisonError::into_inner));
            let _ = write(&mut client, &Answer::Stopped);
            shared.state().stops -= 1;
            shared.changed.notify_all();
        }
        Ok(None) => {}
        Err(error) => shared.log(&format!("a client sent no request: {error}")),
    }
}

/// Runs the command of `client`. A daemon that ends closes the connection with no answer.
fn run_command(shared: &Shared, mut client: UnixStream, run: &Run) {
    let stop = RunStop::default();
    let clients =
        client.try_clone().and_then(|a| Ok((a, client.try_clone()?, client.try_clone()?)));
    let (for_stop, for_output, mut for_watch) = match clients {
        Ok(clients) => clients,
        Err(error) => return shared.log(&format!("a client got no answer: {error}")),
    };
    let number = {
        let mut state = shared.state();
        if state.ends {
            return;
        }
        state.last_command += 1;
        let shown = Running { args: run.args.clone(), cwd: run.cwd.clone() };
        let command = Command { shown, stop: stop.clone(), client: for_stop };
        let number = state.last_command;
        state.running.insert(number, command);
        number
    };
    let start = Instant::now();
    shared.log(&format!("command {number}: aula {} in {}", run.args.join(" "), run.cwd));
    let ended = thread::scope(|scope| {
        // The client sends no second message: the read ends when the connection closes.
        scope.spawn(|| {
            let _ = for_watch.read(&mut [0]);
            stop.stop();
        });
        let ended = catch_unwind(AssertUnwindSafe(|| execute(shared, run, for_output, &stop)));
        let ended = ended.unwrap_or_else(|panic| {
            Err(RunError::Code(format!("a defect of aula: {}", text_of_panic(&*panic))))
        });
        let code = match &ended {
            Ok(code) => Some(*code),
            Err(RunError::Stopped) => None,
            Err(error) => {
                let text = format!("{error}\n");
                let _ = write(&mut client, &Answer::Output { to: Output::Stderr, text });
                Some(1)
            }
        };
        if let Some(code) = code {
            let _ = write(&mut client, &Answer::End { code });
        }
        // It ends the read of the thread above. The client still gets what is written.
        let _ = client.shutdown(Shutdown::Both);
        code
    });
    let ended = ended.map_or("stopped".to_owned(), |code| format!("exit code {code}"));
    shared.log(&format!("command {number}: {ended}, {} ms", start.elapsed().as_millis()));
    let mut state = shared.state();
    state.running.remove(&number);
    state.quiet_since = Instant::now();
    let quiet = state.running.is_empty();
    drop(state);
    if quiet {
        shared.kept.trim();
    }
    shared.changed.notify_all();
}

fn execute(
    shared: &Shared,
    run: &Run,
    client: UnixStream,
    stop: &RunStop,
) -> Result<i32, RunError> {
    let Daemon { modules, entry, files, tsc, cores, .. } = &shared.daemon;
    let program = Program {
        modules,
        entry,
        limits: Limits::Machine { memory: machine::most_memory() },
        kept: Arc::clone(&shared.kept),
        stop: stop.clone(),
    };
    let remote = Remote {
        env: Remote::env_of(run, *cores),
        stdin: run.stdin.clone(),
        client,
        files: Arc::clone(files),
        tsc: tsc.clone(),
    };
    program.run(&run.args, remote)
}

fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}
