//! What the check of the types found, for all the threads of the run.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::Diagnostic;

use crate::limits::Own;
use crate::lock;

#[derive(Default)]
pub struct Found {
    state: Mutex<State>,
    changed: Condvar,
}

#[derive(Default)]
struct State {
    /// Whether the check works.
    open: bool,
    findings: Vec<Diagnostic>,
}

impl Found {
    fn state(&self) -> MutexGuard<'_, State> {
        lock(&self.state)
    }

    /// The check starts.
    pub fn start(&self) {
        self.state().open = true;
    }

    /// The check ends with `findings`.
    pub fn end(&self, findings: Vec<Diagnostic>) {
        *self.state() = State { open: false, findings };
        self.changed.notify_all();
    }

    /// Whether the check works.
    pub fn open(&self) -> bool {
        self.state().open
    }

    /// Wakes the thread that waits: the run ended.
    pub fn wake(&self) {
        // With the lock, the thread is not between its look at the end and its wait.
        drop(self.state());
        self.changed.notify_all();
    }

    /// Waits for the end of the check, or until the caller stops the run: the thread that looks at the isolate then calls
    /// `wake`. Gives each finding one time.
    pub fn take(&self, own: &Own) -> Vec<Diagnostic> {
        let wait = |state: &mut State| state.open && !own.stopped();
        let state = self.changed.wait_while(self.state(), wait);
        std::mem::take(&mut state.unwrap_or_else(PoisonError::into_inner).findings)
    }
}
