//! A command that runs the code of a video. It runs none itself: it sends the work to a daemon, and prints the answers.

use std::error::Error;
use std::fs;
use std::io::{self, ErrorKind, Read};
use std::path::Path;
use std::process::Command;

use aula_daemon_contract::{Answer, Place, Request, Run, Stream, build_id, read, write};
use aula_runtime::Env;
use rustix::fs::Mode;
use rustix::process::umask;

use crate::isolation::Isolation;
use crate::{daemon, print, read_stdin};

/// The lines of the log that an error shows.
const LOG_LINES: usize = 60;

/// How the answers of a daemon end.
enum Ended {
    /// The command ended with this exit code.
    Code(i32),
    /// The daemon started no command, because it ends. Another one can run it.
    NotStarted,
    /// The daemon does not see the files of this process.
    OtherSystem,
    /// The daemon ended while the command ran.
    Broken,
}

/// Runs `aula <args>` in a daemon, and prints its output: the exit code.
pub fn run(args: &[String], env: Env, isolation: Isolation) -> Result<i32, Box<dyn Error>> {
    let reads = args.first().is_some_and(|command| command == "draw");
    let run = Run {
        args: args.to_vec(),
        cwd: env.cwd,
        home: env.home,
        temp: env.temp,
        terminal: env.terminal,
        variables: env.variables,
        umask: own_umask(),
        stdin: if reads { Some(read_stdin()?) } else { None },
    };
    match isolation {
        Isolation::None => shared(run),
        Isolation::Process => alone(run),
    }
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

/// Runs the command in the daemon that all commands of this build share.
fn shared(run: Run) -> Result<i32, Box<dyn Error>> {
    let program = daemon::program()?;
    let place = Place::of(&run.variables, Path::new(&run.temp), &build_id(&program)?)?;
    let request = Request::Run(run);
    // The second time: the daemon of the first connection was at its end, and ran nothing.
    for _ in 0..2 {
        let mut daemon = daemon::connect_or_start(&place, &program)
            .map_err(|error| no_connection(&error, &place))?;
        // A daemon at its end can close the connection first. The answers then say it.
        let _ = write(&mut daemon, &request);
        match answers(&mut daemon)? {
            Ended::Code(code) => return Ok(code),
            Ended::NotStarted => {}
            Ended::OtherSystem => {
                let why = "this command runs in a sandbox or a container, and the background process is outside it";
                return Err(cannot_use(why, &place).into());
            }
            Ended::Broken => {
                let what = "the aula daemon ended while it ran this command";
                return Err(daemon_ended(what, &place).into());
            }
        }
    }
    Err(daemon_ended("the aula daemon ended two times at its start", &place).into())
}

/// Runs the command in a daemon of its own, on two pipes. That daemon ends with the command.
fn alone(run: Run) -> Result<i32, Box<dyn Error>> {
    let (its_stdin, mut to) = io::pipe()?;
    let (mut from, its_stdout) = io::pipe()?;
    let mut daemon = Command::new(daemon::program()?)
        .args(["daemon", "run", "--once"])
        .env_clear()
        .env("RUST_BACKTRACE", "1")
        .stdin(its_stdin)
        .stdout(its_stdout)
        .spawn()?;
    // A process that ended at once reads nothing. The answers then say it.
    let _ = write(&mut to, &Request::Run(run));
    let ended = answers(&mut from)?;
    // The process ends when its stdin ends.
    drop(to);
    daemon.wait()?;
    match ended {
        Ended::Code(code) => Ok(code),
        _ => Err("error: the process that ran this command ended
  fix: run the command again. If it ends again, report it with the text above."
            .into()),
    }
}

/// Prints the output of the command until its end.
fn answers(daemon: &mut impl Read) -> Result<Ended, Box<dyn Error>> {
    let mut started = false;
    loop {
        let answer = match read::<Answer>(daemon) {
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
            None if started => return Ok(Ended::Broken),
            None | Some(Answer::OtherProgram) => return Ok(Ended::NotStarted),
            Some(Answer::Started) => started = true,
            Some(Answer::Out { to: Stream::Stdout, text }) => print(io::stdout().lock(), &text)?,
            Some(Answer::Out { to: Stream::Stderr, text }) => print(io::stderr().lock(), &text)?,
            Some(Answer::End { code }) => return Ok(Ended::Code(code)),
            Some(Answer::OtherSystem) => return Ok(Ended::OtherSystem),
            Some(Answer::Status(_) | Answer::Stopping) => {
                return Err("error: the aula daemon sent a wrong message".into());
            }
        }
    }
}

/// The error of a command that has no connection to the daemon.
fn no_connection(error: &io::Error, place: &Place) -> String {
    let refused = [ErrorKind::PermissionDenied, ErrorKind::ReadOnlyFilesystem];
    if refused.contains(&error.kind()) {
        return cannot_use(&error.to_string(), place);
    }
    format!("error: aula cannot open its socket {}: {error}", place.socket.display())
}

fn cannot_use(why: &str, place: &Place) -> String {
    format!(
        "error: aula cannot use its background process here: {why}
  aula keeps one process open for its commands, and talks to it through the socket {}
  fix: use --isolation process, or set AULA_ISOLATION=process. Each command then runs in a process of its own, and starts slower.",
        place.socket.display()
    )
}

/// The error of a daemon that ended, with the last lines of its log.
fn daemon_ended(what: &str, place: &Place) -> String {
    let log = fs::read(&place.log).unwrap_or_default();
    let log = String::from_utf8_lossy(&log);
    let lines: Vec<_> = log.lines().collect();
    let last = &lines[lines.len().saturating_sub(LOG_LINES)..];
    let last: String = last.iter().map(|line| format!("    {line}\n")).collect();
    let log = place.log.display();
    format!(
        "error: {what}\n  the log: {log}\n{last}  fix: run the command again. It starts a new one."
    )
}
