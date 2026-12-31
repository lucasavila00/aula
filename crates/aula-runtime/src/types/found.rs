//! What the check of the types found, for all the threads of the run.

use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::{Diagnostic, Severity};

use crate::command::CommandName;
use crate::limits::Own;
use crate::lock;

pub struct Found {
    /// Whether a type error is an error of the command, and not a warning.
    errors: bool,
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
    /// Those of a run of the command `name`: a type error is an error of `aula check` and of each command that makes what a
    /// person keeps: a build or an MP4 file. In the other commands an author looks at a video in work, and it is a warning.
    pub fn of(name: CommandName) -> Self {
        Self {
            errors: matches!(
                name,
                CommandName::Check
                    | CommandName::Build
                    | CommandName::BuildCloud
                    | CommandName::Export
            ),
            state: Mutex::default(),
            changed: Condvar::default(),
        }
    }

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
    /// `wake`. Gives each finding one time, with its level in the command. `None`: the caller stopped the run.
    pub fn take(&self, own: &Own) -> Option<Vec<Diagnostic>> {
        let wait = |state: &mut State| state.open && !own.stopped();
        let state = self.changed.wait_while(self.state(), wait);
        let mut found = std::mem::take(&mut state.unwrap_or_else(PoisonError::into_inner).findings);
        if self.errors {
            for one in &mut found {
                one.severity = Severity::Error;
            }
        }
        (!own.stopped()).then_some(found)
    }
}
