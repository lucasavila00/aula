//! The nodes of the graph of a video: the work that needs a core and memory. [`VideoNode`] is the whole list, and each fact
//! of a kind is a line of a `match` here. `cached-dag` runs them, and its README says how to build a graph.
//!
//! To add a node, add it to the list `nodes!` with its inputs and the type of its output, and then a line to each `match` that the
//! compiler shows. `run!` runs a node.

use std::any::Any;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::path::PathBuf;
use std::sync::Arc;

use aula_check::export::{ClipFile, ExportChapter, VideoFormat};
use aula_check::sheets::Sheet;
use aula_check::steps::{ProjectStep, SlideTextsStep};
use aula_contract::{CACHED_MIX_FOLDER, CHECK_FOLDER, DRAW_FOLDER, SpokenSentence, VideoTimes};
use aula_diagnostic::Diagnostic;
use aula_narration::chapters::{ChapterDrawing, ChapterRead, ChapterStep, DrawKeeps, StepWork};
use aula_narration::cue::CueTime;
use aula_narration::script::{Cue, Lexicon, Part, VideoText};
use aula_narration::speech::{SentenceSpeech, SentenceTime, SpokenSpeech};
use aula_narration::stored;
use cached_dag::{Error, TooLarge, kept_file};
use futures_util::future::FutureExt;
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::Files;
use crate::chapters::{Failed, is_error, of_json};
use crate::checking::{
    ChapterToMix, ChapterToSave, FinalSound, SAVE_MEMORY, SavedChapter, StoredVoice, mix_memory,
};
use crate::draw::{PICTURES_MEMORY, Pictures, Scene, clip_memory, pictures};
use crate::export_cloud::Folder;
use crate::isolates::{Answer, ISOLATE_MEMORY, IsolateStart};
use crate::kept_answer::{self, AnswerKey, build};
use crate::load::Hash;
use crate::mp4::{Ffmpeg, PROBE_MEMORY, Progress, probe, render};
use crate::project::Project;
use crate::voice::{SENTENCE_MEMORY, Voice};

/// The memory of a process with no work: the program, the models of the voice, the first isolate of a run, and `tsc`.
pub const NO_WORK: u64 = 360 << 20;

/// What a person can do when work is too large.
pub const MORE: &str =
    "set a larger limits.maxMemoryGigabytes, or give the computer or the container more memory";

/// What a `VideoNode` makes. The first one here starts first: the checks, because a person waits for them, and then the
/// last thing that a file needs, so that few pictures and sounds wait in memory.
#[derive(Clone, Copy)]
pub enum Layer {
    /// A finding.
    Check,
    /// The video of a chapter of an MP4 file.
    Render,
    /// The saved files of a chapter.
    Save,
    /// The sound of a chapter.
    Mix,
    /// The picture of a chapter.
    Draw,
    /// The speech of a sentence, or its times.
    Speech,
}

/// The queue of a process.
pub type Queue = cached_dag::Queue<VideoNode>;
/// Runs each `VideoNode` of a run.
pub type Runner = cached_dag::Runner<VideoNode>;

/// The place of a `VideoNode` in its run, in the order of the project. The comparison of two values is the whole rule.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Place {
    pub video: usize,
    pub voice: usize,
    pub chapter: usize,
    pub sentence: usize,
}

/// Writes [`VideoNode`] and [`Output`] from one list: each node with its inputs, and the type of its output after the `->`.
macro_rules! nodes {
    ($($(#[$doc:meta])* $node:ident { $($input:ident: $type:ty),* $(,)? } -> $output:ty,)*) => {
        /// A node of the graph of a video, with its inputs.
        pub enum VideoNode {
            $($(#[$doc])* $node { $($input: $type),* },)*
        }

        /// The output of a [`VideoNode`], in the variant with the same name.
        pub enum Output {
            $($node($output),)*
        }
    };
}

/// Runs a node: `run!(runner, place, Speak { … })?` is the output of `Speak`. The output of another node is a defect of aula.
macro_rules! run {
    ($runner:expr, $place:expr, $node:ident $inputs:tt) => {
        $runner.run($place, $crate::nodes::VideoNode::$node $inputs).await.map(|output| match output {
            $crate::nodes::Output::$node(output) => output,
            _ => unreachable!("the node {} gave the output of another node", stringify!($node)),
        })
    };
}
pub(crate) use run;

nodes! {
    /// Runs the code of `chapter` to read its text. An isolate does it, as the three next ones.
    ReadChapter { video: String, chapter: u32 } -> Answer,
    /// Runs the moves of `chapter` in order, with no clock. `text` is that of the read.
    OrderChapter { video: String, chapter: u32, text: Option<Value> } -> Answer,
    /// Draws `chapter` on its narration. The asset cache keeps the drawing of a scene.
    DrawChapter { video: String, chapter: u32, drawing: ChapterDrawing } -> Answer,
    /// Draws the texts of the slides of a video.
    SlideTexts { step: SlideTextsStep } -> Answer,
    /// Reads a part of the script: the title or a chapter. The asset cache keeps it.
    ReadScript { text: Arc<VideoText>, part: usize, lexicon: Arc<Lexicon> } -> Part,
    /// Predicts the time of a sentence. The asset cache keeps it.
    Time { sentence: SpokenSentence } -> SentenceTime,
    /// Makes the speech of a sentence. The asset cache keeps it.
    Speak { sentence: SpokenSentence } -> SentenceSpeech,
    /// Makes the speech of a sentence, to measure it.
    Measure { sentence: SpokenSentence } -> SpokenSpeech,
    /// Reads the times of the cues of `chapter` from their stored speech, and the hash of that speech.
    StoredTimes { voice: StoredVoice, cues: Arc<Vec<Vec<Cue>>>, chapter: usize } -> (Vec<CueTime>, Hash),
    /// Draws a contact sheet and its pictures into the folder `out`.
    Sheet { scene: Arc<Scene>, out: String, page: Sheet, guides: bool } -> (),
    /// Reads the final sound of `chapter` from the files that a build saved.
    SavedSound { folder: Folder, times: Arc<VideoTimes>, chapter: usize } -> Vec<f32>,
    /// Makes the final sound of a chapter. The asset cache keeps it.
    Mix { chapter: Box<ChapterToMix> } -> FinalSound,
    /// Writes the saved files of a chapter.
    Save { chapter: Box<ChapterToSave> } -> Box<SavedChapter>,
    /// Looks if a clip has sound.
    Probe { file: String, picture: Option<String> } -> ClipFile,
    /// Makes the video of a chapter.
    Render { scene: Arc<Scene>, chapter: ExportChapter, format: VideoFormat } -> (),
}

/// What each [`VideoNode`] of a run uses, and what is the same for all of them.
pub struct Context {
    pub files: Arc<dyn Files>,
    pub ffmpeg: Ffmpeg,
    pub progress: Progress,
    /// `aula export-cloud` has no project and no voice.
    pub of_project: Option<OfProject>,
}

/// What each [`VideoNode`] of a run with an open project uses.
pub struct OfProject {
    pub project: Arc<Project>,
    pub voice: Arc<Voice>,
    pub isolate: Arc<IsolateStart>,
}

impl OfProject {
    /// The file in `folder` of the answer of the work with `input` on `chapter` of `video`, or on all of `video`. `None`: the
    /// work gives an error.
    fn answer_file(
        &self,
        folder: &str,
        video: &str,
        chapter: Option<u32>,
        input: impl Serialize,
    ) -> Option<PathBuf> {
        let video = self.project.video(video).ok()?;
        let key =
            AnswerKey::new(build(&self.isolate.build_id), &self.project, video, chapter, input)?;
        Some(kept_file(&self.voice.cache.join(folder), &key))
    }

    /// The same for a step of the check of a chapter. `None`: the command keeps no check.
    fn check_file(&self, video: &str, chapter: u32, input: impl Serialize) -> Option<PathBuf> {
        let keeps = self.project.keeps_checks;
        keeps.then(|| self.answer_file(CHECK_FOLDER, video, Some(chapter), input)).flatten()
    }
}

impl Context {
    fn of_project(&self) -> Result<&OfProject, Failed> {
        self.of_project
            .as_ref()
            .ok_or_else(|| Failed::Isolate(defect(&"a VideoNode has no project")))
    }

    fn voice(&self) -> Result<&Voice, Failed> {
        Ok(&self.of_project()?.voice)
    }
}

/// The step of a node that an isolate does.
#[derive(Serialize)]
#[serde(untagged)]
pub enum Step {
    Chapter(ChapterStep),
    Video(ProjectStep<'static>),
}

/// Makes the output of a node from the answer of its step.
pub type OutputOf = fn(Answer) -> Output;

impl VideoNode {
    /// The step of a node that an isolate does, and what makes the output of its answer.
    pub fn step(&self) -> (Step, OutputOf) {
        let step = |video: &String, chapter: &u32, work| {
            Step::Chapter(ChapterStep { video: video.clone(), chapter: *chapter, work })
        };
        match self {
            Self::ReadChapter { video, chapter } => {
                (step(video, chapter, StepWork::Read), Output::ReadChapter)
            }
            Self::OrderChapter { video, chapter, text } => {
                (step(video, chapter, StepWork::Order { text: text.clone() }), Output::OrderChapter)
            }
            Self::DrawChapter { video, chapter, drawing } => {
                (step(video, chapter, StepWork::Draw(drawing.clone())), Output::DrawChapter)
            }
            Self::SlideTexts { step } => {
                (Step::Video(ProjectStep::SlideTexts(step.clone())), Output::SlideTexts)
            }
            _ => unreachable!("an isolate got native work"),
        }
    }
}

impl cached_dag::Node for VideoNode {
    type Context = Context;
    type Place = Place;
    type Output = Output;
    type Failed = Failed;

    fn name(&self) -> &'static str {
        match self {
            Self::ReadChapter { .. } | Self::OrderChapter { .. } | Self::DrawChapter { .. } => {
                "the code of a chapter"
            }
            Self::SlideTexts { .. } => "the texts of the slides of a video",
            Self::ReadScript { .. } | Self::Time { .. } => "a check",
            Self::Probe { .. } | Self::Render { .. } => "the video of a chapter",
            Self::Mix { .. } | Self::SavedSound { .. } => "the sound of a chapter",
            Self::Save { .. } => "the files of a chapter",
            Self::Sheet { .. } => "a sheet of pictures",
            Self::Speak { .. } | Self::Measure { .. } | Self::StoredTimes { .. } => "a sentence",
        }
    }

    fn layer(&self) -> u8 {
        let layer = match self {
            Self::ReadChapter { .. } | Self::OrderChapter { .. } => Layer::Check,
            Self::DrawChapter { drawing, .. } => match drawing.keeps {
                DrawKeeps::Scene => Layer::Draw,
                DrawKeeps::Timeline | DrawKeeps::Files | DrawKeeps::Pictures => Layer::Check,
            },
            Self::ReadScript { .. } | Self::Time { .. } => Layer::Check,
            Self::Probe { .. } | Self::Render { .. } => Layer::Render,
            Self::Save { .. } => Layer::Save,
            Self::Mix { .. } | Self::SavedSound { .. } => Layer::Mix,
            Self::Sheet { .. } | Self::SlideTexts { .. } => Layer::Draw,
            Self::Speak { .. } | Self::Measure { .. } | Self::StoredTimes { .. } => Layer::Speech,
        };
        layer as u8
    }

    fn in_worker(&self) -> bool {
        matches!(
            self,
            Self::ReadChapter { .. }
                | Self::OrderChapter { .. }
                | Self::DrawChapter { .. }
                | Self::SlideTexts { .. }
        )
    }

    /// `src/peaks.rs` measures them.
    fn memory(&self) -> u64 {
        match self {
            Self::ReadChapter { .. }
            | Self::OrderChapter { .. }
            | Self::DrawChapter { .. }
            | Self::SlideTexts { .. } => ISOLATE_MEMORY,
            Self::ReadScript { .. }
            | Self::Time { .. }
            | Self::Speak { .. }
            | Self::Measure { .. }
            | Self::StoredTimes { .. } => SENTENCE_MEMORY,
            Self::Sheet { .. } => PICTURES_MEMORY,
            Self::SavedSound { times, chapter, .. } => mix_memory(times.chapters[*chapter].samples),
            Self::Mix { chapter } => mix_memory(chapter.samples()),
            Self::Save { .. } => SAVE_MEMORY,
            Self::Probe { .. } => PROBE_MEMORY,
            Self::Render { format, .. } => clip_memory(*format),
        }
    }

    fn file(&self, context: &Context) -> Option<PathBuf> {
        match self {
            // With no voice, `run` gives the error.
            Self::Speak { sentence } => Some(context.voice().ok()?.speech_file(sentence)),
            Self::Mix { chapter } => {
                let OfProject { voice, isolate, .. } = context.of_project().ok()?;
                let key = chapter.key(build(&isolate.build_id));
                Some(kept_file(&voice.cache.join(CACHED_MIX_FOLDER), &key))
            }
            Self::ReadChapter { video, chapter } => {
                context.of_project().ok()?.check_file(video, *chapter, "read")
            }
            Self::OrderChapter { video, chapter, text } => {
                context.of_project().ok()?.check_file(video, *chapter, ("order", text))
            }
            Self::DrawChapter { video, chapter, drawing } => {
                let of_project = context.of_project().ok()?;
                match drawing.keeps {
                    DrawKeeps::Scene => {
                        of_project.answer_file(DRAW_FOLDER, video, Some(*chapter), drawing)
                    }
                    DrawKeeps::Timeline | DrawKeeps::Files => {
                        of_project.check_file(video, *chapter, ("draw", drawing))
                    }
                    DrawKeeps::Pictures => None,
                }
            }
            Self::SlideTexts { step } => {
                let input = (&step.chapters, step.seconds);
                context.of_project().ok()?.answer_file(DRAW_FOLDER, &step.video, None, input)
            }
            Self::ReadScript { text, part, .. } => {
                let OfProject { voice, isolate, .. } = context.of_project().ok()?;
                Some(voice.check_file(build(&isolate.build_id), text.part_key(*part)))
            }
            Self::Time { sentence } => {
                let OfProject { voice, isolate, .. } = context.of_project().ok()?;
                Some(voice.check_file(build(&isolate.build_id), sentence))
            }
            Self::Measure { .. }
            | Self::StoredTimes { .. }
            | Self::Sheet { .. }
            | Self::SavedSound { .. }
            | Self::Save { .. }
            | Self::Probe { .. }
            | Self::Render { .. } => None,
        }
    }

    fn bytes(output: &Output) -> Result<Option<Vec<u8>>, Failed> {
        match output {
            Output::Speak(speech) => Ok(Some(stored::bytes(speech))),
            Output::Mix(sound) => Ok(Some(sound.to_bytes())),
            Output::ReadChapter(answer)
            | Output::OrderChapter(answer)
            | Output::DrawChapter(answer)
            | Output::SlideTexts(answer) => {
                // An error is not kept.
                (!has_error(output)?).then(|| kept_answer::bytes(answer)).transpose()
            }
            Output::ReadScript(part) => {
                (!part.problems().any(is_error)).then(|| kept_answer::json(part)).transpose()
            }
            Output::Time(time) => kept_answer::json(time).map(Some),
            Output::Measure(_)
            | Output::StoredTimes(_)
            | Output::Sheet(())
            | Output::SavedSound(_)
            | Output::Save(_)
            | Output::Probe(_)
            | Output::Render(()) => not_kept(),
        }
    }

    fn read(&self, bytes: &[u8]) -> Result<Output, Failed> {
        match self {
            Self::Speak { .. } => Ok(Output::Speak(stored::read(bytes)?)),
            Self::Mix { .. } => Ok(Output::Mix(FinalSound::from_bytes(bytes)?)),
            Self::ReadChapter { .. } => Ok(Output::ReadChapter(kept_answer::read(bytes)?)),
            Self::OrderChapter { .. } => Ok(Output::OrderChapter(kept_answer::read(bytes)?)),
            Self::DrawChapter { .. } => Ok(Output::DrawChapter(kept_answer::read(bytes)?)),
            Self::SlideTexts { .. } => Ok(Output::SlideTexts(kept_answer::read(bytes)?)),
            Self::ReadScript { .. } => Ok(Output::ReadScript(kept_answer::of_json(bytes)?)),
            Self::Time { .. } => Ok(Output::Time(kept_answer::of_json(bytes)?)),
            Self::Measure { .. }
            | Self::StoredTimes { .. }
            | Self::Sheet { .. }
            | Self::SavedSound { .. }
            | Self::Save { .. }
            | Self::Probe { .. }
            | Self::Render { .. } => not_kept(),
        }
    }

    fn run(&mut self, context: &Context) -> Result<Output, Failed> {
        Ok(match self {
            Self::ReadChapter { .. }
            | Self::OrderChapter { .. }
            | Self::DrawChapter { .. }
            | Self::SlideTexts { .. } => unreachable!("an isolate does this node"),
            Self::ReadScript { text, part, lexicon } => {
                let read = context.voice()?.reads(|reader| Ok(text.read(*part, lexicon, reader)));
                Output::ReadScript(read?)
            }
            Self::Time { sentence } => Output::Time(context.voice()?.time(sentence)?),
            Self::Speak { sentence } => Output::Speak(context.voice()?.speech(sentence)?.speech),
            Self::Measure { sentence } => Output::Measure(context.voice()?.speech(sentence)?),
            Self::StoredTimes { voice, cues, chapter } => {
                Output::StoredTimes(voice.times(*chapter, &cues[*chapter])?)
            }
            Self::Sheet { scene, out, page, guides } => {
                let project = &context.of_project()?.project;
                let sheet = Pictures { scene, out, page, guides: *guides };
                let stop = || context.ffmpeg.stop.check();
                pictures(
                    &*context.files,
                    sheet,
                    |id| project.graph.bytes(&project.media(id)?),
                    stop,
                )?;
                Output::Sheet(())
            }
            Self::SavedSound { folder, times, chapter } => {
                Output::SavedSound(folder.sound(&times.chapters[*chapter])?)
            }
            Self::Mix { chapter } => Output::Mix(chapter.mix()?),
            Self::Save { chapter } => Output::Save(Box::new(chapter.save()?)),
            Self::Probe { file, picture } => {
                Output::Probe(probe(&context.ffmpeg, file, picture.as_deref())?)
            }
            Self::Render { scene, chapter, format } => {
                render(&context.ffmpeg, &context.progress, scene, chapter, *format)?;
                Output::Render(())
            }
        })
    }

    /// A worker is an isolate.
    fn work(worker: &cached_dag::Worker<Self>, context: &Context) -> Result<(), Failed> {
        context.of_project()?.isolate.work(worker)
    }
}

/// Whether the answer in `output` has an error of the project.
fn has_error(output: &Output) -> Result<bool, Failed> {
    /// What each drawing gives. An error leaves it with no timeline.
    #[derive(Deserialize)]
    struct Drawn {
        diagnostics: Vec<Diagnostic>,
        timeline: Option<IgnoredAny>,
    }
    let found = match output {
        Output::ReadChapter(answer) => of_json::<ChapterRead>(&answer.value)
            .map(|ChapterRead { text, diagnostics }| (text.is_none(), diagnostics)),
        Output::OrderChapter(answer) => of_json(&answer.value).map(|found| (false, found)),
        Output::DrawChapter(answer) => of_json::<Drawn>(&answer.value)
            .map(|Drawn { diagnostics, timeline }| (timeline.is_none(), diagnostics)),
        Output::SlideTexts(answer) => of_json::<()>(&answer.value).map(|()| (false, vec![])),
        _ => not_kept(),
    };
    match found {
        Ok((nothing, diagnostics)) => Ok(nothing || diagnostics.iter().any(is_error)),
        Err(Failed::Problems(_)) => Ok(true),
        Err(failed) => Err(failed),
    }
}

/// The runner asks only for the bytes of a node with a file.
fn not_kept() -> ! {
    unreachable!("no file keeps the output of this VideoNode")
}

/// The bytes in GB, for a person.
fn gigabytes(bytes: u64) -> f64 {
    bytes as f64 / f64::from(1 << 30)
}

/// The error of work that never fits, with `fix`.
pub fn too_large(TooLarge { what, needs, most_memory }: &TooLarge, fix: &str) -> Diagnostic {
    let (needs, all) = (gigabytes(*needs), gigabytes(*most_memory));
    let error =
        format!("{what} needs about {needs:.1} GB of memory, and aula can use {all:.1} GB here");
    Diagnostic::error(error).code("not-enough-memory").hint(fix)
}

impl From<Error> for Failed {
    fn from(error: Error) -> Self {
        match error {
            Error::TooLarge(error) => too_large(&error, MORE).into(),
            Error::Panic(panic) => Self::Isolate(defect(&*panic)),
            Error::File(error) => Diagnostic::error(error).into(),
        }
    }
}

/// What `work` gives. A panic is a defect of aula.
pub async fn guarded<T>(work: impl Future<Output = Result<T, Failed>>) -> Result<T, Failed> {
    let made = AssertUnwindSafe(work).catch_unwind().await;
    made.unwrap_or_else(|panic| Err(Failed::Isolate(defect(&*panic))))
}

/// The error of a panic.
pub fn defect(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    format!("a defect of aula: {}", text.unwrap_or("a thread panicked"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outside::new_runtime;

    #[test]
    fn a_node_that_never_fits_and_a_panic_are_errors_of_aula() {
        let queue = Queue::new(8, 1 << 30, NO_WORK);
        let error = queue.holds("a chapter at --resolution 2160", 1000 << 20);
        let error = too_large(&error.expect_err("it never fits"), "use less");
        assert_eq!(
            error.message,
            "a chapter at --resolution 2160 needs about 1.3 GB of memory, and aula can use 1.0 GB here"
        );
        let runtime = new_runtime().map_err(|failure| failure.message).expect("a runtime");
        let made = runtime.block_on(guarded::<()>(async { panic!("no video") }));
        let Err(Failed::Isolate(text)) = made else { panic!("no error of an isolate") };
        assert_eq!(text, "a defect of aula: no video");
    }
}
