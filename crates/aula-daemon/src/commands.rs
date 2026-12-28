//! What runs a command: the same code in the daemon that stays open and in a process for one command.

use std::any::Any;
use std::collections::BTreeMap;
use std::io::{self, ErrorKind, Read, Write};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use std::{process, thread};

use aula_daemon_contract::{Answer, Request, Run, Stream, read, write};
use aula_runtime::{Files, Kept, Module, Program, RunError, RunStop};

use crate::remote;

/// The commands of the program.
pub struct Commands {
    /// Their JavaScript.
    pub modules: BTreeMap<String, Module>,
    /// The name of the module that exports `run`.
    pub entry: &'static str,
    /// The version of aula.
    pub version: String,
    /// The build id of the program.
    pub build_id: String,
    /// The files of the release, and for each other path those that it gets.
    pub files: Box<dyn Fn(Arc<dyn Files>) -> Arc<dyn Files> + Send + Sync>,
    /// The program file of this process. `tsc` is `typescript/tsc` next to it.
    pub program: PathBuf,
    /// The most time of a step of the code (`Program::step`).
    pub step: Duration,
}

/// Where the answers go. The code of a command and its thread write to it.
pub(crate) type Writer = Arc<Mutex<dyn Write + Send>>;

/// Writes `answer` to a client.
pub(crate) fn answer(writer: &Mutex<dyn Write + Send>, answer: &Answer) -> io::Result<()> {
    let mut writer = writer.lock().unwrap_or_else(PoisonError::into_inner);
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
        let Some(Request::Run(run)) = read(&mut from)? else {
            return Err(io::Error::new(ErrorKind::InvalidData, "no command came"));
        };
        let kept = Arc::new(Kept::new(
            aula_machine::cores()?,
            aula_machine::memory_within(run.max_memory),
        ));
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
        run: Run,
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
        // The panic hook wrote the place of a panic to stderr.
        let ran = catch_unwind(AssertUnwindSafe(|| self.execute(kept, run, &client, stop)));
        let ran = ran.unwrap_or_else(|panic| {
            let log = log.map(|log| format!("\nthe log: {}", log.display())).unwrap_or_default();
            Err(RunError::Code(format!("a defect of aula: {}{log}", text_of_panic(&*panic))))
        });
        let code = match ran {
            Ok(code) => code,
            Err(RunError::Stopped) => return Ok(None),
            Err(error) => {
                let text = format!("{error}\n");
                let _ = answer(&client, &Answer::Out { to: Stream::Stderr, text });
                1
            }
        };
        let _ = answer(&client, &Answer::End { code });
        Ok(Some(code))
    }

    fn execute(
        &self,
        kept: &Arc<Kept>,
        run: Run,
        client: &Writer,
        stop: &RunStop,
    ) -> Result<i32, RunError> {
        let command = run.command.clone();
        let speech_requests_at_once = run.speech_requests_at_once;
        let (remote, memory) = remote::of(self, run, Arc::clone(client))
            .map_err(|error| RunError::Code(error.to_string()))?;
        let Self { modules, entry, version, build_id, step, .. } = self;
        let (kept, stop) = (Arc::clone(kept), stop.clone());
        let program = Program {
            modules,
            entry,
            version,
            build_id,
            memory,
            step: *step,
            speech_requests_at_once,
            kept,
            stop,
        };
        program.run(&command, remote)
    }
}

fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}
