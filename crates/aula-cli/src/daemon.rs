//! `aula daemon`: the process that stays open and runs the commands of its clients (`run`), its status and its stop.

use std::error::Error;
use std::fs::{self, File, Permissions};
use std::io::{self, ErrorKind};
use std::os::fd::{AsFd, OwnedFd, RawFd};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use std::{env, iter};

use aula_runtime::daemon::contract::{Answer, Place, Request, build_id, read, write};
use aula_runtime::daemon::{Commands, Daemon};
use nix::sys::signal::{SigHandler, Signal, signal};
use rustix::fs::Mode;
use rustix::process::{Resource, Rlimit, getrlimit, setrlimit, setsid, umask};
use rustix::stdio::{dup2_stdin, dup2_stdout};

use crate::environment::{environment, socket_folder};
use crate::release::{self, ENTRY, Release};
use crate::{STEP, fix_time_zone_and_language, lower_priority};

/// The version of the TypeScript next to the program.
const TYPESCRIPT: &str = env!("AULA_TYPESCRIPT");

/// The daemon ends when no command ran for this time: it uses about 200 MB while it waits.
const IDLE: Duration = Duration::from_secs(600);

/// The open files that the daemon needs at most. macOS starts a process with 256.
const FILES: u64 = 10_240;

const NO_DAEMON: &str = "no aula daemon runs for this build";

/// Runs `aula daemon <args>`: the exit code.
pub fn command(args: &[String]) -> Result<i32, Box<dyn Error>> {
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["run", "--once"] => once(),
        ["run", socket, max_memory] => run(Path::new(socket), max_memory.parse()?),
        ["status"] => status(),
        ["stop"] => stop(),
        _ => Err("error: aula daemon takes status or stop".into()),
    }
}

/// The daemon. A command starts it: its stdin is the socket `socket`, on which clients can connect already.
/// The process has at most `max_memory` bytes.
fn run(socket: &Path, max_memory: u64) -> Result<i32, Box<dyn Error>> {
    close_other_files()?;
    let listener = UnixListener::from(io::stdin().as_fd().try_clone_to_owned()?);
    if listener.local_addr().is_err() {
        return Err("error: aula daemon run is started by an aula command".into());
    }
    leave_the_client()?;
    fix_time_zone_and_language();
    let program = program()?;
    let daemon = Daemon {
        commands: commands(program)?,
        typescript: TYPESCRIPT,
        place: Place::beside(socket),
        max_memory,
        idle: IDLE,
        give_back,
        now: SystemTime::now,
    };
    daemon.serve(listener, io::stderr())?;
    Ok(0)
}

/// Gives the free memory of the allocator back to the system. The allocator itself does it only while the program asks for
/// memory.
#[cfg(target_os = "linux")]
#[expect(unsafe_code, reason = "a function of C")]
fn give_back() {
    // SAFETY: each thread can call it at each time. It frees no memory that is in use.
    unsafe { libmimalloc_sys::mi_collect(true) };
}

/// The program for macOS has the allocator of the system.
#[cfg(not(target_os = "linux"))]
const fn give_back() {}

/// Closes each open file but stdin, stdout and stderr. A pipe of the first client that stays open makes the caller of
/// that client wait with no end.
#[expect(unsafe_code, reason = "no value of this process has the files: they come from the client")]
fn close_other_files() -> io::Result<()> {
    let mut numbers = Vec::new();
    for file in fs::read_dir("/dev/fd")? {
        numbers.extend(file?.file_name().to_str().and_then(|name| name.parse::<RawFd>().ok()));
    }
    for number in numbers.into_iter().filter(|number| *number > 2) {
        // SAFETY: the process just started, and no value of it has an open file. The one of `read_dir` is closed, and
        // then this does nothing.
        unsafe { rustix::io::close(number) };
    }
    Ok(())
}

/// Takes nothing else from the client that started this process: not its terminal, its folder, its signals, its umask or
/// its limits.
#[expect(unsafe_code, reason = "the system has no safe function to set a signal")]
fn leave_the_client() -> Result<(), Box<dyn Error>> {
    // The socket has a new number now. A program that the daemon starts must not get it.
    dup2_stdin(File::open("/dev/null")?)?;
    // The signals of the terminal do not reach a new session.
    setsid()?;
    env::set_current_dir("/")?;
    for one in [Signal::SIGHUP, Signal::SIGINT, Signal::SIGQUIT, Signal::SIGTERM] {
        // A client under `nohup` gives its ignored signals.
        // SAFETY: the default of the system is no function of this process.
        unsafe { signal(one, SigHandler::SigDfl) }?;
    }
    // Each command has the umask of its client.
    umask(Mode::empty());
    let Rlimit { current, maximum } = getrlimit(Resource::Nofile);
    let most = maximum.map_or(FILES, |maximum| maximum.min(FILES));
    if current.is_some_and(|current| current < most) {
        setrlimit(Resource::Nofile, Rlimit { current: Some(most), maximum })?;
    }
    lower_priority()?;
    Ok(())
}

/// Runs the one command of the process that started this one, on its stdin and its stdout.
fn once() -> Result<i32, Box<dyn Error>> {
    let from = File::from(io::stdin().as_fd().try_clone_to_owned()?);
    let to = File::from(io::stdout().as_fd().try_clone_to_owned()?);
    // Nothing else in this process, and no program that it starts, reads or writes the messages.
    dup2_stdin(File::open("/dev/null")?)?;
    dup2_stdout(io::stderr())?;
    fix_time_zone_and_language();
    lower_priority()?;
    commands(program()?)?.once(from, to)?;
    Ok(0)
}

/// What runs the commands of the program file `program`.
fn commands(program: PathBuf) -> Result<Commands, Box<dyn Error>> {
    Ok(Commands {
        modules: release::modules()?,
        entry: ENTRY,
        version: release::version()?,
        build_id: build_id(&program)?,
        files: Box::new(|files| Arc::new(Release(files))),
        program,
        step: STEP,
    })
}

/// The program file of this process, with no link.
pub fn program() -> io::Result<PathBuf> {
    env::current_exe()?.canonicalize()
}

/// A connection to the daemon at `place`. `None`: no daemon runs.
fn connect(place: &Place) -> io::Result<Option<UnixStream>> {
    match UnixStream::connect(&place.socket) {
        Ok(stream) => Ok(Some(stream)),
        Err(error)
            if [ErrorKind::NotFound, ErrorKind::ConnectionRefused].contains(&error.kind()) =>
        {
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

/// A connection to the daemon at `place`. It starts the daemon of `program`, with at most `max_memory` bytes, when none runs.
pub fn connect_or_start(place: &Place, program: &Path, max_memory: u64) -> io::Result<UnixStream> {
    place.make_folder()?;
    if let Some(stream) = connect(place)? {
        return Ok(stream);
    }
    let lock = File::options().create(true).append(true).mode(0o600).open(&place.lock)?;
    // It waits for another command that starts the daemon.
    lock.lock()?;
    if let Some(stream) = connect(place)? {
        return Ok(stream);
    }
    start(place, program, max_memory)?;
    UnixStream::connect(&place.socket)
}

/// Starts the daemon of `program`. The caller has the lock of `place`, and no daemon listens. The socket is there before
/// the daemon starts, so a connection waits for the daemon.
fn start(place: &Place, program: &Path, max_memory: u64) -> io::Result<()> {
    // The socket of a daemon that was killed.
    or_not_there(fs::remove_file(&place.socket))?;
    let listener = UnixListener::bind(&place.socket)?;
    fs::set_permissions(&place.socket, Permissions::from_mode(0o600))?;
    // The log of the last daemon stays: it can have the error that ended it.
    or_not_there(fs::rename(&place.log, place.log.with_extension("log.old")))?;
    let log = File::options().create(true).append(true).mode(0o600).open(&place.log)?;
    Command::new(program)
        .args(["daemon", "run"])
        .arg(&place.socket)
        .arg(max_memory.to_string())
        .env_clear()
        // A panic in the log has its backtrace.
        .env("RUST_BACKTRACE", "1")
        .current_dir("/")
        .stdin(OwnedFd::from(listener))
        .stdout(log.try_clone()?)
        .stderr(log)
        .spawn()?;
    Ok(())
}

/// A file that is not there is no error.
fn or_not_there(done: io::Result<()>) -> io::Result<()> {
    match done {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// The daemon of this build. `None`: no daemon runs.
fn running() -> Result<Option<UnixStream>, Box<dyn Error>> {
    let place = Place::of(&socket_folder(&environment()?), &build_id(&program()?)?)?;
    connect(&place).map_err(|error| {
        format!("error: aula cannot open its socket {}: {error}", place.socket.display()).into()
    })
}

/// Prints this build and what its daemon does. The exit code is 1 when no daemon runs.
fn status() -> Result<i32, Box<dyn Error>> {
    println!("build {}", build_id(&program()?)?);
    println!("typescript {TYPESCRIPT}");
    let Some(mut daemon) = running()? else {
        println!("{NO_DAEMON}");
        return Ok(1);
    };
    write(&mut daemon, &Request::Status)?;
    let Some(Answer::Status(status)) = read(&mut daemon)? else {
        return Err("error: the aula daemon ended".into());
    };
    println!("pid {}", status.pid);
    println!("log {}", status.log);
    for command in status.running {
        println!("running: {}: aula {}", command.cwd, command.args.join(" "));
    }
    Ok(0)
}

/// Ends the daemon, and waits for its end.
fn stop() -> Result<i32, Box<dyn Error>> {
    let Some(mut daemon) = running()? else {
        println!("{NO_DAEMON}");
        return Ok(0);
    };
    write(&mut daemon, &Request::Stop)?;
    // `Answer::Stopping`, and then the end of the connection.
    for answer in iter::from_fn(|| read::<Answer>(&mut daemon).transpose()) {
        answer?;
    }
    println!("the aula daemon stopped");
    Ok(0)
}
