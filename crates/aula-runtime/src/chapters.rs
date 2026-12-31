//! The work on the chapters of a video: the read, the run in order, the predicted times of the narration and the drawing.
//! Other isolates run the code of the chapters (`isolates`), and native code gives the times (`voice`). The work on
//! one video is one future.

use std::cell::RefCell;
use std::sync::Arc;

use aula_check::steps::{ChapterDrawing, ChapterRead};
use aula_check::types::ChapterFindings;
use aula_check::video::{ChaptersToCheck, CheckedChapters, CheckedPasses};
use aula_diagnostic::Diagnostic;
use aula_narration::cue::CueTime;
use aula_narration::script::{Script, SpokenChapter, VideoText};
use cached_dag::both;
use futures_util::stream::{FuturesOrdered, StreamExt};
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::host::{Either, Failure};
use crate::isolates::Answer;
use crate::nodes::{Place, Runner, run};
use crate::run::{Printed, State};
use crate::voice::{Narrator, VoiceCall};

/// Why there is no value.
pub enum Failed {
    /// The errors of the video.
    Problems(Vec<Diagnostic>),
    /// The text of an error that is not one of the video: an isolate that does not start, or a defect.
    Isolate(String),
    /// Why a sentence cannot be spoken: the voice is not there, or its server gave an error.
    Unspoken(Vec<Diagnostic>),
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
    runner: Runner,
    local_id: String,
    /// That of the video.
    place: Place,
    /// What the code of the chapters wrote, in the order of the steps and of the chapters.
    printed: RefCell<Vec<Printed>>,
    /// What gets the lines of a long check.
    working: Option<Box<dyn Fn(String)>>,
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
        runner: &Runner,
        local_id: &str,
        place: Place,
        working: Option<Box<dyn Fn(String)>>,
    ) -> Self {
        let (runner, local_id) = (runner.clone(), local_id.to_owned());
        Self { runner, local_id, place, printed: RefCell::default(), working }
    }

    /// What the code of the chapters wrote.
    pub fn printed(self) -> Vec<Printed> {
        self.printed.into_inner()
    }

    fn say(&self, line: impl FnOnce() -> String) {
        if let Some(working) = &self.working {
            working(line());
        }
    }

    /// Awaits `answers`, one for each chapter, at the same time. All of them end, and the values are in the order of the chapters. An
    /// error is the first one in that order, and not the first in time. `done` gets the number of the ones that ended.
    async fn all<T>(
        &self,
        answers: impl IntoIterator<Item = impl Future<Output = Result<Answer, Failed>>>,
        read: impl Fn(&mut Answer) -> Result<T, Failed>,
        done: impl Fn(usize, usize) -> String,
    ) -> Result<Vec<T>, Failed> {
        let mut answers: FuturesOrdered<_> = answers.into_iter().collect();
        let count = answers.len();
        let mut ended = Vec::with_capacity(count);
        while let Some(answer) = answers.next().await {
            ended.push(answer.and_then(|mut answer| {
                let made = read(&mut answer);
                self.printed.borrow_mut().extend(answer.printed);
                self.say(|| done(ended.len() + 1, count));
                made
            }));
        }
        // Each step ends before the next work on its chapter.
        ended.into_iter().collect()
    }

    fn place(&self, chapter: u32) -> Place {
        Place { chapter: chapter as usize, ..self.place }
    }

    async fn read(&self, chapters: &[u32]) -> Result<Vec<ChapterRead>, Failed> {
        let answer = async |&chapter: &u32| {
            run!(
                self.runner,
                self.place(chapter),
                ReadChapter { local_id: self.local_id.clone(), chapter }
            )
        };
        let done = |done, count| format!("read {done}/{count} chapters");
        self.all(chapters.iter().map(answer), |answer| of_json(&answer.value), done).await
    }

    async fn order(&self, passes: &[CheckedPasses]) -> Result<Vec<Vec<Diagnostic>>, Failed> {
        let answer = async |one: &CheckedPasses| {
            let (local_id, chapter, text) = (self.local_id.clone(), one.chapter, one.text.clone());
            run!(self.runner, self.place(chapter), OrderChapter { local_id, chapter, text })
        };
        let done = |done, count| format!("ran {done}/{count} chapters");
        self.all(passes.iter().map(answer), |answer| of_json(&answer.value), done).await
    }

    /// Draws each chapter of `drawings` on its narration.
    pub async fn draw(&self, drawings: Vec<(u32, ChapterDrawing)>) -> Result<Vec<Drawn>, Failed> {
        let answer = async |(chapter, drawing)| {
            run!(
                self.runner,
                self.place(chapter),
                DrawChapter { local_id: self.local_id.clone(), chapter, drawing }
            )
        };
        let done = |done, count| format!("drew {done}/{count} chapters");
        let taken = |answer: &mut Answer| {
            Ok((std::mem::take(&mut answer.value), std::mem::take(&mut answer.bytes)))
        };
        self.all(drawings.into_iter().map(answer), taken, done).await
    }
}

/// What the check of a video gives.
pub struct Checked {
    pub chapters: CheckedChapters,
    /// The drawing of each chapter of `ChaptersToCheck::draws`: none when the chapters have no times.
    pub drawn: Vec<Drawn>,
}

fn timed_parts(done: usize, count: usize) -> String {
    format!("timed {done}/{count} parts of the narration")
}

fn text_of(read: &Value) -> Result<SpokenChapter, Failed> {
    serde_json::from_value(read.clone())
        .map_err(|error| Failed::Isolate(format!("the text of a chapter: {error}")))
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
    CheckedPasses {
        chapter,
        text,
        findings: ChapterFindings { read, rules, ..ChapterFindings::default() },
    }
}

/// The chapters of a video that are read, and the script of the video.
pub struct ScriptRead {
    pub text: Arc<VideoText>,
    pub script: Script,
    /// The passes of the chapters with a text, the title card first.
    pub passes: Vec<CheckedPasses>,
    /// Those of the chapters with no text.
    unread: Vec<CheckedPasses>,
}

/// Reads `chapters` of a video of `count` chapters at the same time. `narrator` makes the script of the video from their
/// texts and from `text`.
async fn script_read(
    steps: &Steps,
    narrator: &Narrator,
    mut text: VideoText,
    count: u32,
    chapters: &[u32],
) -> Result<ScriptRead, Failed> {
    let read: Vec<u32> = chapters.iter().copied().filter(|&chapter| chapter > 0).collect();
    let reads = steps.read(&read).await?;
    text.chapters = vec![SpokenChapter::default(); count as usize];
    for (&chapter, read) in read.iter().zip(&reads) {
        let place = text.chapters.get_mut(chapter as usize - 1);
        if let (Some(place), Some(read)) = (place, &read.text) {
            *place = text_of(read)?;
        }
    }
    let text = Arc::new(text);
    let script = narrator.script(steps.place, &text).await?;
    let mut unread = Vec::new();
    let mut passes = Vec::new();
    if chapters.contains(&0) {
        passes.push(passes_of(0, None, Vec::new(), &script));
    }
    for (chapter, ChapterRead { text, diagnostics }) in read.into_iter().zip(reads) {
        let to = if text.is_none() { &mut unread } else { &mut passes };
        to.push(passes_of(chapter, text, diagnostics, &script));
    }
    Ok(ScriptRead { text, script, passes, unread })
}

/// The problems of the text of a chapter.
fn of_text(one: &CheckedPasses) -> impl Iterator<Item = &Diagnostic> {
    one.findings.read.iter().chain(&one.findings.rules)
}

/// The script of `chapters` of a video of `count` chapters, with no other check. `passes` has only the chapters whose
/// sentences can be spoken, and the errors of the others are next to it: a chapter with no text, and one with an error of its
/// sentences. A finding of a chapter whose text is read, for example of an `embed`, is not one of them.
///
/// # Errors
///
/// The lexicon has an error: a word of each chapter can need it.
pub async fn script_of(
    steps: &Steps,
    narrator: &Narrator,
    text: VideoText,
    count: u32,
    chapters: &[u32],
) -> Result<(ScriptRead, Vec<Diagnostic>), Failed> {
    let errors = |problems: &[Diagnostic]| -> Vec<_> {
        problems.iter().filter(|one| one.is_error()).cloned().collect()
    };
    let mut read = script_read(steps, narrator, text, count, chapters).await?;
    let ScriptRead { script, passes, unread, .. } = &mut read;
    let lexicon = errors(&script.lexicon);
    if !lexicon.is_empty() {
        return Err(Failed::Problems(lexicon));
    }
    let mut wrong: Vec<_> =
        unread.iter().map(|one| (one.chapter, errors(&one.findings.read))).collect();
    passes.retain(|one| {
        let own = script.texts.get(one.chapter as usize).map_or_else(Vec::new, |own| errors(own));
        let speaks = own.is_empty();
        wrong.push((one.chapter, own));
        speaks
    });
    wrong.sort_by_key(|(chapter, _)| *chapter);
    Ok((read, wrong.into_iter().flat_map(|(_, errors)| errors).collect()))
}

/// The check of `call`.
///
/// 1. It reads the chapters at the same time. `narrator` makes the script of the video from their texts. With no error in
///    the texts, `known` gets the two.
/// 2. With no error in the texts, it runs each chapter in order with no clock. At the same time, `narrator` gives the times of
///    the cues of the chapters to draw.
/// 3. With no error in the video, it draws those chapters.
pub async fn checked(
    steps: &Steps,
    narrator: &Narrator,
    call: ChaptersToCheck,
    known: impl FnOnce(&Arc<VideoText>, &Script),
) -> Result<Checked, Failed> {
    let ChaptersToCheck { text, count, chapters, draws, keeps, failed } = call;
    let read = script_read(steps, narrator, text, count, &chapters).await?;
    let ScriptRead { text, script, mut passes, unread } = read;
    let mut drawn = Vec::new();
    let mut timed = false;
    if !passes.iter().flat_map(of_text).any(Diagnostic::is_error) {
        known(&text, &script);
        let cues = |&chapter: &u32| script.cues.get(chapter as usize).into_iter().flatten();
        let all: Vec<_> = draws.iter().flat_map(cues).collect();
        let done = |done| steps.say(|| timed_parts(done, all.len()));
        // The narrator never times a text with an error: a paragraph that is too long.
        let times =
            async { narrator.times(steps.place, &all, text.place(), done).await.map_err(Some) };
        // An error of `None`: the times have no use.
        let orders = async {
            let orders = steps.order(&passes).await.map_err(Some)?;
            for (one, order) in passes.iter_mut().zip(orders) {
                one.findings.order = Some(order);
            }
            let title = script.texts.first().into_iter().flatten();
            let of_video = script.lexicon.iter().chain(title).any(Diagnostic::is_error);
            let of_order =
                |one: &CheckedPasses| one.findings.order.iter().flatten().any(Diagnostic::is_error);
            if failed || of_video || !unread.is_empty() || passes.iter().any(of_order) {
                return Err(None);
            }
            Ok(())
        };
        let times = match both(orders, times).await {
            Ok(((), times)) => Some(times),
            Err(None) => None,
            Err(Some(failed)) => return Err(failed),
        };
        if let Some(times) = times {
            timed = true;
            let mut times = times.into_iter();
            let mut drawings = Vec::new();
            for chapter in draws {
                let cues: Vec<_> = cues(&chapter).cloned().collect();
                let own: Vec<Option<CueTime>> = times.by_ref().take(cues.len()).collect();
                let silent = cues.iter().zip(&own).filter(|(_, time)| time.is_none());
                let silent: Vec<_> = silent.map(|(cue, _)| cue.no_spoken(chapter)).collect();
                if silent.is_empty() {
                    let times = own.into_iter().flatten().collect();
                    drawings.push((chapter, ChapterDrawing::new(&cues, times, keeps)?));
                } else if let Some(one) = passes.iter_mut().find(|one| one.chapter == chapter) {
                    one.findings.unspoken = silent;
                }
            }
            // A cue with no spoken words stops the clock.
            if passes.iter().all(|one| one.findings.unspoken.is_empty()) {
                drawn = steps.draw(drawings).await?;
            }
        }
    }
    passes.extend(unread);
    passes.sort_by_key(|one| one.chapter);
    Ok(Checked { chapters: CheckedChapters { chapters: passes, script, timed }, drawn })
}

/// The voice of the open project.
pub fn narrator(state: &mut State) -> Result<Narrator, Failure> {
    let project = state.project.get().cloned().ok_or_else(|| "no project is open".to_owned())?;
    let language = project.declared.json.language;
    let call = VoiceCall { language, cloud: project.declared.json.cloud.clone() };
    Narrator::new(state, Some(project), &call)
}
