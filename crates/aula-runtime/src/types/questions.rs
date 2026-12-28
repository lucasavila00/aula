//! The check of the types of a run (`project::open`). It is on its own thread, and the code does not wait for it. What the
//! code does outside the isolates waits (`State::types_pass`), so a run with a type error does nothing but show the errors:
//! they end all its code, and the program runs again only to show them.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::thread;

use super::Check;
use super::client::{Open, Tsc};
use crate::host::{Failure, Scope};
use crate::kept::Kept;
use crate::limits::Own;
use crate::nodes::defect;
use crate::platform;
use crate::project::Project;
use crate::run::State;

/// The check of a run.
pub struct Questions {
    kept: Arc<Kept>,
    own: Own,
    tsc: Arc<Tsc>,
}

impl Drop for Questions {
    fn drop(&mut self) {
        // A `tsc` with no answer does not hold the next runs, when a person stops the run that waits for it.
        if self.own.stopped() && self.own.types.open() {
            self.kept.open.end(&self.tsc);
        }
        self.kept.open.used(&self.tsc);
    }
}

/// Starts the check of the types of `project`, which the run just opened.
pub fn start(scope: Scope<'_, '_, '_>, project: &Arc<Project>) -> Result<(), Failure> {
    let code = scope.thread_safe_handle();
    let state = State::of(scope);
    let tsc = state.host.tsc().map_err(|error| Failure::of_file(&error, "start tsc"))?;
    let kept = Arc::clone(&state.kept);
    // The build of the program puts them next to its module.
    let types = state.modules.next_to_entry("types/node_modules");
    let check = super::start(&kept.open, &tsc, types, Arc::clone(project))?;
    let (tsc, address, own) = (check.tsc(), state.address, state.own.clone());
    let of_check = Arc::clone(&kept);
    let work = {
        let own = own.clone();
        move || answers(check, address, &code, &own, &of_check.open)
    };
    own.types.ask();
    thread::Builder::new().spawn(work).map_err(|error| Failure::from(error.to_string()))?;
    state.types = Some(Questions { kept, own, tsc });
    Ok(())
}

/// Checks the types of the run at `address`, whose code is `code`. A `tsc` that failed is not in `open` when the run gets the
/// error.
fn answers(mut check: Check, address: usize, code: &v8::IsolateHandle, own: &Own, open: &Open) {
    let tsc = check.tsc();
    let answer = caught(|| check.errors());
    if answer.is_err() {
        open.end(&tsc);
    }
    let wrong = answer
        .map_or_else(|error| Some(Err(error)), |errors| (!errors.is_empty()).then_some(Ok(errors)));
    let ends = wrong.is_some();
    own.types.answer(wrong);
    if ends {
        // The code of the run is busy.
        code.terminate_execution();
    }
    // The run can wait for other work.
    platform::post_call(address, |_| ());
    // The run can end before this thread, which also uses the `tsc`.
    open.used(&tsc);
}

/// The result of `check`, also when it has a defect.
fn caught<T>(check: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(check)).unwrap_or_else(|panic| Err(defect(&*panic)))
}
