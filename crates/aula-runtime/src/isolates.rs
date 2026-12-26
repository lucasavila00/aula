//! The other isolates of a run: each one is on its own thread, and does the steps of the chapters. The number of them
//! follows the cores, the free memory and the steps that wait, as that of the threads that draw (`jobs`). A run with a
//! memory limit has no more memory than that limit.
//!
//! An isolate calls `serve(host)` of the same module as the run, which gives a function, and calls that function for each
//! step. A step is JSON. Its answer is JSON too, with a list of files, or a copy of V8 (`structuredClone`) for a drawing that
//! goes back to JavaScript.

use std::cell::Cell;
use std::collections::{BTreeMap, VecDeque};
use std::io::{self, ErrorKind};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Instant;

use crate::gate::Place;
use crate::jobs::{RESERVE, text_of_panic};
use crate::kept::Kept;
use crate::limits::{LOOK, Own};
use crate::modules::Modules;
use crate::project::Project;
use crate::run::{Printed, Start, State, call, ended, in_isolate, load, string, text_of};
use crate::web::contents;
use crate::{Env, Files, FreeMemory, Host, MayFetch, Module, Program, RunError, StepResult, host};

/// The memory that an isolate can use, in bytes: about 200 MB for the chapters of a video with large pictures.
const ISOLATE_MEMORY: u64 = 384 << 20;

/// The stack of a thread: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// The form of the answer of a step.
#[derive(Clone, Copy)]
pub enum Form {
    Json,
    /// A copy of V8: `value_of` reads it.
    Copy,
}

/// What the function of the steps gives: the object `{ value, bytes, last }`.
pub struct Stepped {
    pub value: Vec<u8>,
    /// The files that go with a value of JSON: a scene, and the pictures and the clips that it shows.
    pub bytes: Vec<Vec<u8>>,
    /// Whether the isolate can do no other step.
    pub last: bool,
}

/// Reads what a step `made`.
pub fn stepped(
    scope: &mut v8::PinScope<'_, '_>,
    made: v8::Local<'_, v8::Value>,
    form: Form,
) -> Result<Stepped, String> {
    v8::tc_scope!(let tc, scope);
    let made = made.to_object(tc).ok_or("a step gave no object")?;
    let last = made.get(tc, string(tc, "last").into()).is_some_and(|last| last.is_true());
    let value = made.get(tc, string(tc, "value").into()).and_then(|value| match form {
        Form::Copy => copy(tc, value),
        Form::Json => {
            v8::json::stringify(tc, value).map(|text| text.to_rust_string_lossy(tc).into_bytes())
        }
    });
    let Some(value) = value else {
        return Err(tc.exception().map_or_else(String::new, |error| text_of(tc, error)));
    };
    let files = made.get(tc, string(tc, "bytes").into());
    let files = files.and_then(|files| v8::Local::<v8::Array>::try_from(files).ok());
    let bytes = files.map_or(Ok(Vec::new()), |files| {
        let file = |i| files.get_index(tc, i).and_then(contents);
        let files: Option<Vec<_>> = (0..files.length()).map(file).collect();
        files.ok_or("the bytes of a step are not each a Uint8Array")
    })?;
    Ok(Stepped { value, bytes, last })
}

/// What a step gave, and what the isolate wrote in it.
pub struct Answer {
    pub value: Vec<u8>,
    pub bytes: Vec<Vec<u8>>,
    pub printed: Vec<Printed>,
}

/// The answer of a step, or the text of an error of its isolate.
type Got = Result<Answer, String>;

struct Task {
    step: String,
    form: Form,
    answer: Sender<Got>,
}

/// The steps that wait, and the isolates.
#[derive(Default)]
struct Work {
    waiting: VecDeque<Task>,
    /// The number of steps with no answer.
    open: usize,
    threads: Vec<JoinHandle<()>>,
    /// The number of isolates that the run has now.
    count: usize,
    /// The memory for them, before the first one starts.
    free: Option<u64>,
    /// The run ended.
    ended: bool,
}

/// What does the steps of a run.
pub struct Pool {
    /// The start of the run.
    start: Instant,
    modules: BTreeMap<String, Module>,
    entry: String,
    version: Arc<str>,
    env: Env,
    files: Arc<dyn Files>,
    project: Arc<OnceLock<Arc<Project>>>,
    pub own: Own,
    pub kept: Arc<Kept>,
    free: FreeMemory,
    work: Mutex<Work>,
    /// `work` has a step more, or the run ended.
    changed: Condvar,
}

/// The other isolates of a run. The drop ends their code, and waits for their threads. It does not wait when the run has a
/// type error: an isolate that starts ends only after its start, and the person waits for the error.
pub struct Isolates(pub Arc<Pool>);

impl Isolates {
    pub fn new(
        program: &Program<'_>,
        host: &dyn Host,
        start: Instant,
        own: &Own,
        project: Arc<OnceLock<Arc<Project>>>,
    ) -> Self {
        Self(Arc::new(Pool {
            start,
            modules: program.modules.clone(),
            entry: program.entry.to_owned(),
            version: program.version.into(),
            env: host.env(),
            files: host.files(),
            project,
            own: own.of_others(),
            kept: Arc::clone(&program.kept),
            free: host.free_memory(),
            work: Mutex::default(),
            changed: Condvar::new(),
        }))
    }
}

impl Drop for Isolates {
    fn drop(&mut self) {
        let Self(pool) = self;
        pool.own.stop.store(true, Ordering::Relaxed);
        pool.kept.steps.wake();
        let mut work = pool.work();
        work.ended = true;
        // Their answers do not come.
        work.waiting.clear();
        let threads = std::mem::take(&mut work.threads);
        drop(work);
        pool.changed.notify_all();
        if !pool.own.types.wrong() {
            for thread in threads {
                let _ = thread.join();
            }
        }
    }
}

/// The copies of V8 (`structuredClone`): a value that has none is an error.
struct Copies;

impl v8::ValueSerializerImpl for Copies {
    fn throw_data_clone_error<'s>(
        &self,
        scope: &mut v8::PinScope<'s, '_>,
        message: v8::Local<'s, v8::String>,
    ) {
        let error = v8::Exception::type_error(scope, message);
        scope.throw_exception(error);
    }
}

impl v8::ValueDeserializerImpl for Copies {}

/// A copy of `value`. `None`: V8 has the exception.
fn copy(scope: &v8::PinScope<'_, '_>, value: v8::Local<'_, v8::Value>) -> Option<Vec<u8>> {
    let copy = v8::ValueSerializer::new(scope, Box::new(Copies));
    v8::ValueSerializerHelper::write_header(&copy);
    copy.write_value(scope.get_current_context(), value)?;
    Some(copy.release())
}

/// The value of `copy`. `None`: V8 has the exception.
pub fn value_of<'s>(scope: &v8::PinScope<'s, '_>, copy: &[u8]) -> Option<v8::Local<'s, v8::Value>> {
    let context = scope.get_current_context();
    let copy = v8::ValueDeserializer::new(scope, Box::new(Copies), copy);
    v8::ValueDeserializerHelper::read_header(&copy, context)?;
    copy.read_value(context)
}

impl Pool {
    fn work(&self) -> MutexGuard<'_, Work> {
        self.work.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Looks at the free memory before the first isolate starts: their memory is not free when the next one starts.
    pub fn measure(&self) {
        self.work().free.get_or_insert_with(|| (self.free)());
    }

    /// Gives `step` to an isolate. `answer` waits for what comes.
    pub fn begin(self: &Arc<Self>, step: String, form: Form) -> Receiver<Got> {
        let (answer, got) = channel();
        let mut work = self.work();
        if !work.ended {
            work.open += 1;
            work.waiting.push_back(Task { step, form, answer });
            self.grow(&mut work);
        }
        drop(work);
        self.changed.notify_one();
        got
    }

    /// Waits for the answer of a step.
    pub fn answer(&self, got: &Receiver<Got>) -> Got {
        loop {
            match got.recv_timeout(LOOK) {
                Ok(answer) => return answer,
                Err(RecvTimeoutError::Timeout) if !self.own.ended() => {}
                Err(_) => return Err("the run ended".to_owned()),
            }
        }
    }

    /// Whether one more isolate can start now: the memory is free. The first one always starts.
    fn room(&self, work: &Work) -> bool {
        work.count == 0 || (self.free)() >= RESERVE + ISOLATE_MEMORY
    }

    /// Starts a thread for each step with none, as far as the cores and the memory hold them.
    fn grow(self: &Arc<Self>, work: &mut Work) {
        work.threads.retain(|thread| !thread.is_finished());
        let hold = work.free.unwrap_or(0).saturating_sub(RESERVE) / ISOLATE_MEMORY;
        let most = hold.min(self.env.cores.into()).max(1).min(work.open as u64);
        while (work.threads.len() as u64) < most && self.room(work) {
            let pool = Arc::clone(self);
            let thread = thread::Builder::new().stack_size(STACK).spawn(move || pool.serves());
            // As `thread::spawn`, which gives no stack size.
            work.threads.push(thread.expect("the system starts a thread"));
        }
    }

    /// The next step. `None`: the run ended.
    fn next(&self) -> Option<Task> {
        let work = self.work();
        let wait = |work: &mut Work| work.waiting.is_empty() && !work.ended;
        let mut work = self.changed.wait_while(work, wait).unwrap_or_else(PoisonError::into_inner);
        work.waiting.pop_front()
    }

    /// Waits for a place in which an isolate works. `None`: the run ended.
    fn place(&self) -> Option<Place<'_>> {
        self.kept.steps.enter(self.own.run, || self.own.ended())
    }

    /// Counts one more isolate, when there is room for it.
    fn one_more(&self) -> bool {
        let mut work = self.work();
        let room = self.room(&work);
        work.count += usize::from(room);
        room
    }

    /// Gives `got` to the one that waits for the step.
    fn give(&self, answer: &Sender<Got>, got: Got) {
        self.work().open -= 1;
        // The run can end with no look at it.
        let _ = answer.send(got);
    }

    /// One thread: does the steps in an isolate until the run ends. After an error, and when the function says so, the next
    /// step gets a new isolate. With no memory for its isolate, the thread ends, and the isolates that the run has do its
    /// step.
    fn serves(&self) {
        while let Some(task) = self.next() {
            // An isolate starts in a place too.
            let Some(place) = self.place() else { return };
            // After the wait for the place: other runs can have the memory now.
            if !self.one_more() {
                self.work().waiting.push_front(task);
                self.changed.notify_one();
                return;
            }
            // Who waits for the step that has no answer yet.
            let open = Cell::new(None);
            let served = catch_unwind(AssertUnwindSafe(|| self.serve(place, task, &open)));
            self.work().count -= 1;
            let error = match served {
                Ok(Ok(())) => continue,
                Ok(Err(error)) => error.to_string(),
                Err(panic) => format!("a defect of aula: {}", text_of_panic(&*panic)),
            };
            if let Some(answer) = open.take() {
                self.give(&answer, Err(error));
            }
            if self.own.ended() {
                return;
            }
        }
    }

    /// Does `task` in `place`, and the next ones, in one isolate. `open` has who waits for the step that runs.
    fn serve<'a>(
        &'a self,
        place: Place<'a>,
        task: Task,
        open: &Cell<Option<Sender<Got>>>,
    ) -> Result<(), RunError> {
        let start = Start {
            start: self.start,
            host: Box::new(Worker { env: self.env.clone(), files: Arc::clone(&self.files) }),
            modules: Modules::new(&self.modules, &self.entry),
            project: Arc::clone(&self.project),
            isolates: None,
            wrong: None,
            kept: Arc::clone(&self.kept),
            version: Arc::clone(&self.version),
        };
        open.set(Some(task.answer.clone()));
        let (served, _) = in_isolate(&self.own, start, |scope| {
            let clock = Arc::clone(&State::of(scope).step);
            clock.start();
            let host = host::object(scope).into();
            let exports = load(scope, &self.entry)?;
            let function = call(scope, exports, "serve", &[host])?;
            let function = v8::Local::<v8::Function>::try_from(function)
                .map_err(|_| format!("serve of {} gave no function", self.entry))?;
            // The code of the run loads the same modules, and has their output.
            State::of(scope).printed.clear();
            let mut now = task;
            let mut place = place;
            loop {
                open.set(Some(now.answer.clone()));
                v8::scope!(let scope, scope);
                let step = v8::json::parse(scope, string(scope, &now.step));
                let made = ended(scope, function, &[step.ok_or("a step is JSON")?])?;
                let Stepped { value, bytes, last } = stepped(scope, made, now.form)?;
                let printed = std::mem::take(&mut State::of(scope).printed);
                clock.stop();
                open.take();
                self.give(&now.answer, Ok(Answer { value, bytes, printed }));
                drop(place);
                if last {
                    return Ok(());
                }
                let Some(next) = self.next() else { return Ok(()) };
                now = next;
                let Some(next) = self.place() else { return Ok(()) };
                place = next;
                clock.start();
            }
        });
        served
    }
}

/// The host of the other isolates: they read the files of the run. `State::say` has their output, and `may_change` refuses
/// their changes.
struct Worker {
    env: Env,
    files: Arc<dyn Files>,
}

fn refused<T>() -> io::Result<T> {
    let why = "only the first isolate of a run does this";
    Err(io::Error::new(ErrorKind::PermissionDenied, why))
}

impl Host for Worker {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> FreeMemory {
        Arc::new(|| 0)
    }
    fn stdout(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stderr(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stdin(&mut self) -> io::Result<String> {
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
        Arc::new(|_| Err("only the first isolate of a run does this".to_owned()))
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        refused()
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        refused()
    }
}
