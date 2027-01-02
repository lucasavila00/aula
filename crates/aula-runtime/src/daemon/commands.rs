//! What runs a command: the same code in the daemon that stays open and in a process for one command.

use std::any::Any;
use std::io::{self, ErrorKind, Read, Write};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use std::{process, thread};

use crate::{Kept, Program, Release, RunError, RunStop};
use cached_dag::machine;

use crate::daemon::contract::{Answer, CommandRun, DaemonRequest, Stream, read, write};
use crate::daemon::remote;
use crate::daemon::serve::lock;

/// The commands of the program.
pub struct Commands {
    /// The files of aula: the JavaScript of the commands is one of them.
    pub release: Release,
    /// The version of aula.
    pub version: String,
    /// The build id of the program.
    pub build_id: String,
    /// The program file of this process. `tsc` is `typescript/tsc` next to it.
    pub program: PathBuf,
    /// The most time of a step of the code (`Program::step`).
    pub step: Duration,
    /// Each command panics.
    #[cfg(test)]
    panics: bool,
}

/// Where the answers go. The code of a command and its thread write to it.
pub(crate) type Writer = Arc<Mutex<dyn Write + Send>>;

/// Writes `answer` to a client.
pub(crate) fn answer(writer: &Mutex<dyn Write + Send>, answer: &Answer) -> io::Result<()> {
    let mut writer = lock(writer);
    write(&mut &mut *writer, answer)
}

impl Commands {
    /// Runs the one command that comes from `from`, and writes its answers to `to`. The process ends at once when `from`
    /// ends: the client is gone.
    ///
    /// # Errors
    ///
    /// No command comes, or the system starts no thread.
    pub fn once(
        &self,
        mut from: impl Read + Send + 'static,
        to: impl Write + Send + 'static,
    ) -> io::Result<()> {
        let Some(DaemonRequest::Run(run)) = read(&mut from)? else {
            return Err(io::Error::new(ErrorKind::InvalidData, "no command came"));
        };
        let kept = Arc::new(Kept::new(machine::cores()?, machine::memory_within(run.max_memory)));
        let (client, stop) = (Arc::new(Mutex::new(to)), RunStop::default());
        self.run(&kept, *run, (from, client), &stop, || process::exit(1), None)?;
        Ok(())
    }

    /// Runs `run` for the client that sent it from `from`, and writes its answers to `client`: its exit code. `None`: it
    /// was stopped. An error of a write is no error of the command: the client is gone. It calls `gone` at the end of
    /// `from`. `log` is the file that has the stderr of this process.
    pub(crate) fn run(
        &self,
        kept: &Arc<Kept>,
        run: CommandRun,
        (mut from, client): (impl Read + Send + 'static, Writer),
        stop: &RunStop,
        gone: impl FnOnce() + Send + 'static,
        log: Option<&Path>,
    ) -> io::Result<Option<i32>> {
        thread::Builder::new().spawn(move || {
            // The client sends no second message.
            let _ = from.read(&mut [0]);
            gone();
        })?;
        let _ = answer(&client, &Answer::Started);
        let notice = Arc::default();
        // The panic hook wrote the place of a panic to stderr.
        let ran =
            catch_unwind(AssertUnwindSafe(|| self.execute(kept, run, &client, stop, &notice)));
        let ran = ran.unwrap_or_else(|panic| {
            let log = log.map(|log| format!("\nthe log: {}", log.display())).unwrap_or_default();
            Err(RunError::Code(format!("a defect of aula: {}{log}", text_of_panic(&*panic))))
        });
        let message = |text: String| {
            let _ = answer(&client, &Answer::Out { to: Stream::Stderr, text });
        };
        let code = match ran {
            Ok(code) => code,
            Err(RunError::Stopped) => return Ok(None),
            Err(error) => {
                message(format!("{error}\n"));
                1
            }
        };
        if let Some(notice) = notice.get() {
            message(format!("{notice}\n"));
        }
        let _ = answer(&client, &Answer::End { code });
        Ok(Some(code))
    }

    fn execute(
        &self,
        kept: &Arc<Kept>,
        run: CommandRun,
        client: &Writer,
        stop: &RunStop,
        notice: &Arc<OnceLock<String>>,
    ) -> Result<i32, RunError> {
        let command = run.command.clone();
        let speech_requests_at_once = run.speech_requests_at_once;
        let (remote, memory) = remote::of(self, run, Arc::clone(client))
            .map_err(|error| RunError::Code(error.to_string()))?;
        #[cfg(test)]
        assert!(!self.panics, "a panic of the test");
        let Self { release, version, build_id, step, .. } = self;
        let modules = release.modules().map_err(|error| RunError::Code(error.to_string()))?;
        let (kept, stop) = (Arc::clone(kept), stop.clone());
        let program = Program {
            modules: &modules,
            entry: &release.entry(),
            version,
            build_id,
            memory,
            step: *step,
            speech_requests_at_once,
            kept,
            stop,
            notice: Arc::clone(notice),
        };
        program.run(&command, remote)
    }
}

fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}

#[cfg(test)]
mod tests {
    use std::io::empty;

    use super::*;
    use crate::Env;
    use crate::command::{Command, CommandName};

    /// The answers to a command of `commands`.
    fn answers(commands: &Commands, kept: &Arc<Kept>) -> Vec<Answer> {
        let run = CommandRun {
            command: Command::new(CommandName::Check),
            args: vec!["check".to_owned()],
            env: Env { cwd: "/dev/null".to_owned(), ..Env::default() },
            umask: 0o022,
            stdin: None,
            sandbox: false,
            max_memory: 4 << 30,
            speech_requests_at_once: std::num::NonZeroU32::MIN,
        };
        let written = Arc::<Mutex<Vec<u8>>>::default();
        let client = (empty(), Arc::clone(&written) as Writer);
        let log = Path::new("/a/s.log");
        let ran = commands.run(kept, run, client, &RunStop::default(), || (), Some(log));
        assert_eq!(ran.unwrap(), Some(1));
        let written = lock(&written);
        let mut written = &written[..];
        std::iter::from_fn(|| read(&mut written).unwrap()).collect()
    }

    /// The process then runs the next command.
    #[test]
    fn a_panic_is_the_error_of_its_command() {
        const FILES: &[(&str, &[u8])] = &[("main.js", b"export const provided = {};")];
        let release = Release { folder: "/dev/null/aula", files: FILES, entry: "main.js" };
        let mut commands = Commands {
            release,
            version: "1.0.0".to_owned(),
            build_id: "0123".to_owned(),
            program: "/a/aula".into(),
            step: Duration::from_secs(10),
            panics: true,
        };
        let kept = Arc::new(Kept::new(1, 4 << 30));
        let error = |answers: &[Answer]| {
            let [
                Answer::Started,
                Answer::Out { to: Stream::Stderr, text },
                Answer::End { code: 1 },
            ] = answers
            else {
                panic!("{answers:?}");
            };
            text.clone()
        };
        let text = error(&answers(&commands, &kept));
        assert_eq!(text, "a defect of aula: a panic of the test\nthe log: /a/s.log\n");
        commands.panics = false;
        let text = error(&answers(&commands, &kept));
        assert!(text.contains("aula.json"), "{text}");
    }
}
