//! What the runs of a process share, and how another thread stops a run.

use std::fmt;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::isolates::ISOLATE_MEMORY;
use crate::nodes::{NO_WORK, Queue};
use crate::times::Times;
use crate::types::client::Open;
use crate::voice::Models;
use crate::wasm::Compiled;

/// What a process keeps from one run to the next: the compiled WebAssembly modules, and the weights of the voices and of
/// the G2Ps. They are files of aula. It also keeps the predicted times of the sentences, and the `tsc` of each project open.
/// Nothing in it is a value that the code of a run made. The runs that go on at the same time share the cores and the memory with it.
pub struct Kept {
    pub(crate) compiled: Compiled,
    pub(crate) models: Models,
    /// Locked only to look and to put, and never while the voice predicts.
    pub(crate) times: Mutex<Times>,
    /// The `tsc` of each project.
    pub(crate) open: Open,
    /// Which work of the runs starts next.
    pub(crate) queue: Arc<Queue>,
    last_run: AtomicU64,
}

impl Kept {
    /// For a computer with `cores` cores. The process has at most `max_memory` bytes.
    #[must_use]
    pub fn new(cores: u32, max_memory: u64) -> Self {
        Self {
            compiled: Compiled::default(),
            models: Models::default(),
            times: Mutex::default(),
            open: Open::default(),
            queue: Arc::new(Queue::new(cores.max(1) as usize, max_memory, NO_WORK, ISOLATE_MEMORY)),
            last_run: AtomicU64::new(0),
        }
    }

    /// Frees the work spaces of the models. The next sentence makes one again. Call it when no run goes on.
    pub fn trim(&self) {
        self.models.trim();
    }

    /// Ends the `tsc` of each project with no run for `unused`.
    pub fn end_unused(&self, unused: Duration) {
        self.open.end_unused(unused);
    }

    /// The number of a new run.
    pub(crate) fn new_run(&self) -> u64 {
        self.last_run.fetch_add(1, Ordering::Relaxed) + 1
    }
}

impl fmt::Debug for Kept {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Kept").finish_non_exhaustive()
    }
}

/// Stops a run from another thread. The run then ends with `RunError::Stopped`.
#[derive(Clone, Debug, Default)]
pub struct RunStop(Arc<AtomicBool>);

impl RunStop {
    /// Stops the run. It ends some milliseconds later: `Program::run` gives the error.
    pub fn stop(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    /// Whether another thread stopped the run.
    pub(crate) fn stopped(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}
