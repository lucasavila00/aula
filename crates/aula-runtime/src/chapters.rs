//! The work on the chapters of a video: the read, the run in order, the predicted times of the narration and the drawing.
//! Other isolates do the steps (`isolates`), and native code gives the times (`voice`). The work on one video is on a thread
//! of its own.

use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;

use aula_diagnostic::{Diagnostic, Severity};
use aula_narration::chapters::{
    ChapterCheck, ChapterDrawing, ChapterRead, ChapterStep, CheckedChapters, CheckedPasses,
    StepWork,
};
use aula_narration::cue::CueTime;
use aula_narration::script::{ChapterText, Cue, Script, VideoText};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::host::{Either, Failure, Return, Scope, set};
use crate::isolates::{Answer, Pool};
use crate::jobs::{Promise, text_of_panic};
use crate::outside::{self, First};
use crate::project::Project;
use crate::run::{Printed, State, string};
use crate::voice::{Narrator, VoiceCall};

/// Why there is no value.
pub enum Failed {
    /// The errors of the video.
    Problems(Vec<Diagnostic>),
    /// The text of an error that is not one of the video: an isolate that does not start, or a defect.
    Isolate(String),
}

impl From<Failure> for Failed {
    fn from(failure: Failure) -> Self {
        Self::Isolate(failure.message)
    }
}

impl From<Diagnostic> for Failed {
    fn from(problem: Diagnostic) -> Self {
        Self::Problems(vec![problem])
    }
}

/// The steps of the chapters of one video.
pub struct Steps {
    pool: Arc<Pool>,
    video: String,
    /// What the code of the chapters wrote, in the order of the steps and of the chapters.
    printed: Mutex<Vec<Printed>>,
    /// What gets the lines of a long check.
    working: Option<Box<dyn Fn(String) + Send + Sync>>,
}

/// The value of an answer, or the errors that it has.
pub fn of_json<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, Failed> {
    serde_json::from_slice::<Either<Vec<Diagnostic>, T>>(bytes)
        .map_err(|error| Failed::Isolate(format!("the answer of a step: {error}")))?
        .result()
        .map_err(Failed::Problems)
}

/// The drawing of a chapter: its answer, and its files.
pub type Drawn = (Vec<u8>, Vec<Vec<u8>>);

impl Steps {
    pub fn new(
        pool: Arc<Pool>,
        video: String,
        working: Option<Box<dyn Fn(String) + Send + Sync>>,
    ) -> Self {
        Self { pool, video, printed: Mutex::default(), working }
    }

    /// What the code of the chapters wrote.
    pub fn printed(self) -> Vec<Printed> {
        self.printed.into_inner().unwrap_or_else(PoisonError::into_inner)
    }

    fn say(&self, line: impl FnOnce() -> String) {
        if let Some(working) = &self.working {
            working(line());
        }
    }

    /// Does the step of each chapter of `steps` at the same time, and gives what `read` makes of each answer, in the order of
    /// the chapters. An error is the first one in that order, and not the first in time. `done` gets the number of the ones
    /// that ended.
    fn all<T>(
        &self,
        steps: impl IntoIterator<Item = (u32, StepWork)>,
        read: impl Fn(&mut Answer) -> Result<T, Failed>,
        done: impl Fn(usize, usize) -> String,
    ) -> Result<Vec<T>, Failed> {
        let begin = |(chapter, work)| {
            let step = ChapterStep { video: self.video.clone(), chapter, work };
            let step = serde_json::to_string(&step).map_err(|e| Failed::Isolate(e.to_string()))?;
            Ok(self.pool.begin(step))
        };
        let begun = steps.into_iter().map(begin).collect::<Result<Vec<_>, Failed>>()?;
        let count = begun.len();
        let ended = begun.iter().enumerate().map(|(i, one)| {
            let mut answer = self.pool.answer(one).map_err(Failed::Isolate)?;
            let made = read(&mut answer);
            self.printed.lock().unwrap_or_else(PoisonError::into_inner).extend(answer.printed);
            self.say(|| done(i + 1, count));
            made
        });
        // Each step ends before the next work on its chapter.
        ended.collect::<Vec<_>>().into_iter().collect()
    }

    fn read(&self, chapters: &[u32]) -> Result<Vec<ChapterRead>, Failed> {
        let steps = chapters.iter().map(|&chapter| (chapter, StepWork::Read));
        let done = |done, count| format!("read {done}/{count} chapters");
        self.all(steps, |answer| of_json(&answer.value), done)
    }

    fn order(&self, passes: &[CheckedPasses]) -> Result<Vec<Vec<Diagnostic>>, Failed> {
        let step = |one: &CheckedPasses| (one.chapter, StepWork::Order { text: one.text.clone() });
        let done = |done, count| format!("ran {done}/{count} chapters");
        self.all(passes.iter().map(step), |answer| of_json(&answer.value), done)
    }

    /// Draws each chapter of `drawings` on its narration.
    pub fn draw(&self, drawings: Vec<(u32, ChapterDrawing)>) -> Result<Vec<Drawn>, Failed> {
        let steps = drawings.into_iter().map(|(chapter, one)| (chapter, StepWork::Draw(one)));
        let done = |done, count| format!("drew {done}/{count} chapters");
        let taken = |answer: &mut Answer| {
            Ok((std::mem::take(&mut answer.value), std::mem::take(&mut answer.bytes)))
        };
        self.all(steps, taken, done)
    }
}

fn is_error(problem: &Diagnostic) -> bool {
    matches!(problem.severity, Severity::Error)
}

/// What the check of a video gives.
pub struct Checked {
    pub chapters: CheckedChapters,
    /// The drawing of each chapter of `ChapterCheck::draws`: none when the chapters have no times.
    pub drawn: Vec<Drawn>,
}

fn timed_parts(done: usize, count: usize) -> String {
    format!("timed {done}/{count} parts of the narration")
}

fn text_of(read: &Value) -> Result<ChapterText, Failed> {
    serde_json::from_value(read.clone())
        .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))
}

/// The text `text` of a video with its `count` chapters, and its script. An error of a text stops it.
pub fn written(
    steps: &Steps,
    narrator: &Narrator,
    mut text: VideoText,
    count: u32,
) -> Result<(VideoText, Vec<Vec<Cue>>), Failed> {
    let mut unread = Vec::new();
    for ChapterRead { text: read, diagnostics } in steps.read(&(1..=count).collect::<Vec<_>>())? {
        match read {
            Some(read) => text.chapters.push(text_of(&read)?),
            None => unread.extend(diagnostics),
        }
    }
    if !unread.is_empty() {
        return Err(Failed::Problems(unread));
    }
    let Script { cues, lexicon, texts, .. } = narrator.script(&text)?;
    let errors: Vec<_> =
        lexicon.into_iter().chain(texts.into_iter().flatten()).filter(is_error).collect();
    if errors.is_empty() { Ok((text, cues)) } else { Err(Failed::Problems(errors)) }
}

/// The passes of `chapter` before its run in order.
fn passes_of(
    chapter: u32,
    text: Option<Value>,
    read: Vec<Diagnostic>,
    script: &Script,
) -> CheckedPasses {
    // The problems of the title are those of the video.
    let rules = script.texts.get(chapter as usize).filter(|_| chapter > 0);
    let rules = rules.cloned().unwrap_or_default();
    CheckedPasses { chapter, text, read, rules, order: None, unspoken: Vec::new() }
}

/// The check of `call`.
///
/// 1. It reads the chapters at the same time. `narrator` makes the script of the video from their texts.
/// 2. With no error in the texts, it runs each chapter in order with no clock. At the same time, `narrator` gives the times of
///    the cues of the chapters to draw.
/// 3. With no error in the video, it draws those chapters.
pub fn checked(steps: &Steps, narrator: &Narrator, call: ChapterCheck) -> Result<Checked, Failed> {
    let ChapterCheck { mut text, count, chapters, draws, keeps, failed, .. } = call;
    let read: Vec<u32> = chapters.iter().copied().filter(|&chapter| chapter > 0).collect();
    let reads = steps.read(&read)?;
    text.chapters = vec![ChapterText::default(); count as usize];
    for (&chapter, read) in read.iter().zip(&reads) {
        let place = text.chapters.get_mut(chapter as usize - 1);
        if let (Some(place), Some(read)) = (place, &read.text) {
            *place = text_of(read)?;
        }
    }
    let script = narrator.script(&text)?;
    let mut unread = Vec::new();
    let mut passes = Vec::new();
    if chapters.contains(&0) {
        passes.push(passes_of(0, None, Vec::new(), &script));
    }
    for (chapter, ChapterRead { text, diagnostics }) in read.into_iter().zip(reads) {
        let to = if text.is_none() { &mut unread } else { &mut passes };
        to.push(passes_of(chapter, text, diagnostics, &script));
    }
    let of_texts = |one: &CheckedPasses| one.read.iter().chain(&one.rules).any(is_error);
    let mut drawn = Vec::new();
    let mut timed = false;
    if !passes.iter().any(of_texts) {
        let cues = |&chapter: &u32| script.cues.get(chapter as usize).into_iter().flatten();
        let all: Vec<_> = draws.iter().flat_map(cues).collect();
        let times = thread::scope(|scope| {
            // The narrator never times a text with an error: a paragraph that is too long.
            let times = scope.spawn(|| {
                let done = |done| steps.say(|| timed_parts(done, all.len()));
                narrator.times(&all, text.place(), done)
            });
            let orders = steps.order(&passes).inspect_err(|_| narrator.stop())?;
            for (one, order) in passes.iter_mut().zip(orders) {
                one.order = Some(order);
            }
            let title = script.texts.first().into_iter().flatten();
            let of_video = script.lexicon.iter().chain(title).any(is_error);
            let of_order = |one: &CheckedPasses| one.order.iter().flatten().any(is_error);
            if failed || of_video || !unread.is_empty() || passes.iter().any(of_order) {
                narrator.stop();
                return Ok(None);
            }
            let times = times.join().unwrap_or_else(|panic| resume_unwind(panic));
            Ok::<_, Failed>(Some(times?))
        })?;
        if let Some(times) = times {
            timed = true;
            let mut times = times.into_iter();
            let mut drawings = Vec::new();
            for chapter in draws {
                let cues: Vec<_> = cues(&chapter).cloned().collect();
                let own: Vec<Option<CueTime>> = times.by_ref().take(cues.len()).collect();
                let silent = cues.iter().zip(&own).filter(|(_, time)| time.is_none());
                let silent: Vec<_> = silent.map(|(cue, _)| cue.no_spoken(chapter)).collect();
                if !silent.is_empty()
                    && let Some(one) = passes.iter_mut().find(|one| one.chapter == chapter)
                {
                    one.unspoken = silent;
                }
                let times = own.into_iter().flatten().collect();
                drawings.push((chapter, ChapterDrawing { cues, times, keeps }));
            }
            // A cue with no spoken words stops the clock.
            if passes.iter().all(|one| one.unspoken.is_empty()) {
                drawn = steps.draw(drawings)?;
            }
        }
    }
    passes.extend(unread);
    passes.sort_by_key(|one| one.chapter);
    Ok(Checked { chapters: CheckedChapters { chapters: passes, script, timed }, drawn })
}

/// The pool of the run, before its first step.
pub fn pool_of(state: &State) -> Option<Arc<Pool>> {
    let pool = Arc::clone(&state.isolates.as_ref()?.0);
    pool.measure();
    Some(pool)
}

/// Starts `work` on a thread, and gives a promise of `{ value, printed }` to `given`. `value` is an `Either` of what the
/// work gave.
pub fn start<T: Serialize + Send + 'static>(
    scope: Scope<'_, '_, '_>,
    mut given: Return<'_>,
    work: impl FnOnce(First) -> (Result<T, Failed>, Vec<Printed>) + Send + 'static,
) {
    let promise = outside::on_thread(scope, work, |scope, promise, (made, printed)| {
        finish(scope, &promise, made, printed);
    });
    if let Some(promise) = promise {
        given.set(promise.into());
    }
}

/// What `work` makes. A panic is a defect of aula.
pub fn guarded<T>(work: impl FnOnce() -> Result<T, Failed>) -> Result<T, Failed> {
    catch_unwind(AssertUnwindSafe(work)).unwrap_or_else(|panic| {
        Err(Failed::Isolate(format!("a defect of aula: {}", text_of_panic(&*panic))))
    })
}

/// Settles `promise`.
fn finish<T: Serialize>(
    scope: &mut v8::PinScope<'_, '_>,
    promise: &Promise,
    made: Result<T, Failed>,
    printed: Vec<Printed>,
) {
    let promise = v8::Local::new(scope, promise);
    // The run ends with its limit or its stop, and not with the error of the work.
    if State::of(scope).own.ended() {
        return;
    }
    match answer(scope, made, printed) {
        Ok(value) => promise.resolve(scope, value.into()),
        Err(failure) => promise.reject(scope, failure.error(scope)),
    };
}

/// The answer for JavaScript.
fn answer<'s, T: Serialize>(
    scope: &mut v8::PinScope<'s, '_>,
    made: Result<T, Failed>,
    printed: Vec<Printed>,
) -> Result<v8::Local<'s, v8::Object>, Failure> {
    let either = match made {
        Ok(right) => Either::Right { right },
        Err(Failed::Problems(left)) => Either::Left { left },
        Err(Failed::Isolate(error)) => return Err(error.into()),
    };
    let answer = v8::Object::new(scope);
    let value = serde_json::to_string(&either).map_err(|error| error.to_string())?;
    let value =
        v8::json::parse(scope, string(scope, &value)).ok_or("the answer is JSON".to_owned())?;
    set(scope, answer, "value", value);
    let mut texts: Vec<v8::Local<'_, v8::Value>> = Vec::new();
    for Printed { message, text } in printed {
        let one = v8::Object::new(scope);
        set(scope, one, "message", v8::Boolean::new(scope, message).into());
        set(scope, one, "text", string(scope, &text).into());
        texts.push(one.into());
    }
    set(scope, answer, "printed", v8::Array::new_with_elements(scope, &texts).into());
    Ok(answer)
}

/// The aula-cloud install that the hosted files of the open project come from: the server that builds, or the `cloud` of
/// `aula.json`.
pub fn cloud_of(state: &State, project: &Project) -> Option<String> {
    state.host.env().cloud.or_else(|| project.declared.json.cloud.clone())
}

/// The voice of the open project.
pub fn narrator(state: &mut State) -> Result<Narrator, Failure> {
    let project = state.project.get().ok_or_else(|| "no project is open".to_owned())?;
    let language = project.declared.json.language;
    let call = VoiceCall { language, cloud: cloud_of(state, project) };
    Narrator::new(state, &call)
}
