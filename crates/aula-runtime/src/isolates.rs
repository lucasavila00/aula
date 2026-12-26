//! The other isolates of a run: each one is on its own thread, and does work for the code of the run. The number of them
//! follows the cores, the free memory and the work that waits, as that of the threads that draw (`jobs`). A run with a
//! memory limit has no more memory than that limit.
//!
//! The code of the run gives a value to start with, and then tasks. An isolate calls `serve(start, host)` of the same
//! module as the run, which gives a function, and calls that function for each task. The values go from isolate to
//! isolate as `structuredClone` copies them.

use std::cell::Cell;
use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread;
use std::time::Instant;

use crate::gate::Place;
use crate::host::{Args, Failure, Return, Scope, set};
use crate::jobs::{self, RESERVE, Threads, Waiting, text_of_panic};
use crate::kept::Kept;
use crate::limits::Own;
use crate::modules::Modules;
use crate::outside::Going;
use crate::project::Project;
use crate::run::{Printed, Start, State, call, ended, in_isolate, load, string, text_of};
use crate::web::throw_type;
use crate::{
    Env, Files, FreeMemory, Host, MayFetch, Module, Program, RunError, StepResult, host, platform,
};

/// The memory that an isolate can use, in bytes: about 200 MB for the chapters of a video with large pictures.
const ISOLATE_MEMORY: u64 = 384 << 20;

/// The stack of a thread: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// A task, with the value that starts its isolate. Each one is a copy of V8.
struct Task {
    start: Arc<Vec<u8>>,
    task: Vec<u8>,
}

/// What a task gave, and what the isolate wrote in it.
struct Answer {
    value: Vec<u8>,
    printed: Vec<Printed>,
}

/// What each thread needs.
struct Source {
    /// The start of the run.
    start: Instant,
    modules: BTreeMap<String, Module>,
    entry: String,
    version: Arc<str>,
    env: Env,
    files: Arc<dyn Files>,
    project: Arc<OnceLock<Arc<Project>>>,
    own: Own,
    kept: Arc<Kept>,
    free: FreeMemory,
    going: Going,
    /// The number of isolates that the run has now.
    count: Mutex<usize>,
}

/// The other isolates of a run. The drop ends their code, and waits for their threads. It does not wait when the run has a
/// type error: an isolate that starts ends only after its start, and the person waits for the error.
pub struct Isolates {
    source: Arc<Source>,
    threads: Threads<Task>,
    starts: Vec<Arc<Vec<u8>>>,
    /// The memory for them, before the first one starts.
    free: Option<u64>,
}

impl Isolates {
    pub fn new(
        program: &Program<'_>,
        host: &dyn Host,
        start: Instant,
        own: &Own,
        project: Arc<OnceLock<Arc<Project>>>,
    ) -> Self {
        let env = host.env();
        Self {
            threads: Threads::new(env.cores, ISOLATE_MEMORY),
            source: Arc::new(Source {
                start,
                modules: program.modules.clone(),
                entry: program.entry.to_owned(),
                version: program.version.into(),
                env,
                files: host.files(),
                project,
                own: own.of_others(),
                kept: Arc::clone(&program.kept),
                free: host.free_memory(),
                going: Going::default(),
                count: Mutex::default(),
            }),
            starts: Vec::new(),
            free: None,
        }
    }

    /// Whether a task has no result yet.
    pub fn any(&self) -> bool {
        self.threads.any()
    }
}

impl Drop for Isolates {
    fn drop(&mut self) {
        self.source.own.stop.store(true, Ordering::Relaxed);
        self.source.kept.steps.wake();
        self.source.going.end();
        if self.source.own.types.wrong() {
            self.threads.leave();
        } else {
            self.threads.end();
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
fn value_of<'s>(scope: &v8::PinScope<'s, '_>, copy: &[u8]) -> Option<v8::Local<'s, v8::Value>> {
    let context = scope.get_current_context();
    let copy = v8::ValueDeserializer::new(scope, Box::new(Copies), copy);
    v8::ValueDeserializerHelper::read_header(&copy, context)?;
    copy.read_value(context)
}

/// `isolates.add(start)`: the number of a value that starts isolates.
pub fn add(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(start) = copy(scope, args.get(0)) else { return };
    let Some(isolates) = &mut State::of(scope).isolates else { return };
    given.set_uint32(u32::try_from(isolates.starts.len()).unwrap_or(u32::MAX));
    isolates.starts.push(Arc::new(start));
}

/// `isolates.run(start, task)`: a promise of what the function of an isolate that started with the value `start` gives
/// for `task`: `value`, and what the isolate wrote in the task, `printed`.
pub fn run(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let start = args.get(0).uint32_value(scope).map(|start| start as usize);
    let Some(task) = copy(scope, args.get(1)) else { return };
    let Some(promise) = v8::PromiseResolver::new(scope) else { return };
    let kept = v8::Global::new(scope, promise);
    let state = State::of(scope);
    let free = state.free_memory();
    let Some(isolates) = &mut state.isolates else { return };
    let Some(start) = start.and_then(|start| isolates.starts.get(start)).cloned() else {
        return throw_type(scope, "isolates.run: give a number of isolates.add");
    };
    // Before the first isolate: their memory is not free when the next one starts.
    isolates.free.get_or_insert(free);
    isolates.threads.add(kept, Task { start, task });
    given.set(promise.get_promise(scope).into());
    grow(scope);
}

impl Source {
    /// Waits for a place in which an isolate works. `None`: the run ended.
    fn place(&self) -> Option<Place<'_>> {
        self.kept.steps.enter(self.own.run, || self.own.ended())
    }

    /// Calls `work` on the thread of the run at `run`. After the end of the run, it does nothing: another isolate can have
    /// the address then.
    fn call(&self, run: usize, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
        self.going.hold(|| platform::post_call(run, work));
    }

    fn count(&self) -> MutexGuard<'_, usize> {
        self.count.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether one more isolate can start now, when the run has `count`: the memory is free. The first one always starts.
    fn room(&self, count: usize) -> bool {
        count == 0 || (self.free)() >= RESERVE + ISOLATE_MEMORY
    }

    /// Counts one more isolate, when there is room for it.
    fn one_more(&self) -> bool {
        let mut count = self.count();
        let room = self.room(*count);
        *count += usize::from(room);
        room
    }
}

fn grow(scope: Scope<'_, '_, '_>) {
    let State { address, isolates, .. } = State::of(scope);
    let Some(Isolates { source, threads, free, .. }) = isolates else { return };
    let address = *address;
    let count = *source.count();
    if !source.room(count) {
        return;
    }
    threads.grow(free.unwrap_or(0), |waiting| {
        let source = Arc::clone(source);
        let work = move || work(address, &source, &waiting);
        let thread = thread::Builder::new().stack_size(STACK).spawn(work);
        // As `thread::spawn`, which gives no stack size.
        thread.expect("the system starts a thread")
    });
}

/// One thread: does the tasks of `waiting` in an isolate until the run ends. After an error, and when the function says
/// so, the next task gets a new isolate. With no memory for its isolate, the thread ends, and the isolates that the run
/// has do its task.
fn work(run: usize, source: &Source, waiting: &Waiting<Task>) {
    let mut first = None;
    while let Some(task) = first.take().or_else(|| jobs::next(waiting)) {
        // An isolate starts in a place too.
        let Some(place) = source.place() else { return };
        // After the wait for the place: other runs can have the memory now.
        if !source.one_more() {
            let (id, task) = task;
            return source.call(run, move |scope| again(scope, id, task));
        }
        // The task that has no answer yet.
        let open = Cell::new(Some(task.0));
        let answer = |result: Result<Answer, Failure>| {
            if let Some(id) = open.take() {
                source.call(run, move |scope| finish(scope, id, result));
            }
        };
        let serve = || serve(source, waiting, place, task, &open, &answer);
        let served = catch_unwind(AssertUnwindSafe(serve));
        *source.count() -= 1;
        let error = match served {
            Ok(Ok(next)) => {
                first = next;
                continue;
            }
            Ok(Err(error)) => error.to_string(),
            Err(panic) => format!("a defect of aula: {}", text_of_panic(&*panic)),
        };
        answer(Err(error.into()));
        if source.own.ended() {
            return;
        }
    }
}

/// Does `task` in `place`, and the next ones, in one isolate. `open` has the task that runs, until `answer` gets its result. It gives a
/// task that it took and that needs another isolate.
fn serve<'a>(
    source: &'a Source,
    waiting: &Waiting<Task>,
    place: Place<'a>,
    task: (u32, Task),
    open: &Cell<Option<u32>>,
    answer: &dyn Fn(Result<Answer, Failure>),
) -> Result<Option<(u32, Task)>, RunError> {
    let start = Start {
        start: source.start,
        host: Box::new(Worker { env: source.env.clone(), files: Arc::clone(&source.files) }),
        modules: Modules::new(&source.modules, &source.entry),
        project: Arc::clone(&source.project),
        isolates: None,
        wrong: None,
        kept: Arc::clone(&source.kept),
        version: Arc::clone(&source.version),
    };
    let (next, _) = in_isolate(&source.own, start, |scope| {
        let clock = Arc::clone(&State::of(scope).step);
        clock.start();
        let first = Arc::clone(&task.1.start);
        let value = read(scope, &first)?;
        let host = host::object(scope).into();
        let exports = load(scope, &source.entry)?;
        let function = call(scope, exports, "serve", [value, host])?;
        let function = v8::Local::<v8::Function>::try_from(function)
            .map_err(|_| format!("serve of {} gave no function", source.entry))?;
        // The code of the run loads the same modules, and has their output.
        State::of(scope).printed.clear();
        let mut now = task;
        let mut place = place;
        loop {
            open.set(Some(now.0));
            v8::scope!(let scope, scope);
            let task = read(scope, &now.1.task)?;
            let made = ended(scope, function, &[task])?;
            v8::tc_scope!(let tc, scope);
            let made = made.to_object(tc).ok_or("a task gave no object")?;
            let value = made.get(tc, string(tc, "value").into());
            let last = made.get(tc, string(tc, "last").into()).is_some_and(|last| last.is_true());
            let Some(value) = value.and_then(|value| copy(tc, value)) else {
                return Err(tc.exception().map_or_else(String::new, |error| text_of(tc, error)));
            };
            let printed = std::mem::take(&mut State::of(tc).printed);
            clock.stop();
            answer(Ok(Answer { value, printed }));
            drop(place);
            if last {
                return Ok(None);
            }
            match jobs::next(waiting) {
                None => return Ok(None),
                Some(next) if !Arc::ptr_eq(&next.1.start, &first) => return Ok(Some(next)),
                Some(next) => now = next,
            }
            place = match source.place() {
                Some(place) => place,
                None => return Ok(None),
            };
            clock.start();
        }
    });
    next
}

/// The value of `copied`, or the text of the error.
fn read<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    copied: &[u8],
) -> Result<v8::Local<'s, v8::Value>, String> {
    value_of(scope, copied).ok_or_else(|| "a value of another isolate does not read".to_owned())
}

/// Gives the task `id` to the threads again.
fn again(scope: Scope<'_, '_, '_>, id: u32, task: Task) {
    if let Some(isolates) = &mut State::of(scope).isolates {
        isolates.threads.again(id, task);
    }
}

/// Gives the `result` of the task `id` to its promise.
fn finish(scope: &mut v8::PinScope<'_, '_>, id: u32, result: Result<Answer, Failure>) {
    let State { isolates, own, .. } = State::of(scope);
    // The run ends with its limit or its stop, and not with the error of the task.
    if own.ended() {
        return;
    }
    let Some(promise) = isolates.as_mut().and_then(|isolates| isolates.threads.take(id)) else {
        return;
    };
    grow(scope);
    let promise = v8::Local::new(scope, promise);
    let value = result.and_then(|Answer { value, printed: texts }| {
        let answer = v8::Object::new(scope);
        let value = read(scope, &value)?;
        set(scope, answer, "value", value);
        let mut printed: Vec<v8::Local<'_, v8::Value>> = Vec::new();
        for Printed { message, text } in texts {
            let one = v8::Object::new(scope);
            set(scope, one, "message", v8::Boolean::new(scope, message).into());
            set(scope, one, "text", string(scope, &text).into());
            printed.push(one.into());
        }
        set(scope, answer, "printed", v8::Array::new_with_elements(scope, &printed).into());
        Ok(answer)
    });
    match value {
        Ok(value) => promise.resolve(scope, value.into()),
        Err(failure) => promise.reject(scope, failure.error(scope)),
    };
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
