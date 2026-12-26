//! The connections of the daemon, and its end. Each connection has a thread, and reads and writes block.

use std::any::Any;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use std::{process, thread};

use aula_daemon_contract::{Answer, Place, Request, Run, Running, Status, Stream, read, write};
use aula_runtime::{Disk, Files, Kept, Module, Program, RunError, RunStop};

use crate::log::Log;
use crate::{machine, remote, system};

/// The stack of the thread of a command: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// The time between two looks at the program file while no command comes.
const LOOK: Duration = Duration::from_secs(10);

/// What the program gives its daemon.
pub struct Daemon {
    /// The JavaScript of the commands.
    pub modules: BTreeMap<String, Module>,
    /// The name of the module that exports `run`.
    pub entry: &'static str,
    /// The files of a command: those of the release, and for each other path those of the `Disk`, which has the umask of
    /// the client.
    pub files: Box<dyn Fn(Disk) -> Arc<dyn Files> + Send + Sync>,
    /// The program file of this process. `tsc` is `typescript/tsc` next to it.
    pub program: PathBuf,
    /// The build id of the program.
    pub build_id: String,
    /// The version of TypeScript of the program.
    pub typescript: &'static str,
    /// The socket of this daemon, and the files next to it.
    pub place: Place,
    /// The daemon ends when no command ran for this time.
    pub idle: Duration,
    /// The most time of a step of the code (`Program::step`).
    pub step: Duration,
}

/// Which file is at a path: the number of its disk and its own number.
type FileId = (u64, u64);

fn file_id(path: &Path) -> io::Result<FileId> {
    let found = fs::metadata(path)?;
    Ok((found.dev(), found.ino()))
}

struct Shared {
    daemon: Daemon,
    kept: Arc<Kept>,
    /// The program file and the file of the socket at the start.
    program: FileId,
    socket: FileId,
    state: Mutex<State>,
    /// `state` changed.
    changed: Condvar,
    log: Log,
}

struct State {
    /// The commands that run, by their number.
    running: BTreeMap<u64, Command>,
    last: u64,
    /// The end of the last command, or the start of the daemon.
    quiet_since: Instant,
    /// Why the daemon ends. It then starts no command.
    leaving: Option<&'static str>,
    /// The clients of `Request::Stop`. The end of the daemon closes their connections.
    stopping: Vec<UnixStream>,
}

struct Command {
    shown: Running,
    stop: RunStop,
    client: UnixStream,
}

impl Daemon {
    /// Runs the commands of the clients that connect to `listener`, the socket at `place`, until the daemon ends. Its
    /// lines go to `log`.
    ///
    /// # Errors
    ///
    /// The program file or the socket is not there, or the system starts no thread.
    pub fn serve(self, listener: UnixListener, log: impl Write + Send + 'static) -> io::Result<()> {
        let shared = Arc::new(Shared {
            kept: Arc::new(Kept::new(machine::cores()?)),
            program: file_id(&self.program)?,
            socket: file_id(&self.place.socket)?,
            daemon: self,
            state: Mutex::new(State {
                running: BTreeMap::new(),
                last: 0,
                quiet_since: Instant::now(),
                leaving: None,
                stopping: Vec::new(),
            }),
            changed: Condvar::new(),
            log: Log::new(log),
        });
        let Daemon { build_id, program, .. } = &shared.daemon;
        let pid = process::id();
        shared.log.line(&format!("started: pid {pid}, build {build_id}, {}", program.display()));
        let accepts = Arc::clone(&shared);
        thread::Builder::new().spawn(move || accept(&accepts, &listener))?;
        let why = shared.until_the_end();
        shared.log.line(&format!("ended: {why}"));
        // The clients of the stop see the end now.
        shared.state().stopping.clear();
        Ok(())
    }
}

impl Shared {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether the file at the path of the program is another one now, or is gone.
    fn replaced(&self) -> bool {
        file_id(&self.daemon.program).ok() != Some(self.program)
    }

    /// Waits until the daemon leaves and no command runs: the reason. While no command runs, it looks for a reason.
    fn until_the_end(&self) -> &'static str {
        loop {
            let state = self.state();
            let quiet = state.running.is_empty();
            if let Some(why) = state.leaving.filter(|_| quiet) {
                return why;
            }
            let left = self.daemon.idle.saturating_sub(state.quiet_since.elapsed());
            let why = if !quiet {
                None
            } else if self.replaced() {
                Some("the program file was replaced")
            } else if left.is_zero() {
                Some("idle")
            } else {
                None
            };
            if let Some(why) = why {
                drop(state);
                self.close_door(why);
                continue;
            }
            let wait = if quiet { left.min(LOOK) } else { LOOK };
            drop(self.changed.wait_timeout(state, wait).unwrap_or_else(PoisonError::into_inner));
        }
    }

    /// The daemon starts no command from now on, and it ends when no command runs. The first call removes its socket
    /// before a client can see that the daemon ends: a client that connects again finds no daemon or a newer one.
    fn close_door(&self, why: &'static str) {
        let Place { socket, lock, .. } = &self.daemon.place;
        let lock = File::options().create(true).append(true).mode(0o600).open(lock);
        let locked = lock.and_then(|lock| lock.lock().map(|()| lock));
        let mut state = self.state();
        if state.leaving.is_some() {
            return;
        }
        // Not the socket of a newer daemon.
        let removed = locked.as_ref().map_err(ToString::to_string).and_then(|_| {
            let own = file_id(socket).is_ok_and(|found| found == self.socket);
            if own { fs::remove_file(socket).map_err(|error| error.to_string()) } else { Ok(()) }
        });
        if let Err(error) = removed {
            self.log.line(&format!("the socket stays: {error}"));
        }
        state.leaving = Some(why);
        drop(state);
        self.changed.notify_all();
    }

    fn status(&self) -> Status {
        let Daemon { build_id, typescript, place, .. } = &self.daemon;
        Status {
            pid: process::id(),
            build_id: build_id.clone(),
            typescript: (*typescript).to_owned(),
            log: place.log.display().to_string(),
            running: self.state().running.values().map(|one| one.shown.clone()).collect(),
        }
    }

    /// Stops each command. `client` asked for it, and sees the end of the daemon.
    fn stop_all(&self, client: UnixStream) {
        let mut state = self.state();
        state.stopping.push(client);
        for command in state.running.values() {
            command.stop.stop();
            // The command can wait for a client that does not read its output.
            let _ = command.client.shutdown(Shutdown::Both);
        }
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
            shared.log.line(&format!("a client got no answer: {error}"));
            thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Does the request of one client. A connection that breaks needs no answer.
fn connection(shared: &Shared, mut client: UnixStream) {
    let done = match read::<Request>(&mut client) {
        Ok(Some(Request::Run(run))) => command(shared, client, run),
        Ok(Some(Request::Status)) => write(&mut client, &Answer::Status(shared.status())),
        Ok(Some(Request::Stop)) => {
            shared.close_door("stop");
            let answered = write(&mut client, &Answer::Stopping);
            shared.stop_all(client);
            answered
        }
        Ok(None) => Ok(()),
        Err(error) => Err(error),
    };
    if let Err(error) = done {
        shared.log.line(&format!("a client got no answer: {error}"));
    }
}

/// Runs the command `run` of `client`. A daemon that ends closes the connection with no answer, and the client connects
/// again.
fn command(shared: &Shared, mut client: UnixStream, run: Run) -> io::Result<()> {
    if !system::same(&client) {
        shared.log.line("refused: a client that does not see the files of the daemon");
        return write(&mut client, &Answer::OtherSystem);
    }
    if shared.replaced() {
        shared.close_door("the program file was replaced");
        return write(&mut client, &Answer::OtherProgram);
    }
    let stop = RunStop::default();
    let shown = Running { cwd: run.cwd.clone(), args: run.args.clone() };
    let entry = Command { shown, stop: stop.clone(), client: client.try_clone()? };
    let (for_output, mut for_watch) = (client.try_clone()?, client.try_clone()?);
    let number = {
        let mut state = shared.state();
        if state.leaving.is_some() {
            return Ok(());
        }
        state.last += 1;
        let number = state.last;
        state.running.insert(number, entry);
        number
    };
    let start = Instant::now();
    shared.log.line(&format!("run {number}: {}: aula {}", run.cwd, run.args.join(" ")));
    let code = thread::scope(|scope| {
        // The client sends no second message: the read ends when the connection closes.
        scope.spawn(|| {
            let _ = for_watch.read(&mut [0]);
            stop.stop();
        });
        let code = match execute(shared, run, for_output, &stop) {
            Ok(code) => Some(code),
            Err(RunError::Stopped) => None,
            Err(error) => {
                let text = format!("{error}\n");
                let _ = write(&mut client, &Answer::Out { to: Stream::Stderr, text });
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
    shared.log.line(&match code {
        Some(code) => {
            format!("run {number}: ended with {code} in {} ms", start.elapsed().as_millis())
        }
        None => format!("run {number}: stopped"),
    });
    let mut state = shared.state();
    state.running.remove(&number);
    state.quiet_since = Instant::now();
    let quiet = state.running.is_empty();
    drop(state);
    if quiet {
        shared.kept.trim();
    }
    shared.changed.notify_all();
    Ok(())
}

/// The exit code of the command. A panic is an error of the command: the panic hook wrote its place to the log.
fn execute(shared: &Shared, run: Run, client: UnixStream, stop: &RunStop) -> Result<i32, RunError> {
    let Daemon { modules, entry, step, place, .. } = &shared.daemon;
    let ran = catch_unwind(AssertUnwindSafe(|| {
        let args = run.args.clone();
        let (remote, limits) = remote::of(&shared.daemon, run, client)
            .map_err(|error| RunError::Code(error.to_string()))?;
        let kept = Arc::clone(&shared.kept);
        let program = Program { modules, entry, limits, step: *step, kept, stop: stop.clone() };
        program.run(&args, remote)
    }));
    ran.unwrap_or_else(|panic| {
        let (why, log) = (text_of_panic(&*panic), place.log.display());
        Err(RunError::Code(format!("a defect of aula: {why}\nthe log: {log}")))
    })
}

fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}
