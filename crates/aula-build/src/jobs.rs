//! The jobs of a run: work in native code, on threads, that gives JavaScript a promise. The isolate goes
//! on while they run. `platform` gives their results back to its thread.

use std::any::Any;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};

use crate::host::Failure;
use crate::platform;
use crate::run::{State, string};
use crate::web::bytes;

/// The memory that a job can use, in bytes. A contact sheet of 16 pictures took about 80 MB; large
/// pictures in the scene take more.
const JOB_MEMORY: u64 = 256 << 20;

/// The memory that stays free for the other programs, in bytes.
const RESERVE: u64 = 1 << 30;

/// The value of the promise of a job.
#[derive(Debug)]
pub enum Done {
    /// A string.
    Text(String),
    /// A `Uint8Array`.
    Bytes(Vec<u8>),
}

/// Whether the run ended.
#[derive(Default)]
pub struct Stop(AtomicBool);

impl Stop {
    /// An error when the run ended: a job asks between two steps, and gives the error up. No code gets
    /// it.
    pub fn check(&self) -> Result<(), Failure> {
        if self.0.load(Ordering::Relaxed) { Err("the run ended".to_owned().into()) } else { Ok(()) }
    }
}

type Work = Box<dyn FnOnce(&Stop) -> Result<Done, Failure> + Send>;

/// The jobs of one isolate. The drop stops them and waits for their threads.
pub struct Jobs {
    isolate: usize,
    cores: u64,
    /// The promise of each job that has no result yet, by its id.
    promises: HashMap<u32, v8::Global<v8::PromiseResolver>>,
    last: u32,
    /// The jobs that wait for a thread. `None` only in the drop.
    queue: Option<Sender<(u32, Work)>>,
    waiting: Arc<Mutex<Receiver<(u32, Work)>>>,
    stop: Arc<Stop>,
    threads: Vec<JoinHandle<()>>,
}

impl Jobs {
    /// The jobs of the isolate with the address `isolate`, on at most `cores` threads.
    pub fn new(isolate: usize, cores: u32) -> Self {
        let (queue, waiting) = channel();
        Self {
            isolate,
            cores: cores.into(),
            promises: HashMap::new(),
            last: 0,
            queue: Some(queue),
            waiting: Arc::new(Mutex::new(waiting)),
            stop: Arc::default(),
            threads: Vec::new(),
        }
    }

    /// Whether a job has no result yet.
    pub fn any(&self) -> bool {
        !self.promises.is_empty()
    }

    /// Starts a thread for each job with none, as far as the cores and the `free` memory hold it. One
    /// thread always runs.
    fn grow(&mut self, free: u64) {
        let hold = free.saturating_sub(RESERVE) / JOB_MEMORY;
        let most = self.cores.min(hold).max(1).min(self.promises.len() as u64);
        while (self.threads.len() as u64) < most {
            let (isolate, waiting, stop) =
                (self.isolate, Arc::clone(&self.waiting), Arc::clone(&self.stop));
            self.threads.push(thread::spawn(move || work(isolate, &waiting, &stop)));
        }
    }
}

impl Drop for Jobs {
    fn drop(&mut self) {
        self.stop.0.store(true, Ordering::Relaxed);
        self.queue = None;
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

/// One thread: does the jobs of `waiting` until the run ends.
fn work(isolate: usize, waiting: &Mutex<Receiver<(u32, Work)>>, stop: &Stop) {
    loop {
        let next = waiting.lock().unwrap_or_else(PoisonError::into_inner).recv();
        let Ok((id, job)) = next else { return };
        if stop.check().is_err() {
            return;
        }
        let result = catch_unwind(AssertUnwindSafe(|| job(stop)))
            .unwrap_or_else(|panic| Err(text_of_panic(&*panic).into()));
        platform::post_result(isolate, id, result);
    }
}

fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    format!("a defect of aula: {}", text.unwrap_or("a job panicked"))
}

/// Starts `job`, and gives its promise to `given`.
pub fn start(
    scope: &mut v8::PinScope<'_, '_>,
    mut given: v8::ReturnValue<'_>,
    job: impl FnOnce(&Stop) -> Result<Done, Failure> + Send + 'static,
) {
    let Some(promise) = v8::PromiseResolver::new(scope) else { return };
    given.set(promise.get_promise(scope).into());
    let promise = v8::Global::new(scope, promise);
    let State { host, jobs, .. } = State::of(scope);
    jobs.last += 1;
    jobs.promises.insert(jobs.last, promise);
    if let Some(queue) = &jobs.queue {
        // `waiting` is there as long as `jobs`: the queue is open.
        let _ = queue.send((jobs.last, Box::new(job)));
    }
    jobs.grow(host.free_memory());
}

/// Gives the `result` of the job `id` to its promise.
pub fn finish(scope: &mut v8::PinScope<'_, '_>, id: u32, result: Result<Done, Failure>) {
    v8::scope!(let scope, scope);
    let State { host, jobs, .. } = State::of(scope);
    let Some(promise) = jobs.promises.remove(&id) else { return };
    jobs.grow(host.free_memory());
    let promise = v8::Local::new(scope, promise);
    let value = match result {
        Ok(Done::Text(text)) => Ok(string(scope, &text).into()),
        Ok(Done::Bytes(file)) => bytes(scope, &file)
            .map(Into::into)
            .ok_or_else(|| "there is no memory for the result".to_owned().into()),
        Err(failure) => Err(failure),
    };
    match value {
        Ok(value) => promise.resolve(scope, value),
        Err(failure) => promise.reject(scope, failure.error(scope)),
    };
}
