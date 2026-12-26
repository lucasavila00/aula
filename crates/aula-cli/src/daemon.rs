//! `aula daemon`: the process that stays open and runs the commands of its clients (`run`), its status and its stop.

use std::error::Error;
use std::fs;
use std::io::{self, ErrorKind};
use std::os::fd::{AsFd, RawFd};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use std::{env, iter};

use aula_daemon::Daemon;
use aula_daemon_contract::{Answer, Place, Request, build_id, folder, read, write};
use nix::sys::signal::{SigHandler, Signal, signal};
use rustix::fs::Mode;
use rustix::process::{Resource, Rlimit, getrlimit, setrlimit, setsid, umask};

use crate::release::{self, ENTRY, Release};
use crate::{STEP, fix_time_zone_and_language, lower_priority, variables};

/// The version of the TypeScript next to the program.
const TYPESCRIPT: &str = env!("AULA_TYPESCRIPT");

/// The daemon ends when no command ran for this time.
const IDLE: Duration = Duration::from_secs(600);

/// The open files that the daemon needs at most. macOS starts a process with 256.
const FILES: u64 = 10_240;

const NO_DAEMON: &str = "no aula daemon runs for this build";

/// Runs `aula daemon <args>`: the exit code.
pub fn command(args: &[String]) -> Result<i32, Box<dyn Error>> {
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["run", socket] => run(Path::new(socket)),
        ["status"] => status(),
        ["stop"] => stop(),
        _ => Err("error: aula daemon takes status or stop".into()),
    }
}

/// The daemon. A command starts it: its stdin is the socket `socket`, on which clients can connect already.
fn run(socket: &Path) -> Result<i32, Box<dyn Error>> {
    close_other_files()?;
    let listener = UnixListener::from(io::stdin().as_fd().try_clone_to_owned()?);
    if listener.local_addr().is_err() {
        return Err("error: aula daemon run is started by an aula command".into());
    }
    leave_the_client()?;
    fix_time_zone_and_language();
    let program = env::current_exe()?.canonicalize()?;
    let daemon = Daemon {
        modules: release::modules()?,
        entry: ENTRY,
        files: Box::new(|disk| Arc::new(Release(disk))),
        build_id: build_id(&program)?,
        program,
        typescript: TYPESCRIPT,
        place: Place::beside(socket),
        idle: IDLE,
        step: STEP,
        give_back,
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
    rustix::stdio::dup2_stdin(fs::File::open("/dev/null")?)?;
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

/// The daemon of this build. `None`: no daemon runs.
fn connect() -> Result<Option<UnixStream>, Box<dyn Error>> {
    let program = env::current_exe()?.canonicalize()?;
    let folder = folder(&variables(), &env::temp_dir())?;
    let Place { socket, .. } = Place::of(&folder, &build_id(&program)?)?;
    match UnixStream::connect(&socket) {
        Ok(stream) => Ok(Some(stream)),
        Err(error)
            if [ErrorKind::NotFound, ErrorKind::ConnectionRefused].contains(&error.kind()) =>
        {
            Ok(None)
        }
        Err(error) => {
            Err(format!("error: aula cannot open its socket {}: {error}", socket.display()).into())
        }
    }
}

/// Prints this build and what its daemon does. The exit code is 1 when no daemon runs.
fn status() -> Result<i32, Box<dyn Error>> {
    println!("build {}", build_id(&env::current_exe()?.canonicalize()?)?);
    println!("typescript {TYPESCRIPT}");
    let Some(mut daemon) = connect()? else {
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
    let Some(mut daemon) = connect()? else {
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
