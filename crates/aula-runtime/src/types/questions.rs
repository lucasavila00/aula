//! The questions of a run to the check of its types (`host.types`). The check is on its own thread, and the code does not
//! wait for it. What the code does outside the isolates waits (`State::types_pass`), so a run with a type error does
//! nothing but show the errors: they end all its code, and the program runs again only to show them.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;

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
    /// The path of the entry.
    entry: String,
    /// The entry loaded, and no question had it. Each question has it.
    entry_waits: bool,
    /// From `types.use` on.
    videos: Option<TypesVideos>,
    /// The lazy parts that load now: one question has them all.
    loading: Vec<String>,
    /// The code of the parts that load now. It runs after the question.
    waiting: Vec<v8::Global<v8::PromiseResolver>>,
}

impl Drop for Questions {
    fn drop(&mut self) {
        // A `tsc` with no answer does not hold the next runs, when a person stops the run that waits for it.
        if self.own.stopped() && self.own.types.open() {
            self.kept.open.end(&self.tsc);
        }
    }
}

impl Questions {
    /// The module `path` loads with its imports. The next question has a lazy part.
    pub fn loads(&mut self, path: &str) {
        if path == self.entry {
            self.entry_waits = true;
        } else {
            self.loading.push(path.to_owned());
        }
    }

    /// Whether only the entry loaded, and the videos of the command are not known. A question would have all the videos.
    pub fn too_early(&self) -> bool {
        self.entry_waits && self.videos.is_none() && self.loading.is_empty()
    }

    /// Whether the types of all that loaded are correct.
    pub fn passed(&self) -> bool {
        let asked = self.loading.is_empty() && !self.entry_waits;
        asked && !self.own.types.open() && !self.own.types.wrong()
    }

    /// Asks for the types of all that loaded, when no question had it.
    pub fn ask(&mut self) {
        if self.loading.is_empty() && !self.entry_waits {
            return;
        }
        self.entry_waits = false;
        self.own.types.ask();
        let parts = std::mem::take(&mut self.loading);
        if self
            .asks
            .send(Question { parts, videos: self.videos.clone().unwrap_or_default() })
            .is_err()
        {
            // The check ended with its error.
            self.own.types.answer(None);
        }
    }
}

/// Asks for the types of the parts that load now, and lets their code run. `false`: no part waits.
pub fn ask_loading(scope: &mut v8::PinScope<'_, '_>) -> bool {
    let Some(types) = &mut State::of(scope).types else { return false };
    if types.waiting.is_empty() {
        return false;
    }
    if !types.loading.is_empty() {
        types.ask();
    }
    for one in std::mem::take(&mut types.waiting) {
        let nothing = v8::undefined(scope).into();
        v8::Local::new(scope, one).resolve(scope, nothing);
    }
    true
}

/// A promise that has its value when a question has all the parts that load now.
pub fn asked<'s>(scope: &mut v8::PinScope<'s, '_>) -> Option<v8::Local<'s, v8::Promise>> {
    let promise = v8::PromiseResolver::new(scope)?;
    let kept = v8::Global::new(scope, promise);
    match &mut State::of(scope).types {
        Some(types) if !types.loading.is_empty() => types.waiting.push(kept),
        _ => {
            let nothing = v8::undefined(scope).into();
            promise.resolve(scope, nothing)?;
        }
    }
    Some(promise.get_promise(scope))
}

/// `types.start(input)`: starts the check of the types of the open repository. It gives a promise of the type errors. In a
/// run that shows the errors of the run before, it has them at once. In another run it has no value.
pub fn start(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(input) = json::<TypesInput>(scope, &args, "types.start") else { return };
    let Some(errors) = v8::PromiseResolver::new(scope) else { return };
    given.set(errors.get_promise(scope).into());
    let state = State::of(scope);
    if let Some(wrong) = &state.wrong {
        let wrong = wrong
            .clone()
            .and_then(|errors| serde_json::to_string(&errors).map_err(|error| error.to_string()));
        let wrong = wrong.and_then(|errors| {
            let errors = string(scope, &errors);
            v8::json::parse(scope, errors).ok_or_else(|| "the type errors do not read".to_owned())
        });
        match wrong {
            Ok(wrong) => errors.resolve(scope, wrong),
            Err(error) => errors.reject(scope, Failure::from(error).error(scope)),
        };
        return;
    }
    let started = if state.types.is_some() {
        Err("a run checks its types one time".to_owned().into())
    } else {
        let code = scope.thread_safe_handle();
        started(State::of(scope), input, code)
    };
    if let Some(types) = settled(scope, started) {
        State::of(scope).types = Some(types);
    }
}

/// `types.use(videos)`: gives the check the videos, when the entry ran. From then on, the code waits for the types before it
/// changes something. With no videos, a question leaves out nothing.
pub fn use_videos(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(videos) = json::<TypesVideos>(scope, &args, "types.use") else { return };
    if let Some(types) = &mut State::of(scope).types {
        types.videos = Some(videos);
    }
}

fn started(
    state: &State,
    input: TypesInput,
    code: v8::IsolateHandle,
) -> Result<Questions, Failure> {
    let tsc = state.host.tsc().map_err(|error| Failure::of_file(&error, "start tsc"))?;
    let kept = Arc::clone(&state.kept);
    let entry = input.entry.clone();
    let loader = state.repository.get().ok_or_else(|| "no repository is open".to_owned())?;
    let check =
        super::start(&kept.open, Arc::clone(&state.files), &tsc, input, Arc::clone(loader))?;
    let (tsc, address, own) = (check.tsc(), state.address, state.own.clone());
    let (asks, asked) = channel();
    let of_check = Arc::clone(&kept);
    let work = move || answers(check, &asked, &(address, code), &own, &of_check.open);
    thread::Builder::new().spawn(work).map_err(|error| Failure::from(error.to_string()))?;
    Ok(Questions {
        kept,
        own: state.own.clone(),
        tsc,
        asks,
        entry,
        entry_waits: false,
        videos: None,
        loading: Vec::new(),
        waiting: Vec::new(),
    })
}

/// Answers each question of `asked`, until the run at `address` ends. A `tsc` that failed is not in `open` when the run gets
/// the error.
fn answers(
    mut check: Check,
    asked: &Receiver<Question>,
    (address, code): &(usize, v8::IsolateHandle),
    own: &Own,
    open: &Open,
) {
    let tsc = check.tsc();
    let opened = caught(|| check.base().map(drop));
    while let Ok(question) = asked.recv() {
        let answer = opened.clone().and_then(|()| caught(|| check.errors(question)));
        let failed = answer.is_err();
        if failed {
            open.end(&tsc);
        }
        let wrong = answer.map_or_else(
            |error| Some(Err(error)),
            |errors| (!errors.is_empty()).then_some(Ok(errors)),
        );
        let ends = wrong.is_some();
        own.types.answer(wrong);
        if ends {
            // The code of the run is busy.
            code.terminate_execution();
        }
        // The run can wait for other work.
        platform::post_call(*address, |scope| State::of(scope).types_answered());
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
