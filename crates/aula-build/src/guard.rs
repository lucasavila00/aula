//! The guard of a run: the check of the types of the videos (`types`), on its own thread, while the code of the
//! videos runs. The run shows and saves nothing before the guard passes.

use std::collections::HashMap;
use std::ffi::c_void;
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::Instant;

use aula_diagnostic::Diagnostic;
use aula_site::bundle::{TypesBundle, TypesInput};

use crate::files::Files;
use crate::host::{Args, Failure, Return, Scope, json, settled, text};
use crate::jobs::text_of_panic;
use crate::limits::Own;
use crate::run::State;
use crate::types::{self, Ask, Tsc};
use crate::{Host, RunError, platform};

/// The answer of the guard to a question.
enum Outcome {
    /// It found nothing.
    Passed,
    /// The type errors, as JSON.
    Found(String),
    /// It gave no result.
    Failed(RunError),
}

/// A guard that runs.
struct Guard {
    tsc: Tsc,
    /// The way to it. It ends when this closes.
    asks: Sender<Ask>,
    outcomes: Receiver<Outcome>,
    thread: JoinHandle<()>,
    /// The module of each lazy part, by the URL of its file. `None`: the bundle is not made, so the run needs no guard
    /// yet.
    parts: Option<HashMap<String, String>>,
    /// The lazy parts that load now. The guard gets them together, before their code runs.
    loading: Vec<String>,
    /// The questions with no answer.
    waiting: usize,
}

impl Guard {
    /// Whether the effects of the run wait.
    fn holds(&self) -> bool {
        self.waiting > 0 || !self.loading.is_empty()
    }

    fn ask(&mut self, ask: Ask) {
        self.waiting += 1;
        // A guard that ended gives no answer: `Gate::wait` sees it.
        let _ = self.asks.send(ask);
    }

    /// Asks for the types of the lazy parts that load.
    fn ask_loading(&mut self) {
        if !self.loading.is_empty() {
            let modules = std::mem::take(&mut self.loading);
            self.ask(Ask::Load(modules));
        }
    }

    fn end(self) {
        drop(self.asks);
        self.tsc.end();
        let _ = self.thread.join();
    }
}

/// What a run does when its guard passes.
pub enum Held {
    Stdout(String),
    Stderr(String),
    File(PathBuf, Vec<u8>),
}

/// Holds the effects of a run until its guard passes.
#[derive(Default)]
pub struct Gate {
    /// The gate is that of another isolate of the run (`isolates`): the run takes what waits, and does it.
    other: bool,
    guard: Option<Guard>,
    /// Why the run must end: the guard did not pass.
    refused: Option<Outcome>,
    held: Vec<Held>,
    /// Why `flush_between` did not do all of what waited. The next output of the run, or its end, gives it.
    failed: Option<Failure>,
    /// The temporary folders of the run, which its end removes.
    temporary: Vec<PathBuf>,
}

impl Gate {
    pub fn of_other() -> Self {
        Self { other: true, ..Self::default() }
    }

    /// Whether the effects of the run wait.
    fn holds(&self) -> bool {
        self.other || self.refused.is_some() || self.guard.as_ref().is_some_and(Guard::holds)
    }

    fn take(&mut self, outcome: Outcome) {
        if matches!(outcome, Outcome::Passed) {
            if let Some(guard) = &mut self.guard {
                guard.waiting -= 1;
            }
            return;
        }
        self.refused = Some(outcome);
        if let Some(guard) = self.guard.take() {
            guard.end();
        }
    }

    /// Does what waited, in its order, if nothing holds it now.
    fn flush(&mut self, host: &mut dyn Host, files: &dyn Files) -> Result<(), Failure> {
        while let Some(Ok(outcome)) = self.guard.as_ref().map(|guard| guard.outcomes.try_recv()) {
            self.take(outcome);
        }
        if self.holds() { Ok(()) } else { self.release(host, files) }
    }

    /// Asks the guard for the types of the module of the file `url`, which loads now, when it is a lazy part.
    pub fn loads(&mut self, url: &str) {
        let Some(guard) = &mut self.guard else { return };
        if let Some(module) = guard.parts.as_mut().and_then(|parts| parts.remove(url)) {
            guard.loading.push(module);
        }
    }

    /// Gives the guard the lazy parts that load, before their code runs.
    pub fn ask_loading(&mut self) {
        if let Some(guard) = &mut self.guard {
            guard.ask_loading();
        }
    }

    /// What waits, for the run.
    pub fn held(&mut self) -> Vec<Held> {
        std::mem::take(&mut self.held)
    }

    fn release(&mut self, host: &mut dyn Host, files: &dyn Files) -> Result<(), Failure> {
        if let Some(failure) = self.failed.take() {
            return Err(failure);
        }
        for one in self.held.drain(..) {
            match one {
                Held::Stdout(text) => written(host.stdout(&text))?,
                Held::Stderr(text) => written(host.stderr(&text))?,
                Held::File(path, bytes) => write_whole(files, &path, &bytes)?,
            }
        }
        Ok(())
    }

    /// Waits for the answers of the guard, until the end of the time of `own`. False when it did not pass: the code must
    /// end.
    fn wait(&mut self, own: &Own) -> bool {
        self.ask_loading();
        while let Some(guard) = self.guard.as_ref().filter(|guard| guard.waiting > 0) {
            let answer = match own.deadline() {
                Some(end) => {
                    guard.outcomes.recv_timeout(end.saturating_duration_since(Instant::now()))
                }
                None => guard.outcomes.recv().map_err(RecvTimeoutError::from),
            };
            let late = || own.over().filter(|_| own.ended());
            self.take(answer.unwrap_or_else(|_| late().map_or_else(no_outcome, Outcome::Failed)));
        }
        self.refused.is_none()
    }

    /// The end of the run in the limits of `own`, which gave `made`: does what waited when the guard passes, and removes the
    /// temporary folders. `Err` has what the guard found: the run has no result.
    pub fn end(
        mut self,
        made: Result<i32, RunError>,
        own: &Own,
        host: &mut dyn Host,
        files: &dyn Files,
    ) -> Result<Result<i32, RunError>, String> {
        self.wait(own);
        if let Some(guard) = self.guard.take() {
            guard.end();
        }
        for folder in &self.temporary {
            // A folder that the code removed or moved is not there. One that stays is in the way of nothing.
            if files.stat(folder, false).is_ok() {
                let _ = files.remove_folder(folder);
            }
        }
        // The guard ends the code of the run with no error of its own.
        let ended = matches!(&made, Err(RunError::Code(error)) if error.is_empty());
        let failed = match self.refused.take() {
            Some(Outcome::Found(found)) => return Err(found),
            Some(Outcome::Failed(error)) if ended => return Ok(Err(error)),
            Some(Outcome::Failed(error)) => Some(error),
            Some(Outcome::Passed) | None => None,
        };
        // An error of the guard does not hide the result of the run.
        let made = match self.release(host, files) {
            Ok(()) => made,
            Err(failure) => made.and(Err(RunError::Code(failure.message))),
        };
        Ok(match (made, failed) {
            (made, None) => made,
            (Ok(_), Some(error)) => Err(error),
            (Err(own), Some(error)) if own == error => Err(own),
            (Err(own), Some(error)) => Err(RunError::Code(format!("{own}\n{error}"))),
        })
    }
}

fn no_outcome() -> Outcome {
    Outcome::Failed(RunError::Code("a defect of aula: the guard gave no result".to_owned()))
}

fn written(result: io::Result<()>) -> Result<(), Failure> {
    result.map_err(|error| Failure::of_file(&error, "write"))
}

impl State {
    /// Writes `text` to the output, or to the messages with `message`: when the guard passes.
    pub fn say(&mut self, text: &str, message: bool) -> Result<(), Failure> {
        let Self { gate, host, files, .. } = self;
        gate.flush(&mut **host, &**files)?;
        if gate.holds() {
            let text = text.to_owned();
            gate.held.push(if message { Held::Stderr(text) } else { Held::Stdout(text) });
            return Ok(());
        }
        written(if message { host.stderr(text) } else { host.stdout(text) })
    }

    /// Does what waited, if the guard passed.
    fn flush(&mut self) -> Result<(), Failure> {
        let Self { gate, host, files, .. } = self;
        gate.flush(&mut **host, &**files)
    }

    /// As `flush`, when no call of the code can get the error.
    fn flush_between(&mut self) {
        if let Err(failure) = self.flush() {
            self.gate.failed = Some(failure);
        }
    }

    /// Whether `path` is in a temporary folder of the run.
    fn is_temporary(&self, path: &Path) -> bool {
        self.gate.temporary.iter().any(|folder| path.starts_with(folder))
    }
}

/// Does what waited while the code of the run goes on. V8 calls it only from code that it runs. A function
/// of the host cannot hold the state while it calls V8, so nothing else has the state here.
#[expect(unsafe_code, reason = "V8 gives the isolate as a raw pointer")]
unsafe extern "C" fn flush_now(isolate: v8::UnsafeRawIsolatePtr, _: *mut c_void) {
    // SAFETY: V8 calls this on the thread of the isolate, which is alive and entered.
    let mut isolate = unsafe { v8::Isolate::from_raw_isolate_ptr(isolate) };
    State::of(&mut isolate).flush_between();
}

/// Waits until the run can have an effect outside: the guard passed, or there is none. `None`: V8 has
/// the exception, or the end of the code.
pub fn pass(scope: Scope<'_, '_, '_>) -> Option<()> {
    if State::of(scope).gate.other {
        let why = "only the first isolate of a run does this".to_owned();
        return settled(scope, Err(why.into()));
    }
    let State { gate, own, .. } = State::of(scope);
    if !gate.wait(own) {
        scope.terminate_execution();
        return None;
    }
    let done = State::of(scope).flush();
    settled(scope, done)
}

/// As `pass`, for a change of `path`: one in a temporary folder of the run does not wait.
pub fn pass_path(scope: Scope<'_, '_, '_>, path: &str) -> Option<()> {
    if State::of(scope).is_temporary(Path::new(path)) { Some(()) } else { pass(scope) }
}

/// `fs.mkdtemp(path)`: makes the new folder `path`, which the end of the run removes. It does not wait
/// for the guard.
pub fn mkdtemp(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    if State::of(scope).gate.other {
        pass(scope);
        return;
    }
    let State { files, gate, .. } = State::of(scope);
    let folder = PathBuf::from(&path);
    let made = files.make_folder(&folder);
    gate.temporary.push(folder);
    settled(scope, made.map_err(|error| Failure::of_file(&error, &format!("mkdir '{path}'"))));
}

/// Writes the file `path` and the folder that has it. Another process sees the whole file, or the one
/// that was there.
fn write_whole(files: &dyn Files, path: &Path, bytes: &[u8]) -> Result<(), Failure> {
    let failed = |call: &str, at: &Path| {
        let call = format!("{call} '{}'", at.display());
        move |error: io::Error| Failure::of_file(&error, &call)
    };
    let folder = path.parent().unwrap_or(Path::new("/"));
    let mut random = [0; 8];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let made = folder.join(format!(".{name}.{:016x}", u64::from_ne_bytes(random)));
    files.make_folder(folder).map_err(failed("mkdir", folder))?;
    files.write(&made, bytes).map_err(failed("open", &made))?;
    files.rename(&made, path).map_err(failed("rename", &made))
}

/// Keeps the file `path` with `bytes` for the next runs: when the guard passes.
pub fn keep(state: &mut State, path: PathBuf, bytes: Vec<u8>) -> Result<(), Failure> {
    state.flush()?;
    if state.gate.holds() {
        state.gate.held.push(Held::File(path, bytes));
        return Ok(());
    }
    write_whole(&*state.files, &path, &bytes)
}

/// `types.start(input)`: starts the check of the types of a repository, before its bundle.
pub fn start(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(input) = json::<TypesInput>(scope, &args, "types.start") else { return };
    let isolate = scope.thread_safe_handle();
    let state = State::of(scope);
    let started = if state.found.is_some() || state.gate.guard.is_some() {
        Err("a run checks its types one time".to_owned().into())
    } else {
        new_guard(state, isolate, input)
    };
    if let Some(guard) = settled(scope, started) {
        State::of(scope).gate.guard = Some(guard);
    }
}

fn new_guard(
    state: &State,
    isolate: v8::IsolateHandle,
    input: TypesInput,
) -> Result<Guard, Failure> {
    let tsc = state.host.tsc().map_err(|error| Failure::of_file(&error, "start tsc"))?;
    let (tsc, mut check) = types::start(Arc::clone(&state.files), &tsc, input)?;
    let (stop_run, address) = (Arc::clone(&state.own.stop), state.address);
    let (asks, asked) = channel();
    let (gives, outcomes) = channel();
    let work = move || {
        // An error of it is that of the first question, which does it again.
        let _ = guarded(|| check.open().map(|()| Vec::new()));
        while let Ok(ask) = asked.recv() {
            let outcome = guarded(|| check.errors(ask));
            let passed = matches!(outcome, Outcome::Passed);
            let _ = gives.send(outcome);
            if passed {
                // The code of the run can go on for long with no call of the host.
                isolate.request_interrupt(flush_now, ptr::null_mut());
            } else {
                stop_run.store(true, Ordering::Relaxed);
            }
            // Or the run waits for something else, and no code runs.
            platform::post_call(address, |scope| State::of(scope).flush_between());
            if !passed {
                return;
            }
        }
    };
    let thread = thread::Builder::new().spawn(work);
    let thread = thread.map_err(|error| Failure::from(error.to_string()))?;
    Ok(Guard { tsc, asks, outcomes, thread, parts: None, loading: Vec::new(), waiting: 0 })
}

/// The outcome of `check`.
fn guarded(check: impl FnOnce() -> Result<Vec<Diagnostic>, String>) -> Outcome {
    let checked = catch_unwind(AssertUnwindSafe(check))
        .unwrap_or_else(|panic| Err(format!("a defect of aula: {}", text_of_panic(&*panic))));
    match checked {
        Ok(errors) if errors.is_empty() => Outcome::Passed,
        Ok(errors) => serde_json::to_string(&errors).map_or_else(
            |error| Outcome::Failed(RunError::Code(error.to_string())),
            Outcome::Found,
        ),
        Err(error) => Outcome::Failed(RunError::Code(error)),
    }
}

/// `types.bundled(bundle)`: asks for the errors of the entry, when the bundle is made. From here on, the effects of the
/// run wait for the guard.
pub fn bundled(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(mut bundle) = json::<TypesBundle>(scope, &args, "types.bundled") else { return };
    let parts = std::mem::take(&mut bundle.parts).into_iter().collect();
    let guard = State::of(scope).gate.guard.as_mut();
    let asked = guard.map(|guard| {
        guard.parts = Some(parts);
        guard.ask(Ask::Bundled(bundle));
    });
    settled(scope, asked.ok_or_else(|| "no check of the types started".to_owned().into()));
}
