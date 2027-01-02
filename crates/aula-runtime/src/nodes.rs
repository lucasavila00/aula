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

use aula_check::steps::{
    ChapterDrawing, ChapterRead, ChapterStep, DrawKeeps, ProjectStep, SlideTextsStep, StepWork,
};
use aula_contract::asset_cache::{
    CACHED_MIX_FOLDER, CHECK_FOLDER, DRAW_FOLDER, RENDER_FOLDER, SOUND_FOLDER,
};
use aula_diagnostic::Diagnostic;
use aula_narration::cue::CueTime;
use aula_narration::script::{ChapterScript, ScriptCue, SpokenSentence, VideoText};
use aula_narration::speech::{MeasuredSentence, SentenceSpeech, SentenceTime};
use aula_narration::stored;
use aula_narration::voice::{LiveVoice, SENTENCE_MEMORY};
use aula_timing::ChapterText;
use cached_dag::{NodeError, TooLarge, kept_file};
use futures_util::future::FutureExt;
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use crate::Files;
use crate::chapters::{Failed, of_json};
use crate::checking::{
    ChapterToMix, ChapterToSave, FinalSound, SAVE_MEMORY, SavedChapter, StoredVoice, mix_memory,
};
use crate::draw::{PICTURES_MEMORY, Pictures, Scene, pictures};
use crate::isolates::{Answer, ISOLATE_MEMORY, IsolateStart};
use crate::kept_answer::{self, AnswerKey, Build, build};
use crate::load::Hash;
use crate::mp4::{ChapterToRender, Ffmpeg, Progress, SoundToEncode};
use crate::project::Project;
use crate::sheets::Sheet;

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
    /// The video of a chapter of an MP4 file, or its sound.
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
    ReadChapter { local_id: String, chapter: u32 } -> Answer,
    /// Runs the moves of `chapter` in order, with no clock. `text` is that of the read.
    OrderChapter { local_id: String, chapter: u32, text: Option<ChapterText> } -> Answer,
    /// Draws `chapter` on its narration. The asset cache keeps the drawing of a scene.
    DrawChapter { local_id: String, chapter: u32, drawing: ChapterDrawing } -> Answer,
    /// Draws the texts of the slides of a video.
    SlideTexts { step: SlideTextsStep } -> Answer,
    /// Reads a part of the script: the title or a chapter. The asset cache keeps it.
    ReadScript { text: Arc<VideoText>, part: usize } -> ChapterScript,
    /// Predicts the time of a sentence. The asset cache keeps it.
    Time { sentence: SpokenSentence } -> SentenceTime,
    /// Makes the speech of a sentence. The asset cache keeps it.
    Speak { sentence: SpokenSentence } -> SentenceSpeech,
    /// Measures the stored speech of a sentence, or makes the speech when it is not there. The asset cache keeps the measures,
    /// and not the sound.
    Measure { sentence: SpokenSentence } -> MeasuredSentence,
    /// Reads the times of the cues of `chapter` from their stored speech, and the hash of that speech.
    StoredTimes { voice: StoredVoice, cues: Arc<Vec<Vec<ScriptCue>>>, chapter: usize } -> (Vec<CueTime>, Hash),
    /// Draws a contact sheet and its pictures into the folder `out`.
    Sheet { scene: Arc<Scene>, out: String, page: Sheet, guides: bool } -> (),
    /// Makes the final sound of a chapter. The asset cache keeps it.
    Mix { chapter: Box<ChapterToMix> } -> FinalSound,
    /// Writes the saved files of a chapter.
    Save { chapter: Box<ChapterToSave> } -> Box<SavedChapter>,
    /// Makes the video of a chapter of an MP4 file, with its clips. The asset cache keeps it.
    Render { video: Box<ChapterToRender> } -> Vec<u8>,
    /// Makes the sound of an MP4 file. The asset cache keeps it.
    EncodeSound { sound: Box<SoundToEncode> } -> Vec<u8>,
}

/// What each [`VideoNode`] of a run uses, and what is the same for all of them.
pub struct Context {
    pub files: Arc<dyn Files>,
    /// The asset cache.
    pub cache: PathBuf,
    /// The build id of the program.
    pub build_id: String,
    pub ffmpeg: Ffmpeg,
    pub progress: Progress,
    /// `aula export-cloud` has none.
    pub voice: Option<Arc<LiveVoice>>,
    /// `aula export-cloud` and `aula speak --text` have none.
    pub of_project: Option<OfProject>,
}

/// What each [`VideoNode`] of a run with an open project uses.
pub struct OfProject {
    pub project: Arc<Project>,
    pub isolate: Arc<IsolateStart>,
}

impl Context {
    fn build(&self) -> Build<'_> {
        build(&self.build_id)
    }

    /// The file in `folder` of the output whose key is `key`.
    fn kept(&self, folder: &str, key: &impl Serialize) -> Option<PathBuf> {
        Some(kept_file(&self.cache.join(folder), key))
    }

    /// The file in `folder` of the answer of the work with `input` on `chapter` of the video `local_id`, or on all of it. `None`: the
    /// work gives an error.
    fn answer_file(
        &self,
        folder: &str,
        local_id: &str,
        chapter: Option<u32>,
        input: impl Serialize,
    ) -> Option<PathBuf> {
        let project = &self.of_project().ok()?.project;
        let video = project.video(local_id).ok()?;
        self.kept(folder, &AnswerKey::new(self.build(), project, video, chapter, input)?)
    }

    /// The same for a step of the check of a chapter. `None`: the command keeps no check.
    fn check_file(&self, local_id: &str, chapter: u32, input: impl Serialize) -> Option<PathBuf> {
        let keeps = self.of_project().ok()?.project.keeps_checks;
        keeps.then(|| self.answer_file(CHECK_FOLDER, local_id, Some(chapter), input)).flatten()
    }

    fn of_project(&self) -> Result<&OfProject, Failed> {
        self.of_project
            .as_ref()
            .ok_or_else(|| Failed::Isolate(defect(&"a VideoNode has no project")))
    }

    fn voice(&self) -> Result<&LiveVoice, Failed> {
        let voice = self.voice.as_deref();
        voice.ok_or_else(|| Failed::Isolate(defect(&"a VideoNode has no voice")))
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
        let step = |local_id: &String, chapter: &u32, work| {
            Step::Chapter(ChapterStep { local_id: local_id.clone(), chapter: *chapter, work })
        };
        match self {
            Self::ReadChapter { local_id, chapter } => {
                (step(local_id, chapter, StepWork::Read), Output::ReadChapter)
            }
            Self::OrderChapter { local_id, chapter, text } => (
                step(local_id, chapter, StepWork::Order { text: text.clone() }),
                Output::OrderChapter,
            ),
            Self::DrawChapter { local_id, chapter, drawing } => {
                (step(local_id, chapter, StepWork::Draw(drawing.clone())), Output::DrawChapter)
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
            Self::Render { .. } => "the video of a chapter",
            Self::EncodeSound { .. } => "the sound of a video",
            Self::Mix { .. } => "the sound of a chapter",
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
            Self::Render { .. } | Self::EncodeSound { .. } => Layer::Render,
            Self::Save { .. } => Layer::Save,
            Self::Mix { .. } => Layer::Mix,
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
            Self::Mix { chapter } => mix_memory(chapter.samples()),
            Self::Save { .. } => SAVE_MEMORY,
            Self::Render { video } => video.memory(),
            Self::EncodeSound { sound } => sound.memory(),
        }
    }

    fn file(&self, context: &Context) -> Option<PathBuf> {
        match self {
            // With no voice, `run` gives the error.
            Self::Speak { sentence } => Some(context.voice().ok()?.speech_file(sentence)),
            Self::Measure { sentence } => Some(context.voice().ok()?.measured_file(sentence)),
            Self::Mix { chapter } => context.kept(CACHED_MIX_FOLDER, &chapter.key(context.build())),
            Self::ReadChapter { local_id, chapter } => {
                context.check_file(local_id, *chapter, "read")
            }
            Self::OrderChapter { local_id, chapter, text } => {
                context.check_file(local_id, *chapter, ("order", text))
            }
            Self::DrawChapter { local_id, chapter, drawing } => match drawing.keeps {
                DrawKeeps::Scene => {
                    context.answer_file(DRAW_FOLDER, local_id, Some(*chapter), drawing)
                }
                DrawKeeps::Timeline | DrawKeeps::Files => {
                    context.check_file(local_id, *chapter, ("draw", drawing))
                }
                DrawKeeps::Pictures => None,
            },
            Self::SlideTexts { step } => {
                let input = (&step.chapters, step.seconds);
                context.answer_file(DRAW_FOLDER, &step.local_id, None, input)
            }
            Self::ReadScript { text, part } => {
                let language = context.voice().ok()?.language;
                context.kept(CHECK_FOLDER, &(context.build(), language, text.part_key(*part)))
            }
            Self::Time { sentence } => {
                let language = context.voice().ok()?.language;
                context.kept(CHECK_FOLDER, &(context.build(), language, sentence))
            }
            Self::Render { video } => {
                context.kept(RENDER_FOLDER, &video.key(context.build(), &context.ffmpeg))
            }
            Self::EncodeSound { sound } => {
                context.kept(SOUND_FOLDER, &sound.key(context.build(), &context.ffmpeg))
            }
            Self::StoredTimes { .. } | Self::Sheet { .. } | Self::Save { .. } => None,
        }
    }

    fn bytes(output: &Output) -> Result<Option<Vec<u8>>, Failed> {
        match output {
            Output::Speak(speech) => Ok(Some(stored::bytes(speech))),
            Output::Mix(sound) => Ok(Some(sound.to_bytes())),
            Output::Render(bytes) | Output::EncodeSound(bytes) => Ok(Some(bytes.clone())),
            Output::ReadChapter(answer)
            | Output::OrderChapter(answer)
            | Output::DrawChapter(answer)
            | Output::SlideTexts(answer) => {
                // An error is not kept.
                (!has_error(output)?).then(|| kept_answer::bytes(answer)).transpose()
            }
            Output::ReadScript(part) => (!part.problems().any(Diagnostic::is_error))
                .then(|| kept_answer::json(part))
                .transpose(),
            Output::Time(time) => kept_answer::json(time).map(Some),
            Output::Measure(measures) => kept_answer::json(measures).map(Some),
            Output::StoredTimes(_) | Output::Sheet(()) | Output::Save(_) => not_kept(),
        }
    }

    fn read(&self, bytes: &[u8]) -> Result<Output, Failed> {
        match self {
            Self::Speak { .. } => Ok(Output::Speak(stored::read(bytes)?)),
            Self::Mix { .. } => Ok(Output::Mix(FinalSound::from_bytes(bytes)?)),
            Self::Render { .. } => Ok(Output::Render(bytes.to_vec())),
            Self::EncodeSound { .. } => Ok(Output::EncodeSound(bytes.to_vec())),
            Self::ReadChapter { .. } => Ok(Output::ReadChapter(kept_answer::read(bytes)?)),
            Self::OrderChapter { .. } => Ok(Output::OrderChapter(kept_answer::read(bytes)?)),
            Self::DrawChapter { .. } => Ok(Output::DrawChapter(kept_answer::read(bytes)?)),
            Self::SlideTexts { .. } => Ok(Output::SlideTexts(kept_answer::read(bytes)?)),
            Self::ReadScript { .. } => Ok(Output::ReadScript(kept_answer::of_json(bytes)?)),
            Self::Time { .. } => Ok(Output::Time(kept_answer::of_json(bytes)?)),
            Self::Measure { .. } => Ok(Output::Measure(kept_answer::of_json(bytes)?)),
            Self::StoredTimes { .. } | Self::Sheet { .. } | Self::Save { .. } => not_kept(),
        }
    }

    fn run(&mut self, context: &Context) -> Result<Output, Failed> {
        Ok(match self {
            Self::ReadChapter { .. }
            | Self::OrderChapter { .. }
            | Self::DrawChapter { .. }
            | Self::SlideTexts { .. } => unreachable!("an isolate does this node"),
            Self::ReadScript { text, part } => {
                Output::ReadScript(context.voice()?.read(text, *part)?)
            }
            Self::Time { sentence } => Output::Time(context.voice()?.time(sentence)?),
            Self::Speak { sentence } => Output::Speak(context.voice()?.speech(sentence)?),
            Self::Measure { sentence } => Output::Measure(context.voice()?.measures(sentence)?),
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
            Self::Mix { chapter } => Output::Mix(chapter.mix()?),
            Self::Save { chapter } => Output::Save(Box::new(chapter.save()?)),
            Self::Render { video } => {
                Output::Render(video.render(&context.ffmpeg, &context.progress)?)
            }
            Self::EncodeSound { sound } => Output::EncodeSound(sound.encode(&context.ffmpeg)?),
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
        Ok((nothing, diagnostics)) => Ok(nothing || diagnostics.iter().any(Diagnostic::is_error)),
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

impl From<NodeError> for Failed {
    fn from(error: NodeError) -> Self {
        match error {
            NodeError::TooLarge(error) => too_large(&error, MORE).into(),
            NodeError::Panic(panic) => Self::Isolate(defect(&*panic)),
            NodeError::File(error) => Diagnostic::error(error).into(),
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
