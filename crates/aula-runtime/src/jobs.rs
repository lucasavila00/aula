//! The works of a run that draw, encode or speak: how many go on at the same time, and what stops them.

use std::any::Any;
use std::panic::resume_unwind;
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

use crate::ffmpeg::Stop;
use crate::kept::Kept;

/// The memory that a work can use, in bytes. A contact sheet of 16 pictures took about 80 MB; large
/// pictures in the scene take more.
const JOB_MEMORY: u64 = 256 << 20;
/// The memory that stays free for the other programs, in bytes.
pub const RESERVE: u64 = 1 << 30;

/// The works of a run. The drop stops their processes, and the works that wait for a place.
pub struct Jobs {
    cores: u32,
    stop: Arc<Stop>,
    kept: Arc<Kept>,
}

impl Jobs {
    /// At most `cores` works at the same time.
    pub fn new(cores: u32, kept: Arc<Kept>) -> Self {
        Self { cores, stop: Arc::default(), kept }
    }

    /// The most works that the cores and the `free` memory hold: one or more.
    pub fn at_once(&self, free: u64) -> u32 {
        let hold = free.saturating_sub(RESERVE) / JOB_MEMORY;
        self.cores.min(u32::try_from(hold).unwrap_or(u32::MAX)).max(1)
    }

    /// What stops the processes of the run.
    pub fn stop(&self) -> Arc<Stop> {
        Arc::clone(&self.stop)
    }
}

impl Drop for Jobs {
    fn drop(&mut self) {
        self.stop.end();
        self.kept.jobs.wake();
    }
}

pub fn text_of_panic(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    text.unwrap_or("a thread panicked").to_owned()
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
