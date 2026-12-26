//! What the runs of a process share, and how another thread stops a run.

use std::fmt;
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use crate::gate::{Gate, Limit};
use crate::voice::Models;
use crate::wasm::Compiled;

/// What a process keeps from one run to the next: the compiled WebAssembly modules, and the weights of the voices and of
/// the G2Ps. They are files of aula. Nothing in it is a value that the code of a run made. The runs that go on at the same
/// time share the cores with it.
pub struct Kept {
    pub(crate) compiled: Compiled,
    pub(crate) models: Models,
    /// The places of the work in the other isolates of the runs: the steps of the chapters.
    pub(crate) steps: Gate,
    /// The places of the jobs in native code. They are not those of `steps`: a step has its place while it waits for a
    /// job.
    pub(crate) jobs: Gate,
    last_run: AtomicU64,
}

impl Kept {
    /// `steps` is the limit of the work in the other isolates of the runs, and `jobs` that of the work in native code. Each
    /// one has as many places as the computer has cores.
    ///
    /// # Errors
    ///
    /// The system starts no thread.
    pub fn new(steps: Limit, jobs: Limit) -> io::Result<Self> {
        Ok(Self {
            compiled: Compiled::default(),
            models: Models::default(),
            steps: Gate::new(steps)?,
            jobs: Gate::new(jobs)?,
            last_run: AtomicU64::new(0),
        })
    }

    /// Frees the work spaces of the models. The next sentence makes one again. Call it when no run goes on.
    pub fn trim(&self) {
        self.models.trim();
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
