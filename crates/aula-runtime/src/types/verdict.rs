//! What the check of the types says about a run, for all the threads of the run. The code of the run does not wait for it:
//! only what the code does outside the isolates waits.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::Diagnostic;

use crate::limits::Own;

/// Why a run ends: its type errors, or the text of a check that failed.
pub type Wrong = Result<Vec<Diagnostic>, String>;

#[derive(Default)]
pub struct Verdict {
    state: Mutex<Said>,
    changed: Condvar,
}

#[derive(Default)]
struct Said {
    /// The number of questions with no answer.
    open: usize,
    wrong: Option<Wrong>,
}

impl Verdict {
    fn state(&self) -> MutexGuard<'_, Said> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A question starts.
    pub fn ask(&self) {
        self.state().open += 1;
    }

    /// A question has its answer: `wrong` ends the run.
    pub fn answer(&self, wrong: Option<Wrong>) {
        let mut state = self.state();
        state.open -= 1;
        if state.wrong.is_none() {
            state.wrong = wrong;
        }
        drop(state);
        self.changed.notify_all();
    }

    /// Whether an answer comes.
    pub fn open(&self) -> bool {
        self.state().open > 0
    }

    /// Whether the run must end.
    pub fn wrong(&self) -> bool {
        self.state().wrong.is_some()
    }

    /// Why the run ends.
    pub fn take(&self) -> Option<Wrong> {
        self.state().wrong.take()
    }

    /// Wakes the thread that waits: the run ended.
    pub fn wake(&self) {
        // With the lock, the thread is not between its look at the end and its wait.
        drop(self.state());
        self.changed.notify_all();
    }

    /// Waits until each question has its answer: whether the types are correct. The caller of a run can stop the
    /// wait: the thread that looks at the isolate then calls `wake`.
    pub fn passes(&self, own: &Own) -> bool {
        let wait = |state: &mut Said| state.wrong.is_none() && state.open > 0 && !own.stopped();
        let state =
            self.changed.wait_while(self.state(), wait).unwrap_or_else(PoisonError::into_inner);
        state.wrong.is_none() && !own.stopped()
    }
}
