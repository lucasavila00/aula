//! The works of a run that draw, encode or speak, and what stops them.

use std::any::Any;
use std::panic::resume_unwind;
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

use crate::ffmpeg::Stop;
use crate::kept::Kept;

/// The works of a run. The drop stops their processes, and the works that wait for a place.
pub struct Jobs {
    stop: Arc<Stop>,
    kept: Arc<Kept>,
}

impl Jobs {
    pub fn new(kept: Arc<Kept>) -> Self {
        Self { stop: Arc::default(), kept }
    }

    /// What stops the processes of the run.
    pub fn stop(&self) -> Arc<Stop> {
        Arc::clone(&self.stop)
    }
}

impl Drop for Jobs {
    fn drop(&mut self) {
        self.stop.end();
        self.kept.gate.wake();
    }
}

pub fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
}

/// A piece of native work.
pub struct Piece<F> {
    /// The memory that it needs, in bytes.
    pub memory: u64,
    pub work: F,
}

/// What each of `pieces` gave, in their order, for a thread with no isolate: each one runs in a place of the run `run`.
/// `None`: the run ended.
pub fn at_once<T: Send>(
    kept: &Kept,
    run: u64,
    ended: impl Fn() -> bool + Sync,
    pieces: Vec<Piece<impl FnOnce() -> T + Send>>,
) -> Option<Vec<T>> {
    let count = pieces.len();
    let waiting = Mutex::new(pieces.into_iter().enumerate());
    let work = || {
        let mut made = Vec::new();
        loop {
            let next = waiting.lock().unwrap_or_else(PoisonError::into_inner).next();
            let Some((i, Piece { memory, work })) = next else { return Some(made) };
            let _place = kept.gate.enter(run, memory, &ended)?;
            made.push((i, work()));
        }
    };
    let made: Option<Vec<_>> = thread::scope(|scope| {
        let threads: Vec<_> =
            (0..count.min(kept.gate.places())).map(|_| scope.spawn(work)).collect();
        // A piece that panics is a defect: the panic goes on.
        let made =
            threads.into_iter().map(|one| one.join().unwrap_or_else(|panic| resume_unwind(panic)));
        made.collect()
    });
    let mut made: Vec<_> = made?.into_iter().flatten().collect();
    made.sort_by_key(|(i, _)| *i);
    Some(made.into_iter().map(|(_, one)| one).collect())
}
