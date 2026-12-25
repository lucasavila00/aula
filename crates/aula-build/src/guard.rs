//! The guard of a run: a module that looks at the same input as the run, in its own isolate on its own
//! thread, while the code of the run goes on. The run shows and saves nothing before the guard passes.

use std::ffi::c_void;
use std::io::{self, ErrorKind};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};

use aula_install::StepResult;

use crate::files::Files;
use crate::host::{Args, Failure, Return, Scope, settled, text};
use crate::jobs::text_of_panic;
use crate::run::{State, string};
use crate::{Env, Host, MayFetch, RunError, platform, run};

/// The stack of the thread: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// How a guard ended.
pub enum Outcome {
    /// It found nothing.
    Passed,
    /// What it found.
    Found(String),
    /// It gave no result.
    Failed(RunError),
}

/// The messages of the run to its guard: `None` after the guard took them.
pub type Answers = Arc<Mutex<Option<Receiver<String>>>>;

/// A guard that runs.
struct Guard {
    /// Ends its code.
    stop: Arc<AtomicBool>,
    /// The way to it. `None`: it has the answer of the run, so its outcome counts.
    answer: Option<Sender<String>>,
    outcome: Receiver<Outcome>,
    thread: JoinHandle<()>,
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
        self.other
            || self.refused.is_some()
            || self.guard.as_ref().is_some_and(|guard| guard.answer.is_none())
    }

    fn take(&mut self, outcome: Outcome) {
        if let Some(guard) = self.guard.take() {
            let _ = guard.thread.join();
        }
        if !matches!(outcome, Outcome::Passed) {
            self.refused = Some(outcome);
        }
    }

    /// Does what waited, in its order, if nothing holds it now.
    fn flush(&mut self, host: &mut dyn Host, files: &dyn Files) -> Result<(), Failure> {
        if let Some(guard) = self.guard.as_ref().filter(|guard| guard.answer.is_none())
            && let Ok(outcome) = guard.outcome.try_recv()
        {
            self.take(outcome);
        }
        if self.holds() { Ok(()) } else { self.release(host, files) }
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

    /// Waits for the end of the guard. False when it did not pass: the code must end.
    fn wait(&mut self) -> bool {
        if self.holds()
            && let Some(guard) = &self.guard
        {
            let outcome = guard.outcome.recv().unwrap_or_else(|_| no_outcome());
            self.take(outcome);
        }
        self.refused.is_none()
    }

    /// The end of the run, which gave `made`: does what waited when the guard passes, and removes the
    /// temporary folders. `Err` has what the guard found: the run has no result.
    pub fn end(
        mut self,
        made: Result<i32, RunError>,
        host: &mut dyn Host,
        files: &dyn Files,
    ) -> Result<Result<i32, RunError>, String> {
        if let Some(guard) = self.guard.take_if(|guard| guard.answer.is_some()) {
            // The run ended before it needed the guard.
            guard.stop.store(true, Ordering::Relaxed);
            drop(guard.answer);
            let _ = guard.thread.join();
        }
        self.wait();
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
    if !State::of(scope).gate.wait() {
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

/// `guard(module, input)`: starts the function `guard(input, host)` of `module`, a module of the program.
pub fn start(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let (Some(module), Some(input)) = (text(scope, &args, 0), text(scope, &args, 1)) else {
        return;
    };
    let isolate = scope.thread_safe_handle();
    let state = State::of(scope);
    let started = if state.found.is_some() || state.gate.guard.is_some() {
        Err("a run has one guard".to_owned().into())
    } else {
        new_guard(state, isolate, module, input)
    };
    if let Some(guard) = settled(scope, started) {
        State::of(scope).gate.guard = Some(guard);
    }
}

fn new_guard(
    state: &State,
    isolate: v8::IsolateHandle,
    name: String,
    input: String,
) -> Result<Guard, Failure> {
    let module = state.modules.given(&name).cloned();
    let module = module.ok_or_else(|| format!("the program has no module {name}"))?;
    let own = state.own.apart();
    let stop = Arc::clone(&own.stop);
    let (stop_run, address) = (Arc::clone(&state.own.stop), state.address);
    let host = Reader { env: state.host.env(), files: Arc::clone(&state.files) };
    let (answer, answers) = channel();
    let answers: Answers = Arc::new(Mutex::new(Some(answers)));
    let (gives, outcome) = channel();
    let work = move || {
        let own_answers = Arc::clone(&answers);
        let look = || run::guard(&own, &name, module, &input, Box::new(host), own_answers);
        let result = catch_unwind(AssertUnwindSafe(look)).unwrap_or_else(|panic| {
            Err(RunError::Code(format!("a defect of aula: {}", text_of_panic(&*panic))))
        });
        let outcome = match result {
            Ok(None) => Outcome::Passed,
            Ok(Some(found)) => Outcome::Found(found),
            Err(error) => Outcome::Failed(error),
        };
        // Until the answer of the run, the run can end with no need of the guard.
        let unread = answers.lock().unwrap_or_else(PoisonError::into_inner).take();
        if unread.is_some_and(|answers| answers.recv().is_err()) {
            return;
        }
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
    };
    let thread = thread::Builder::new().stack_size(STACK).spawn(work);
    let thread = thread.map_err(|error| Failure::from(error.to_string()))?;
    Ok(Guard { stop, answer: Some(answer), outcome, thread })
}

/// `answerGuard(text)`: gives `text` to the guard, which waits for it. From here on, the effects of the
/// run wait for the guard.
pub fn answer(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(text) = text(scope, &args, 0) else { return };
    let guard = State::of(scope).gate.guard.as_mut();
    let sent = guard.and_then(|guard| guard.answer.take()).map(|answer| answer.send(text));
    let sent = sent.ok_or_else(|| "no guard waits for an answer".to_owned().into());
    settled(scope, sent);
}

/// `answer()` of the host of a guard: waits for the text of `answerGuard`.
pub fn wait_for_answer(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    let answers = State::of(scope).answers.as_ref();
    let answers = answers.and_then(|one| one.lock().unwrap_or_else(PoisonError::into_inner).take());
    let answer = answers.and_then(|answers| answers.recv().ok());
    let answer = answer.ok_or_else(|| "the run gives no answer".to_owned().into());
    if let Some(answer) = settled(scope, answer) {
        given.set(string(scope, &answer).into());
    }
}

/// The host of a guard: it reads the files, and does nothing else.
struct Reader {
    env: Env,
    files: Arc<dyn Files>,
}

fn refused<T>() -> io::Result<T> {
    Err(io::Error::new(ErrorKind::PermissionDenied, "a guard only reads files"))
}

impl Host for Reader {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> u64 {
        0
    }
    fn stdout(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stderr(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn install(&mut self, _: &str, _: &str, _: bool) -> io::Result<StepResult> {
        refused()
    }
    fn stopping(&mut self) -> io::Result<bool> {
        refused()
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| false)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        refused()
    }
}
