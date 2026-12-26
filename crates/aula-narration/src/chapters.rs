//! The work on the chapters of a video, one step at a time. A step takes data and gives data, so any isolate can do it.

use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::cue::CueTime;
use crate::script::{Cue, Script, VideoText};

/// A step of the work on a chapter. A video is its id, and a chapter its index: 0 is the title card.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ChapterStep {
    /// The id of the video.
    pub video: String,
    /// The index of the chapter.
    pub chapter: u32,
    /// What to do.
    #[serde(flatten)]
    pub work: StepWork,
}

/// What a step does.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(tag = "step", rename_all = "lowercase")]
pub enum StepWork {
    /// Reads the text of the chapter: the answer is a [`ChapterRead`].
    Read,
    /// Runs the moves in order with no clock: the answer is the findings.
    Order {
        /// The text of the read.
        #[ts(type = "WrittenChapter | null")]
        text: Option<Value>,
    },
    /// Draws the chapter on its narration.
    Draw(ChapterDrawing),
}

/// The narration of a chapter, and what its drawing gives.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ChapterDrawing {
    /// The cues of the chapter.
    pub cues: Vec<Cue>,
    /// The time of each of `cues`.
    pub times: Vec<CueTime>,
    /// What the drawing gives next to its timeline.
    pub keeps: DrawKeeps,
}

/// What a drawing gives next to its timeline.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum DrawKeeps {
    /// Nothing.
    Timeline,
    /// The scene.
    Scene,
    /// The scene, and the bytes of the pictures and the clips that it shows.
    Files,
}

/// What the read of a chapter gives.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ChapterRead {
    /// Its text, or none when it did not load.
    #[ts(type = "WrittenChapter | null")]
    pub text: Option<Value>,
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
}

/// The chapters of a video to draw on a narration that the caller has.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ChapterDraws {
    /// The id of the video.
    pub video: String,
    /// The drawing of each chapter, the title card first.
    pub chapters: Vec<ChapterDrawing>,
}

/// The chapters of a video to check: they are read and run in order with no clock, and then drawn on the predicted times of
/// their narration.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ChapterCheck {
    /// The id of the video.
    pub video: String,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// The origin of the aula-cloud install that has the model files of the voice.
    pub cloud: Option<String>,
    /// Its text with no chapter.
    pub text: VideoText,
    /// The number of its chapters, with no title card.
    pub count: u32,
    /// The chapters to check.
    pub chapters: Vec<u32>,
    /// The chapters to draw.
    pub draws: Vec<u32>,
    /// What each drawing gives.
    pub keeps: DrawKeeps,
    /// Whether the video has an error of its own: then nothing is drawn.
    pub failed: bool,
}

/// What the check of the chapters of a video gives, next to the drawings.
#[derive(Clone, Debug, Serialize, TS)]
pub struct CheckedChapters {
    /// Each checked chapter, in the order of the chapters.
    pub chapters: Vec<CheckedPasses>,
    /// The narration script of the video. A chapter that did not load or is not checked has only an empty heading.
    pub script: Script,
    /// Whether the chapters have their times: with an error, they have none.
    pub timed: bool,
}

/// What each pass of the check of a chapter gave.
#[derive(Clone, Debug, Serialize, TS)]
pub struct CheckedPasses {
    /// The index of the chapter.
    pub chapter: u32,
    /// Its text, or none for the title card and for a chapter that did not load.
    #[ts(type = "WrittenChapter | null")]
    pub text: Option<Value>,
    /// The findings of its read.
    #[ts(type = "Array<Diagnostic>")]
    pub read: Vec<Diagnostic>,
    /// The problems of its text.
    #[ts(type = "Array<Diagnostic>")]
    pub rules: Vec<Diagnostic>,
    /// The findings of its run in order.
    #[ts(type = "Array<Diagnostic> | null")]
    pub order: Option<Vec<Diagnostic>>,
    /// An error for each cue with no word that the narrator can say.
    #[ts(type = "Array<Diagnostic>")]
    pub unspoken: Vec<Diagnostic>,
}
