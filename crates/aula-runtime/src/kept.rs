//! What a process keeps from one run to the next, and how another thread stops a run.

use std::fmt;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::voice::Models;
use crate::wasm::Compiled;

/// What a process keeps from one run to the next: the compiled WebAssembly modules, and the weights of the voices and of
/// the G2Ps. They are files of aula. Nothing in it is a value that the code of a run made.
#[derive(Default)]
pub struct Kept {
    pub(crate) compiled: Compiled,
    pub(crate) models: Models,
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
