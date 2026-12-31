//! A command that runs the code of a video. It runs none itself: it sends a message to a daemon, and prints the answers.
//! The messages are the same bytes for each daemon.

use std::error::Error;
use std::io::{self, ErrorKind, IsTerminal, Read, Write};
use std::path::PathBuf;
use std::process::Child;
use std::{fs, process};

use aula_runtime::Env;
use aula_runtime::command::{Command, CommandName};
use aula_runtime::daemon::Config;
use aula_runtime::daemon::contract::{Answer, Place, Request, Run, Stream, build_id, read, write};
use rustix::fs::Mode;
use rustix::process::umask;

use crate::environment::socket_folder;
use crate::{daemon, print};

/// The fix of a background process that does not start.
const OWN_PROCESS: &str = "add --isolation process to the command. It then runs in a process of its own, and starts slower.";

/// The lines of the log that an error shows.
const LOG_LINES: usize = 60;

/// A daemon that runs the command.
pub trait Runner {
    /// Opens a connection, for one command.
    fn connect(&self) -> Result<Connection, Box<dyn Error>>;
    /// The error of a command that did not get to its end.
    fn error(&self, why: Failed) -> String;
}

/// The two directions of a connection.
pub struct Connection {
    pub to: Box<dyn Write>,
    pub from: Box<dyn Read>,
    /// The process that ends with this connection.
    pub process: Option<Child>,
}

/// Why a command did not get to its end.
#[derive(Clone, Copy)]
pub enum Failed {
    /// The process ended before it ran the command.
    NotStarted,
    /// The process ended while it ran the command.
    Ended,
    /// The process does not see the files of this one.
    OtherSystem,
}

/// Runs `command` in `runner`, and prints its output: the exit code. The person wrote it as `args`. `cloud` is the origin
/// of `--cloud`, `config` has the settings of the computer, and `env` is the environment of this process.
pub fn run(
    command: Command,
    args: Vec<String>,
    cloud: Option<String>,
    config: &Config,
    env: Env,
    runner: &dyn Runner,
) -> Result<i32, Box<dyn Error>> {
    let request = Request::Run(Box::new(message(command, args, cloud, config, env)?));
    let mut failed = Failed::NotStarted;
    // The second time: the first process was at its end, and ran nothing.
    for _ in 0..2 {
        let Connection { mut to, mut from, process } = runner.connect()?;
        // A process at its end can close the connection first. The answers then say it.
        let _ = write(&mut to, &request);
        let ended = answers(&mut from)?;
        drop(to);
        if let Some(mut process) = process {
            process.wait()?;
        }
        match ended {
            Ok(code) => return Ok(code),
            Err(Failed::NotStarted) => {}
            Err(other) => {
                failed = other;
                break;
            }
        }
    }
    Err(runner.error(failed).into())
}

/// `command`, with all that it has from this process.
pub fn message(
    command: Command,
    args: Vec<String>,
    cloud: Option<String>,
    config: &Config,
    env: Env,
) -> io::Result<Run> {
    let reads = command.name == CommandName::Draw;
    Ok(Run {
        command,
        args: shown(args),
        cwd: env.cwd,
        temp: env.temp,
        cache: env.cache,
        config: env.config,
        extra_certificates: env.extra_certificates,
        terminal: env.terminal,
        variables: env.variables,
        umask: own_umask(),
        stdin: if reads { Some(read_stdin()?) } else { None },
        sandbox: false,
        cloud,
        max_memory: config.max_memory(),
        speech_requests_at_once: config.speech_requests_at_once(),
    })
}

/// `args` for the status and the log of the daemon: with no URL of a speech server, which can be a secret.
fn shown(mut args: Vec<String>) -> Vec<String> {
    let option = args.iter().position(|arg| arg == "--speech-server");
    if let Some(url) = option.and_then(|at| args.get_mut(at + 1)) {
        "<url>".clone_into(url);
    }
    args
}

/// The umask of this process. The system gives it only to a process that sets another one.
fn own_umask() -> u32 {
    let own = umask(Mode::empty());
    umask(own);
    #[cfg_attr(
        target_os = "linux",
        expect(clippy::useless_conversion, reason = "the type of a mode is `u16` on macOS")
    )]
    own.as_raw_mode().into()
}

/// The text on stdin. A terminal gives none.
fn read_stdin() -> io::Result<String> {
    let stdin = io::stdin();
    if stdin.is_terminal() { Ok(String::new()) } else { io::read_to_string(stdin) }
}

/// Prints the output of the command until its end: its exit code.
pub fn answers(from: &mut impl Read) -> Result<Result<i32, Failed>, Box<dyn Error>> {
    let mut started = false;
    loop {
        let answer = match read::<Answer>(from) {
            Ok(answer) => answer,
            // A process that is killed can also end its connection in these ways.
            Err(error)
                if [ErrorKind::ConnectionReset, ErrorKind::UnexpectedEof]
                    .contains(&error.kind()) =>
            {
                None
            }
            Err(error) => return Err(error.into()),
        };
        match answer {
            None if started => return Ok(Err(Failed::Ended)),
            None | Some(Answer::OtherDaemon) => return Ok(Err(Failed::NotStarted)),
            Some(Answer::Started) => started = true,
            Some(Answer::Out { to: Stream::Stdout, text }) => print(io::stdout().lock(), &text)?,
            Some(Answer::Out { to: Stream::Stderr, text }) => print(io::stderr().lock(), &text)?,
            Some(Answer::End { code }) => return Ok(Ok(code)),
            Some(Answer::OtherSystem) => return Ok(Err(Failed::OtherSystem)),
            Some(Answer::Status(_) | Answer::Stopping) => {
                return Err("error: the aula daemon sent a wrong message".into());
            }
        }
    }
}

/// The daemon that all commands of this build share. It is on a socket.
pub struct SharedDaemon {
    program: PathBuf,
    place: Place,
    /// The most memory of the daemon, in bytes.
    max_memory: u64,
}

impl SharedDaemon {
    pub fn new(env: &Env, max_memory: u64) -> Result<Self, Box<dyn Error>> {
        let program = daemon::program()?;
        let place = Place::of(&socket_folder(env), &build_id(&program)?)?;
        Ok(Self { program, place, max_memory })
    }

    fn cannot_use(&self, why: &str) -> String {
        let socket = self.place.socket.display();
        format!(
            "error: aula cannot use its background process here: {why}
  aula keeps one process open for its commands, and talks to it through the socket {socket}
  fix: {OWN_PROCESS}"
        )
    }

    /// The error of a daemon that ended, with the last lines of its log.
    fn ended(&self, what: &str, fix: &str) -> String {
        let log = fs::read(&self.place.log).unwrap_or_default();
        let log = String::from_utf8_lossy(&log);
        let lines: Vec<_> = log.lines().collect();
        let last = &lines[lines.len().saturating_sub(LOG_LINES)..];
        let last: String = last.iter().map(|line| format!("    {line}\n")).collect();
        let log = self.place.log.display();
        format!("error: {what}\n  the log: {log}\n{last}  fix: {fix}")
    }
}

impl Runner for SharedDaemon {
    fn connect(&self) -> Result<Connection, Box<dyn Error>> {
        let stream = daemon::connect_or_start(&self.place, &self.program, self.max_memory)
            .map_err(|error| {
                let refused = [ErrorKind::PermissionDenied, ErrorKind::ReadOnlyFilesystem];
                if refused.contains(&error.kind()) {
                    return self.cannot_use(&error.to_string());
                }
                format!(
                    "error: aula cannot open its socket {}: {error}",
                    self.place.socket.display()
                )
            })?;
        let to = Box::new(stream.try_clone()?);
        Ok(Connection { to, from: Box::new(stream), process: None })
    }

    fn error(&self, why: Failed) -> String {
        match why {
            Failed::NotStarted => self.ended(
                "two times, the aula daemon was at its end and did not run this command",
                OWN_PROCESS,
            ),
            Failed::Ended => self.ended(
                "the aula daemon ended while it ran this command",
                "run the command again. It starts a new one.",
            ),
            Failed::OtherSystem => self.cannot_use(
                "this command runs in a sandbox or a container, and the background process is outside it",
            ),
        }
    }
}

/// A daemon for one command. It is on two pipes, and it ends when they close.
pub struct OwnDaemon;

impl Runner for OwnDaemon {
    fn connect(&self) -> Result<Connection, Box<dyn Error>> {
        let (its_stdin, to) = io::pipe()?;
        let (from, its_stdout) = io::pipe()?;
        let process = process::Command::new(daemon::program()?)
            .args(["daemon", "run", "--once"])
            .env_clear()
            .env("RUST_BACKTRACE", "1")
            .stdin(its_stdin)
            .stdout(its_stdout)
            .spawn()?;
        Ok(Connection { to: Box::new(to), from: Box::new(from), process: Some(process) })
    }

    fn error(&self, _: Failed) -> String {
        "error: the process that ran this command ended
  fix: run the command again. If it ends again, report it with the text above."
            .to_owned()
    }
}
