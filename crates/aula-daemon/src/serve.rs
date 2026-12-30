//! The connections of the daemon, and its end. Each connection has a thread, and reads and writes block.

use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use std::{process, thread};

use aula_daemon_contract::{Answer, Place, Request, Run, Running, Status, read};
use aula_results::folders;
use aula_runtime::{Kept, RunStop, asset_cache};
use cached_dag::{CLEAN_EVERY, Disk, clean};

use crate::commands::{Commands, Writer, answer};
use crate::log::Log;
use crate::{Config, system};

/// The stack of the thread of a command: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// The time between two looks at the program file while no command comes.
const LOOK: Duration = Duration::from_secs(10);

/// What the program gives its daemon.
pub struct Daemon {
    /// What it runs.
    pub commands: Commands,
    /// The version of TypeScript of the program.
    pub typescript: &'static str,
    /// The socket of this daemon, and the files next to it.
    pub place: Place,
    /// The most memory of the process, in bytes. A command with another `Run::max_memory` needs another daemon.
    pub max_memory: u64,
    /// The daemon ends when no command ran for this time.
    pub idle: Duration,
    /// Gives the free memory of the process back to the system. The daemon calls it when no command runs.
    pub give_back: fn(),
    /// The clock.
    pub now: fn() -> SystemTime,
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
    /// The asset caches of the commands. Each one has a thread that cleans it.
    cleaned: Mutex<HashSet<PathBuf>>,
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
    stopping: Vec<Writer>,
}

struct Command {
    shown: Running,
    stop: RunStop,
    close: Close,
}

/// Ends a connection from any thread. A read or a write that waits for the client then ends too.
type Close = Arc<dyn Fn() + Send + Sync>;

/// A client, on a socket or on two pipes.
struct Client {
    /// It gives the request. Its end says that the client is gone.
    reader: Box<dyn Read + Send>,
    writer: Writer,
    close: Close,
    /// Whether the client sees the files that the daemon sees.
    same_system: bool,
}

impl Client {
    fn of_socket(stream: UnixStream) -> io::Result<Self> {
        let same_system = system::same(&stream);
        let (reader, closes) = (stream.try_clone()?, stream.try_clone()?);
        Ok(Self {
            reader: Box::new(reader),
            writer: Arc::new(Mutex::new(stream)),
            // An error: the client is gone.
            close: Arc::new(move || drop(closes.shutdown(Shutdown::Both))),
            same_system,
        })
    }
}

pub(crate) fn lock<T: ?Sized>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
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
            kept: Arc::new(Kept::new(
                aula_machine::cores()?,
                aula_machine::memory_within(self.max_memory),
            )),
            program: file_id(&self.commands.program)?,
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
            cleaned: Mutex::default(),
        });
        let (pid, build_id) = (process::id(), &shared.daemon.commands.build_id);
        let program = &shared.daemon.commands.program;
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
        lock(&self.state)
    }

    /// Whether the file at the path of the program is another one now, or is gone.
    fn replaced(&self) -> bool {
        file_id(&self.daemon.commands.program).ok() != Some(self.program)
    }

    /// Waits until the daemon leaves and no command runs: the reason. While no command runs, it looks for a reason.
    fn until_the_end(&self) -> &'static str {
        loop {
            self.kept.end_unused(self.daemon.idle);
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
        // Before a client can see it: the error of the client shows the log.
        self.log.line(&format!("takes no new command: {why}"));
        state.leaving = Some(why);
        drop(state);
        self.changed.notify_all();
    }

    fn status(&self) -> Status {
        let Daemon { commands, typescript, place, .. } = &self.daemon;
        Status {
            pid: process::id(),
            build_id: commands.build_id.clone(),
            typescript: (*typescript).to_owned(),
            log: place.log.display().to_string(),
            running: self.state().running.values().map(|one| one.shown.clone()).collect(),
        }
    }

    /// Stops each command. `client` asked for it, and sees the end of the daemon.
    fn stop_all(&self, client: Writer) {
        let mut state = self.state();
        state.stopping.push(client);
        for command in state.running.values() {
            command.stop.stop();
            // The command can wait for a client that does not read its output.
            (command.close)();
        }
    }
}

/// Gives each connection a thread.
fn accept(shared: &Arc<Shared>, listener: &UnixListener) {
    for client in listener.incoming() {
        let of_client = Arc::clone(shared);
        let started = client.and_then(|client| {
            let client = Client::of_socket(client)?;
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

/// Cleans the results in the asset cache `cache` now and then every 10 minutes, on a thread of its own, from the first command
/// that uses it until the end of the process. `config` is the settings file of the person.
fn keep_clean(shared: &Arc<Shared>, cache: PathBuf, config: PathBuf) {
    if !lock(&shared.cleaned).insert(cache.clone()) {
        return;
    }
    let of_job = Arc::clone(shared);
    let started = thread::Builder::new().spawn(move || {
        loop {
            // With a wrong file, it removes nothing: the person can want to keep more than the limits of aula do.
            let cleaned = Config::read(&config).and_then(|config| {
                let folders = folders(&cache, &config.cache.or_built_in());
                clean(&folders, (of_job.daemon.now)(), &Disk)
            });
            if let Err(error) = cleaned {
                of_job.log.line(&format!("the cleaning of the asset cache: {error}"));
            }
            thread::sleep(CLEAN_EVERY);
        }
    });
    if let Err(error) = started {
        shared.log.line(&format!("the asset cache is not cleaned: {error}"));
    }
}

/// Does the request of one client. A connection that breaks needs no answer.
fn connection(shared: &Arc<Shared>, mut client: Client) {
    let done = match read::<Request>(&mut client.reader) {
        Ok(Some(Request::Run(run))) => command(shared, client, *run),
        Ok(Some(Request::Status)) => answer(&client.writer, &Answer::Status(shared.status())),
        Ok(Some(Request::Stop)) => {
            shared.close_door("stop");
            let answered = answer(&client.writer, &Answer::Stopping);
            shared.stop_all(client.writer);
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
fn command(shared: &Arc<Shared>, client: Client, run: Run) -> io::Result<()> {
    let Client { reader, writer, close, same_system } = client;
    if !same_system {
        shared.log.line("refused: a client that does not see the files of the daemon");
        return answer(&writer, &Answer::OtherSystem);
    }
    if run.sandbox {
        return Err(io::Error::other("a command in a sandbox needs a daemon of its own"));
    }
    let other = if shared.replaced() {
        Some("the program file was replaced")
    } else if run.max_memory != shared.daemon.max_memory {
        Some("a command has another limits.maxMemoryGigabytes")
    } else {
        None
    };
    if let Some(why) = other {
        shared.close_door(why);
        return answer(&writer, &Answer::OtherDaemon);
    }
    let stop = RunStop::default();
    let shown = Running { cwd: run.cwd.clone(), args: run.args.clone() };
    let entry = Command { shown, stop: stop.clone(), close: Arc::clone(&close) };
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
    let config = Config::path(&run.home, &run.variables);
    keep_clean(shared, asset_cache(&run.home, &run.variables), config);
    let start = Instant::now();
    shared.log.line(&format!("run {number}: {}: aula {}", run.cwd, run.args.join(" ")));
    let watched = stop.clone();
    let (Daemon { commands, place, .. }, kept) = (&shared.daemon, &shared.kept);
    // The connection of the client also ends with `close`.
    let gone = move || watched.stop();
    let code = commands.run(kept, run, (reader, writer), &stop, gone, Some(&place.log));
    // The client still gets what is written.
    close();
    let ms = start.elapsed().as_millis();
    let mut state = shared.state();
    state.running.remove(&number);
    state.quiet_since = Instant::now();
    let quiet = state.running.is_empty();
    // After this line, the status does not have the command. The lock is still held: the line comes before that of the end
    // of the daemon.
    shared.log.line(&match &code {
        Ok(Some(code)) => format!("run {number}: ended with {code} in {ms} ms"),
        Ok(None) => format!("run {number}: stopped"),
        Err(error) => format!("run {number}: did not start: {error}"),
    });
    drop(state);
    if quiet {
        shared.kept.trim();
        (shared.daemon.give_back)();
    }
    shared.changed.notify_all();
    Ok(())
}
