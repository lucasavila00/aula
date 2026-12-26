//! The questions of a run to the check of its types (`host.types`). The check is on its own thread. The entry runs first:
//! its code says which videos there are. The code of a lazy part runs when each question before it has its answer.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;

use aula_diagnostic::Diagnostic;
use aula_site::modules::{TypesInput, TypesVideos};

use super::client::{Open, Tsc};
use super::{Check, Question};
use crate::host::{Args, Failure, Return, Scope, json, settled};
use crate::jobs::text_of_panic;
use crate::kept::Kept;
use crate::limits::Own;
use crate::platform;
use crate::run::{State, string};

/// The check of a run.
pub struct Questions {
    kept: Arc<Kept>,
    own: Own,
    tsc: Arc<Tsc>,
    /// The way to the thread. The thread ends when it closes, after the answer that it waits for.
    asks: Sender<Question>,
    /// The promise of the type errors.
    errors: v8::Global<v8::PromiseResolver>,
    /// The path of the entry.
    entry: String,
    /// The entry loaded, and no question had it. Each question has it.
    entry_waits: bool,
    videos: TypesVideos,
    /// The lazy parts that load now: one question has them all.
    loading: Vec<String>,
    /// The number of questions with no answer.
    open: usize,
    /// What waits for these answers.
    waiting: Vec<v8::Global<v8::PromiseResolver>>,
    /// The check has errors or failed: it gives no other answer, and what waits does not go on.
    ended: bool,
}

impl Drop for Questions {
    fn drop(&mut self) {
        // A `tsc` with no answer does not hold the next runs, when a person stops the run that waits for it.
        if self.own.stopped() && self.any() {
            self.kept.open.end(&self.tsc);
        }
    }
}

impl Questions {
    /// Whether an answer comes.
    pub fn any(&self) -> bool {
        self.open > 0 && !self.ended
    }

    /// The module `path` loads with its imports. The next question has a lazy part.
    pub fn loads(&mut self, path: &str) {
        if path == self.entry {
            self.entry_waits = true;
        } else {
            self.loading.push(path.to_owned());
        }
    }

    /// Asks for the types of the modules that load.
    pub fn ask_loading(&mut self) {
        if !self.loading.is_empty() {
            self.ask();
        }
    }

    fn ask(&mut self) {
        self.open += 1;
        self.entry_waits = false;
        let parts = std::mem::take(&mut self.loading);
        // Only a check that failed has no thread for it.
        let _ = self.asks.send(Question { parts, videos: self.videos.clone() });
    }
}

/// A promise that has its value when no question waits for an answer.
pub fn answered<'s>(scope: &mut v8::PinScope<'s, '_>) -> Option<v8::Local<'s, v8::Promise>> {
    let promise = v8::PromiseResolver::new(scope)?;
    let kept = v8::Global::new(scope, promise);
    match &mut State::of(scope).types {
        Some(types) if types.open > 0 || !types.loading.is_empty() => types.waiting.push(kept),
        _ => {
            let nothing = v8::undefined(scope).into();
            promise.resolve(scope, nothing)?;
        }
    }
    Some(promise.get_promise(scope))
}

/// `types.start(input)`: starts the check of the types of the open repository. From then on, the code of each
/// lazy part runs when its types and those of the entry are correct. It gives a promise of the type errors, which has no
/// value while the types are correct.
pub fn start(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(input) = json::<TypesInput>(scope, &args, "types.start") else { return };
    let Some(errors) = v8::PromiseResolver::new(scope) else { return };
    let kept = v8::Global::new(scope, errors);
    let state = State::of(scope);
    let started = if state.types.is_some() {
        Err("a run checks its types one time".to_owned().into())
    } else {
        started(state, input, kept)
    };
    if let Some(types) = settled(scope, started) {
        State::of(scope).types = Some(types);
        given.set(errors.get_promise(scope).into());
    }
}

/// `types.use(videos)`: gives the check the videos, when the entry ran. Before that, a question leaves out no video.
pub fn use_videos(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(videos) = json::<TypesVideos>(scope, &args, "types.use") else { return };
    if let Some(types) = &mut State::of(scope).types {
        types.videos = videos;
    }
}

/// `types.checked()`: a promise that has its value when the types of all that loaded are correct. It asks for the entry
/// when no question had it.
pub fn checked(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    if let Some(types) = &mut State::of(scope).types
        && types.entry_waits
        && types.loading.is_empty()
    {
        types.ask();
    }
    if let Some(answered) = answered(scope) {
        given.set(answered.into());
    }
}

fn started(
    state: &State,
    input: TypesInput,
    errors: v8::Global<v8::PromiseResolver>,
) -> Result<Questions, Failure> {
    let tsc = state.host.tsc().map_err(|error| Failure::of_file(&error, "start tsc"))?;
    let kept = Arc::clone(&state.kept);
    let entry = input.entry.clone();
    let loader = state.repository.get().ok_or_else(|| "no repository is open".to_owned())?;
    let check =
        super::start(&kept.open, Arc::clone(&state.files), &tsc, input, Arc::clone(loader))?;
    let (tsc, address) = (check.tsc(), state.address);
    let (asks, asked) = channel();
    let of_check = Arc::clone(&kept);
    let work = move || answers(check, &asked, address, &of_check.open);
    thread::Builder::new().spawn(work).map_err(|error| Failure::from(error.to_string()))?;
    Ok(Questions {
        kept,
        own: state.own.clone(),
        tsc,
        asks,
        errors,
        entry,
        entry_waits: false,
        videos: TypesVideos::default(),
        loading: Vec::new(),
        open: 0,
        waiting: Vec::new(),
        ended: false,
    })
}

/// Answers each question of `asked` to the isolate at `address`, until the run ends. A `tsc` that failed is not in `open` when
/// the run gets the error.
fn answers(mut check: Check, asked: &Receiver<Question>, address: usize, open: &Open) {
    let tsc = check.tsc();
    let opened = caught(|| check.base().map(drop));
    while let Ok(question) = asked.recv() {
        let answer = opened.clone().and_then(|()| caught(|| check.errors(question)));
        let failed = answer.is_err();
        if failed {
            open.end(&tsc);
        }
        platform::post_call(address, move |scope| take(scope, answer));
        if failed {
            return;
        }
    }
    if opened.is_err() {
        open.end(&tsc);
    }
}

/// The result of `check`, also when it has a defect.
fn caught<T>(check: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(check))
        .unwrap_or_else(|panic| Err(format!("a defect of aula: {}", text_of_panic(&*panic))))
}

/// Takes the answer to the first open question. With no error, what waited goes on.
fn take(scope: &mut v8::PinScope<'_, '_>, answer: Result<Vec<Diagnostic>, String>) {
    let Some(types) = State::of(scope).types.as_mut().filter(|types| !types.ended) else { return };
    if answer.as_ref().is_ok_and(Vec::is_empty) {
        types.open -= 1;
        if types.open == 0 && types.loading.is_empty() {
            for one in std::mem::take(&mut types.waiting) {
                let nothing = v8::undefined(scope).into();
                v8::Local::new(scope, one).resolve(scope, nothing);
            }
        }
        return;
    }
    types.ended = true;
    let promise = types.errors.clone();
    let promise = v8::Local::new(scope, promise);
    let errors = answer.and_then(|errors| {
        let errors = serde_json::to_string(&errors).map_err(|error| error.to_string())?;
        let errors = string(scope, &errors);
        v8::json::parse(scope, errors).ok_or_else(|| "the type errors do not read".to_owned())
    });
    match errors {
        Ok(errors) => promise.resolve(scope, errors),
        Err(error) => promise.reject(scope, Failure::from(error).error(scope)),
    };
}
