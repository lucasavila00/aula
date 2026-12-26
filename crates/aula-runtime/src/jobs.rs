//! The jobs of a run: work in native code, on threads, that gives JavaScript a promise. The isolate goes
//! on while they run. `platform` gives their results back to its thread.

use std::any::Any;
use std::collections::HashMap;
use std::mem;
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};

use aula_narration::speech::SentenceSpeech;
use serde_json::json;

use crate::ffmpeg::Stop;
use crate::host::{Failure, set};
use crate::kept::Kept;
use crate::platform;
use crate::run::{State, string};
use crate::web::{bytes, floats};

/// The memory that a job can use, in bytes. A contact sheet of 16 pictures took about 80 MB; large
/// pictures in the scene take more.
const JOB_MEMORY: u64 = 256 << 20;

/// The memory that stays free for the other programs, in bytes.
pub const RESERVE: u64 = 1 << 30;

/// A promise that is not settled.
pub type Promise = v8::Global<v8::PromiseResolver>;

/// The value of the promise of a job.
#[derive(Debug)]
pub enum Done {
    /// A `Uint8Array`.
    Bytes(Vec<u8>),
    /// The value of a JSON text.
    Json(String),
    /// The `Right` with the speech of a sentence: its `samples` are a `Float32Array`.
    Speech(SentenceSpeech),
    /// Nothing yet: another piece of the same work gives the value (`split`).
    Part,
}

/// The way of the work to the threads: each piece with its id.
pub type Waiting<W> = Arc<Mutex<Receiver<(u32, W)>>>;

/// The next work of `waiting`. `None`: there is no more.
pub fn next<W>(waiting: &Waiting<W>) -> Option<(u32, W)> {
    waiting.lock().unwrap_or_else(PoisonError::into_inner).recv().ok()
}

/// Work on threads, with a promise for each piece.
pub struct Threads<W> {
    cores: u64,
    /// The memory that one thread can use, in bytes.
    memory: u64,
    /// The promise of each piece that has no result yet, by its id.
    promises: HashMap<u32, Promise>,
    last: u32,
    /// `None` after `end`.
    queue: Option<Sender<(u32, W)>>,
    waiting: Waiting<W>,
    threads: Vec<JoinHandle<()>>,
}

impl<W> Threads<W> {
    /// At most `cores` threads, each of which can use `memory` bytes.
    pub fn new(cores: u32, memory: u64) -> Self {
        let (queue, waiting) = channel();
        Self {
            cores: cores.into(),
            memory,
            promises: HashMap::new(),
            last: 0,
            queue: Some(queue),
            waiting: Arc::new(Mutex::new(waiting)),
            threads: Vec::new(),
        }
    }

    /// Whether a piece has no result yet.
    pub fn any(&self) -> bool {
        !self.promises.is_empty()
    }

    /// Gives `work` to the threads: `promise` gets its result.
    pub fn add(&mut self, promise: Promise, work: W) {
        self.last += 1;
        self.promises.insert(self.last, promise);
        if let Some(queue) = &self.queue {
            // `waiting` is there as long as `self`: the queue is open.
            let _ = queue.send((self.last, work));
        }
    }

    /// The promise of the piece `id`, which ended.
    pub fn take(&mut self, id: u32) -> Option<Promise> {
        self.promises.remove(&id)
    }

    /// The most threads that the cores and the `free` memory hold: one or more.
    fn most(&self, free: u64) -> u64 {
        let hold = free.saturating_sub(RESERVE) / self.memory;
        self.cores.min(hold).max(1)
    }

    /// Starts a thread with `start` for each piece with none, up to `most`.
    pub fn grow(&mut self, free: u64, start: impl Fn(Waiting<W>) -> JoinHandle<()>) {
        self.threads.retain(|thread| !thread.is_finished());
        let most = self.most(free).min(self.promises.len() as u64);
        while (self.threads.len() as u64) < most {
            self.threads.push(start(Arc::clone(&self.waiting)));
        }
    }

    /// Waits for the end of the threads.
    pub fn end(&mut self) {
        self.queue = None;
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

/// A job.
pub type Work = Box<dyn FnOnce(&Stop) -> Result<Done, Failure> + Send>;

/// The jobs of one isolate. The drop stops them and their processes, and waits for their threads.
pub struct Jobs {
    threads: Threads<Work>,
    stop: Arc<Stop>,
    /// The number of the run.
    run: u64,
    kept: Arc<Kept>,
}

impl Jobs {
    /// Jobs of the run `run`, on at most `cores` threads.
    pub fn new(cores: u32, run: u64, kept: Arc<Kept>) -> Self {
        Self { threads: Threads::new(cores, JOB_MEMORY), stop: Arc::default(), run, kept }
    }

    /// Whether a job has no result yet.
    pub fn any(&self) -> bool {
        self.threads.any()
    }

    /// The most jobs that run at the same time with the `free` memory.
    pub fn at_once(&self, free: u64) -> u32 {
        u32::try_from(self.threads.most(free)).unwrap_or(u32::MAX)
    }

    /// What stops the processes of the run.
    pub fn stop(&self) -> Arc<Stop> {
        Arc::clone(&self.stop)
    }

    /// The threads for the jobs of the isolate with the address `isolate`.
    fn grow(&mut self, isolate: usize, free: u64) {
        let Self { threads, stop, run, kept } = self;
        let run = *run;
        threads.grow(free, |waiting| {
            let (stop, kept) = (Arc::clone(stop), Arc::clone(kept));
            thread::spawn(move || work(isolate, &waiting, &stop, run, &kept))
        });
    }
}

impl Drop for Jobs {
    fn drop(&mut self) {
        self.stop.end();
        self.kept.jobs.wake();
        self.threads.end();
    }
}

/// One thread: does the jobs of `waiting` until the run ends.
fn work(isolate: usize, waiting: &Waiting<Work>, stop: &Stop, run: u64, kept: &Kept) {
    while let Some((id, job)) = next(waiting) {
        let Some(place) = kept.jobs.enter(run, || stop.check().is_err()) else { return };
        let result = catch_unwind(AssertUnwindSafe(|| job(stop))).unwrap_or_else(|panic| {
            Err(format!("a defect of aula: {}", text_of_panic(&*panic)).into())
        });
        drop(place);
        platform::post_call(isolate, move |scope| finish(scope, id, result));
    }
}

pub fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}

/// Starts `job`, and gives its promise to `given`.
pub fn start(
    scope: &mut v8::PinScope<'_, '_>,
    given: v8::ReturnValue<'_>,
    job: impl FnOnce(&Stop) -> Result<Done, Failure> + Send + 'static,
) {
    if let Some(promise) = promise(scope, given) {
        begin(scope, promise, vec![Box::new(job)]);
    }
}

/// The jobs of `pieces`, one for each. Their value is that of `join` with what the pieces gave, in their order. The last piece
/// that ends does `join`. A piece that panics rejects the promise.
pub fn split<T: Send + 'static, P: FnOnce() -> T + Send + 'static>(
    pieces: Vec<P>,
    join: impl FnOnce(Vec<T>) -> Result<Done, Failure> + Send + 'static,
) -> Vec<Work> {
    if pieces.is_empty() {
        return vec![Box::new(|_| join(Vec::new()))];
    }
    let made: Vec<Option<T>> = pieces.iter().map(|_| None).collect();
    let shared = Arc::new(Mutex::new((made, Some(join))));
    let job = |(i, piece): (usize, P)| -> Work {
        let shared = Arc::clone(&shared);
        Box::new(move |_| {
            let one = piece();
            let mut all = shared.lock().unwrap_or_else(PoisonError::into_inner);
            all.0[i] = Some(one);
            if all.0.iter().any(Option::is_none) {
                return Ok(Done::Part);
            }
            let made = mem::take(&mut all.0).into_iter().flatten().collect();
            all.1.take().map_or(Ok(Done::Part), |join| join(made))
        })
    };
    pieces.into_iter().enumerate().map(job).collect()
}

/// What each of `pieces` gave, in their order, for a thread with no isolate: the pieces run on at most `most` threads, each in
/// a place of the run `run`. `None`: the run ended.
pub fn at_once<T: Send>(
    kept: &Kept,
    run: u64,
    most: usize,
    ended: impl Fn() -> bool + Sync,
    pieces: Vec<impl FnOnce() -> T + Send>,
) -> Option<Vec<T>> {
    let count = pieces.len();
    let waiting = Mutex::new(pieces.into_iter().enumerate());
    let work = || {
        let mut made = Vec::new();
        loop {
            let next = waiting.lock().unwrap_or_else(PoisonError::into_inner).next();
            let Some((i, piece)) = next else { return Some(made) };
            let _place = kept.jobs.enter(run, &ended)?;
            made.push((i, piece()));
        }
    };
    let made: Option<Vec<_>> = thread::scope(|scope| {
        let threads = count.min(most).min(kept.jobs.places());
        let threads: Vec<_> = (0..threads).map(|_| scope.spawn(work)).collect();
        // A piece that panics is a defect: the panic goes on.
        let made =
            threads.into_iter().map(|one| one.join().unwrap_or_else(|panic| resume_unwind(panic)));
        made.collect()
    });
    let mut made: Vec<_> = made?.into_iter().flatten().collect();
    made.sort_by_key(|(i, _)| *i);
    Some(made.into_iter().map(|(_, one)| one).collect())
}

/// Makes a promise and gives it to `given`.
pub fn promise(
    scope: &mut v8::PinScope<'_, '_>,
    mut given: v8::ReturnValue<'_>,
) -> Option<Promise> {
    let promise = v8::PromiseResolver::new(scope)?;
    given.set(promise.get_promise(scope).into());
    Some(v8::Global::new(scope, promise))
}

/// Gives the jobs `work` to the threads, with `promise` for all of them.
pub fn begin(scope: &mut v8::PinScope<'_, '_>, promise: Promise, work: Vec<Work>) {
    let state = State::of(scope);
    let free = state.free_memory();
    for job in work {
        state.jobs.threads.add(promise.clone(), job);
    }
    state.jobs.grow(state.address, free);
}

/// Gives the `result` of the job `id` to its promise.
fn finish(scope: &mut v8::PinScope<'_, '_>, id: u32, result: Result<Done, Failure>) {
    let state = State::of(scope);
    let free = state.free_memory();
    let Some(promise) = state.jobs.threads.take(id) else { return };
    state.jobs.grow(state.address, free);
    resolve(scope, &promise, result);
}

/// Settles `promise` with `result`.
pub fn resolve(scope: &mut v8::PinScope<'_, '_>, promise: &Promise, result: Result<Done, Failure>) {
    let promise = v8::Local::new(scope, promise);
    let value = match result {
        Ok(Done::Bytes(file)) => bytes(scope, &file)
            .map(Into::into)
            .ok_or_else(|| "there is no memory for the result".to_owned().into()),
        Ok(Done::Json(json)) => of_json(scope, &json),
        Ok(Done::Speech(speech)) => speech_of(scope, &speech),
        Ok(Done::Part) => return,
        Err(failure) => Err(failure),
    };
    match value {
        Ok(value) => promise.resolve(scope, value),
        Err(failure) => promise.reject(scope, failure.error(scope)),
    };
}

fn of_json<'s>(
    scope: &v8::PinScope<'s, '_>,
    json: &str,
) -> Result<v8::Local<'s, v8::Value>, Failure> {
    let value = v8::json::parse(scope, string(scope, json));
    value.ok_or_else(|| "the result is not JSON".to_owned().into())
}

/// The value of `Done::Speech`.
fn speech_of<'s>(
    scope: &v8::PinScope<'s, '_>,
    speech: &SentenceSpeech,
) -> Result<v8::Local<'s, v8::Value>, Failure> {
    let samples = floats(scope, &speech.samples);
    let samples = samples.ok_or("there is no memory for the result".to_owned())?;
    let right = of_json(scope, &json!({ "words": speech.words }).to_string())?;
    if let Ok(right) = right.try_cast() {
        set(scope, right, "samples", samples.into());
    }
    let either = v8::Object::new(scope);
    set(scope, either, "_tag", string(scope, "Right").into());
    set(scope, either, "right", right);
    Ok(either.into())
}
