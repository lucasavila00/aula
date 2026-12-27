//! The other isolates of a run: each one is on its own thread, and does the steps of the chapters. The queue of the process
//! says when a step starts, and whether it gets a new isolate (`cached_dag::Queue`).
//!
//! An isolate calls `serve(declared, host)` of the same module as the run, which gives a function, and calls that function for each
//! step. A step is JSON. Its answer is JSON too, with a list of files.

use std::cell::Cell;
use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread::{self, JoinHandle};

use aula_command::BuildStep;
use tokio::sync::oneshot::{Sender, channel};

use crate::host::serve;
use crate::kept::Kept;
use crate::limits::Own;
use crate::modules::Modules;
use crate::nodes::{Layer, Place, VideoNode, defect};
use crate::outside::received;
use crate::project::Project;
use crate::run::{Printed, Start, State, ended, in_isolate, load, string, text_of};
use crate::web::contents;
use crate::{Env, Files, Host, MayFetch, Module, Program, RunError};

/// The memory of an isolate, with the steps that it does.
pub const ISOLATE_MEMORY: u64 = 224 << 20;

/// The stack of a thread: more than V8 uses of it (1 MB).
const STACK: usize = 4 << 20;

/// What the function of the steps gives: the object `{ value, bytes, last }`.
pub struct Stepped {
    pub value: Vec<u8>,
    /// The files that go with the value: a scene, and the pictures and the clips that it shows.
    pub bytes: Vec<Vec<u8>>,
    /// Whether the isolate can do no other step.
    pub last: bool,
}

/// Reads what a step `made`.
pub fn stepped(
    scope: &mut v8::PinScope<'_, '_>,
    made: v8::Local<'_, v8::Value>,
) -> Result<Stepped, String> {
    v8::tc_scope!(let tc, scope);
    let made = made.to_object(tc).ok_or("a step gave no object")?;
    let last = made.get(tc, string(tc, "last").into()).is_some_and(|last| last.is_true());
    let value = made.get(tc, string(tc, "value").into()).and_then(|value| {
        v8::json::stringify(tc, value).map(|text| text.to_rust_string_lossy(tc).into_bytes())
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
    layer: Layer,
    place: Place,
    /// Its number, in the order of the arrival.
    number: u64,
    step: String,
    answer: Sender<Got>,
}

/// The steps that wait, and the isolates.
#[derive(Default)]
struct Work {
    waiting: Vec<Task>,
    last: u64,
    /// The number of steps with no answer.
    open: usize,
    threads: Vec<JoinHandle<()>>,
    /// The run ended.
    ended: bool,
}

/// What does the steps of a run.
pub struct Pool {
    modules: BTreeMap<String, Module>,
    entry: String,
    version: Arc<str>,
    env: Env,
    files: Arc<dyn Files>,
    project: Arc<OnceLock<Arc<Project>>>,
    pub own: Own,
    pub kept: Arc<Kept>,
    work: Mutex<Work>,
}

/// The other isolates of a run. The drop ends their code, and waits for their threads. It does not wait when the run has a
/// type error: an isolate that starts ends only after its start, and the person waits for the error.
pub struct Isolates(pub Arc<Pool>);

impl Isolates {
    pub fn new(
        program: &Program<'_>,
        host: &dyn Host,
        own: &Own,
        project: Arc<OnceLock<Arc<Project>>>,
    ) -> Self {
        Self(Arc::new(Pool {
            modules: program.modules.clone(),
            entry: program.entry.to_owned(),
            version: program.version.into(),
            env: host.env(),
            files: host.files(),
            project,
            own: own.of_others(),
            kept: Arc::clone(&program.kept),
            work: Mutex::default(),
        }))
    }
}

impl Drop for Isolates {
    fn drop(&mut self) {
        let Self(pool) = self;
        pool.own.stop.store(true, Ordering::Relaxed);
        let mut work = pool.work();
        work.ended = true;
        // Their answers do not come.
        work.waiting.clear();
        let threads = std::mem::take(&mut work.threads);
        drop(work);
        pool.kept.queue.end_steps(pool.own.run);
        if !pool.own.types.wrong() {
            for thread in threads {
                let _ = thread.join();
            }
        }
    }
}

impl Pool {
    fn work(&self) -> MutexGuard<'_, Work> {
        self.work.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Gives `step` to an isolate: its answer. `layer` and `place` say when it starts. The step starts also when no one awaits the answer yet.
    pub fn step(
        self: &Arc<Self>,
        layer: Layer,
        place: Place,
        step: String,
    ) -> impl Future<Output = Got> + use<> {
        let (answer, got) = channel();
        let mut work = self.work();
        if !work.ended {
            work.open += 1;
            work.last += 1;
            let number = work.last;
            work.waiting.push(Task { layer, place, number, step, answer });
            self.grow(&mut work);
            self.kept.queue.add_step(self.own.run, layer as u8, place);
        }
        received(got)
    }

    /// Starts a thread for each step with none, as far as the queue has places.
    fn grow(self: &Arc<Self>, work: &mut Work) {
        while work.threads.len() < work.open.min(self.kept.queue.places()) {
            let pool = Arc::clone(self);
            let thread = thread::Builder::new().stack_size(STACK).spawn(move || pool.serves());
            // As `thread::spawn`, which gives no stack size.
            work.threads.push(thread.expect("the system starts a thread"));
        }
    }

    /// The next step, in the order of the queue, which started one. `None`: the run ended.
    fn next(&self) -> Option<Task> {
        let mut work = self.work();
        let turn = |(_, one): &(usize, &Task)| {
            self.kept.queue.turn(one.layer as u8, one.place, one.number)
        };
        let (at, _) = work.waiting.iter().enumerate().min_by_key(turn)?;
        Some(work.waiting.remove(at))
    }

    /// Gives `got` to the one that waits for the step.
    fn give(&self, answer: Sender<Got>, got: Got) {
        self.work().open -= 1;
        // The run can end with no look at it.
        let _ = answer.send(got);
    }

    /// One thread: does the steps in an isolate until the run ends. After an error, when the function says so, and when other
    /// work needs the memory of the isolate, the next step gets a new isolate.
    fn serves(&self) {
        while let Some(isolate) = self.kept.queue.new_worker(self.own.run, || self.own.ended()) {
            // Who waits for the step that has no answer yet.
            let open = Cell::new(None);
            let served = catch_unwind(AssertUnwindSafe(|| self.serve(&isolate, &open)));
            drop(isolate);
            let error = match served {
                Ok(Ok(())) => continue,
                Ok(Err(error)) => error.to_string(),
                Err(panic) => defect(&*panic),
            };
            if let Some(answer) = open.take() {
                self.give(answer, Err(error));
            }
            if self.own.ended() {
                return;
            }
        }
    }

    /// Does steps in `isolate`. `open` has who waits for the step that runs.
    fn serve(
        &self,
        isolate: &cached_dag::Worker<'_, VideoNode>,
        open: &Cell<Option<Sender<Got>>>,
    ) -> Result<(), RunError> {
        let Some(Task { step, answer, .. }) = self.next() else { return Ok(()) };
        open.set(Some(answer));
        let start = Start {
            host: Box::new(Worker { env: self.env.clone(), files: Arc::clone(&self.files) }),
            modules: Modules::new(&self.modules, &self.entry),
            project: Arc::clone(&self.project),
            isolates: None,
            wrong: None,
            kept: Arc::clone(&self.kept),
            version: Arc::clone(&self.version),
        };
        let (served, _) = in_isolate(&self.own, start, |scope| {
            let clock = Arc::clone(&State::of(scope).step);
            clock.start();
            let exports = load(scope, &self.entry)?;
            let function = serve(scope, exports)?;
            // The code of the run loads the same modules, and has their output.
            State::of(scope).printed.clear();
            let mut now = step;
            loop {
                v8::scope!(let scope, scope);
                let step = v8::json::parse(scope, string(scope, &now));
                let made = ended(scope, function, &[step.ok_or("a step is JSON")?])?;
                let Stepped { value, bytes, last } = stepped(scope, made)?;
                let printed = std::mem::take(&mut State::of(scope).printed);
                clock.stop();
                if let Some(answer) = open.take() {
                    self.give(answer, Ok(Answer { value, bytes, printed }));
                }
                if last || !isolate.next_step(|| self.own.ended()) {
                    return Ok(());
                }
                let Some(Task { step, answer, .. }) = self.next() else { return Ok(()) };
                open.set(Some(answer));
                now = step;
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
    fn stdout(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stderr(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stdin(&mut self) -> io::Result<String> {
        refused()
    }
    fn begins(&mut self, _: BuildStep) -> io::Result<()> {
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
