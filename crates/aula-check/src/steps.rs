//! The steps that run the code of a project. A step takes data and gives data, so any isolate can do it. A [`ProjectStep`] is
//! on the videos of the project, for example their load, and a [`ChapterStep`] on one chapter.

use aula_diagnostic::Diagnostic;
use aula_narration::cue::CueTime;
use aula_narration::script::{Cue, VideoText, narration};
use aula_timing::narration::Narration;
use aula_timing::timeline::ChapterTimeline;
use aula_timing::{EmbedKind, SAMPLE_RATE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::project::ProjectFacts;
use crate::types::VideoLook;

/// A step on the videos of a project.
#[derive(Debug, Serialize, TS)]
#[serde(tag = "step", rename_all = "kebab-case")]
pub enum ProjectStep<'a> {
    /// Lists the videos of the command: the answer has a [`ListedVideo`] for each one, or the errors of its themes.
    List,
    /// Loads videos with their chapters: the answer has a [`LoadedVideo`] for each one of `videos`, or its errors.
    Load(LoadStep),
    /// Draws the thumbnail of a video: the answer is a [`DrawingAnswer`].
    Thumbnail(ThumbnailStep<'a>),
    /// Draws the default card with the text of an example: the bytes are the scenes of its title card and of its chapter card. A
    /// video with its own card has no bytes.
    Card(CardStep<'a>),
    /// Draws the texts of the slides of a video: the bytes are one scene for each chapter that has a paragraph.
    SlideTexts(SlideTextsStep),
    /// Calls the hooks of the rules that run one time for all the videos: the answer is a [`RuleFindings`].
    Rules(RulesStep<'a>),
}

/// The videos to load.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LoadStep {
    /// The `localId`s of the videos.
    pub local_ids: Vec<String>,
    /// The chapters to load of each video, from 1: every chapter when none.
    pub chapters: Option<Vec<u32>>,
}

/// The thumbnail to draw.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailStep<'a> {
    /// The `localId` of the video.
    pub local_id: &'a str,
}

/// The default card to draw, for the hashes of the pictures of a video.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CardStep<'a> {
    /// The `localId` of the video.
    pub local_id: &'a str,
}

/// What a drawing gives: a thumbnail, or the code of `aula draw`. The bytes of its scene and those of `pictures` are next to
/// it: there are none after an error.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct DrawingAnswer {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The name of each picture of the scene.
    pub pictures: Vec<String>,
}

/// The texts to draw. A scene shows one paragraph after the other. All the paragraphs of a video have one text size.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SlideTextsStep {
    /// The `localId` of the video.
    pub local_id: String,
    /// The text of each paragraph of each chapter.
    pub chapters: Vec<Vec<String>>,
    /// The seconds of the scene that show one paragraph.
    pub seconds: f64,
}

/// A step of the work on a chapter. A video is its `localId`, and a chapter its index: 0 is the title card.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChapterStep {
    /// The `localId` of the video.
    pub local_id: String,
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
        #[ts(type = "ChapterText | null")]
        text: Option<Value>,
    },
    /// Draws the chapter on its narration.
    Draw(ChapterDrawing),
}

/// The narration of a chapter, and what its drawing gives.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ChapterDrawing {
    /// The narration.
    #[ts(type = "Narration")]
    pub narration: Narration,
    /// What the drawing gives next to its timeline.
    pub keeps: DrawKeeps,
}

impl ChapterDrawing {
    /// The drawing of the chapter that says `cues` at `times`, the time of each of them.
    ///
    /// # Errors
    ///
    /// `times` are not those of `cues`: a defect of aula.
    pub fn new(cues: &[Cue], times: Vec<CueTime>, keeps: DrawKeeps) -> Result<Self, Diagnostic> {
        let spoken: Vec<_> = times.into_iter().map(Into::into).collect();
        Ok(Self { narration: narration(cues, &spoken, SAMPLE_RATE)?, keeps })
    }
}

/// What a drawing gives next to its timeline.
#[derive(Clone, Copy, Debug, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum DrawKeeps {
    /// Nothing.
    Timeline,
    /// The scene with its pictures, for a narration that has its sound.
    Scene,
    /// The scene, and the names of the pictures and the clips that it shows.
    Files,
    /// The scene with its pictures, and the stills of the chapter.
    Pictures,
}

/// What the read of a chapter gives.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ChapterRead {
    /// Its text, or none when it did not load.
    #[ts(type = "ChapterText | null")]
    pub text: Option<Value>,
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
}

/// What the drawing of a chapter gives with its scene. The bytes of the scene and those of `pictures` are next to it. After an
/// error it has only the findings.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct SceneDrawn {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The timeline.
    #[ts(type = "TimelineJson | null", optional = nullable)]
    pub timeline: Option<SceneTimeline>,
    /// The name of each picture of the scene.
    pub pictures: Vec<String>,
}

/// The timeline of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneTimeline {
    /// Its narration, its waits, its moves and its clips.
    #[serde(flatten)]
    pub chapter: ChapterTimeline,
    /// The width of the frame of the scene in pixels.
    pub width: u32,
    /// The height of the frame of the scene in pixels.
    pub height: u32,
    /// The frame of the scene that shows its card.
    pub card_frame: u32,
    /// Its stills, in the order of their frames.
    pub stills: Vec<Still>,
    /// Its paragraphs.
    pub paragraphs: Vec<ParagraphView>,
}

/// One still of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
pub struct Still {
    /// Its name.
    pub name: String,
    /// The paragraph that it shows (1 is the first one), or 0 for the heading.
    pub cue: u32,
    /// The note of its move or its clip.
    pub note: String,
    /// The frame of the scene.
    pub frame: u32,
    /// The clip that it shows.
    pub embed: Option<StillEmbed>,
}

/// The clip of a still.
#[derive(Clone, Debug, Deserialize)]
pub struct StillEmbed {
    /// Its file, as written.
    pub path: String,
    /// The picture of a sound.
    pub image: Option<String>,
    /// Its kind.
    pub kind: EmbedKind,
    /// Its length (`2.0 s`).
    pub length: String,
}

/// A paragraph of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParagraphView {
    /// The frame that shows its complete picture.
    pub still: u32,
    /// Its first frame, and the one after its last.
    pub window: (u32, u32),
    /// The text of its picture.
    pub alt: String,
    /// Whether it has an `embed`.
    pub has_embed: bool,
}

/// What the rules read.
#[derive(Debug, Serialize, TS)]
pub struct RulesStep<'a> {
    /// The checked videos.
    pub videos: Vec<RulesVideo>,
    /// The project: none for a check of some chapters.
    pub facts: Option<&'a ProjectFacts>,
}

/// A checked video, for the hook `playlist`.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RulesVideo {
    /// Its `localId`.
    pub local_id: String,
    /// The name of its music bed. A video with no music has none, and a video that did not load.
    pub bed: Option<String>,
}

/// A video whose chapters are not loaded.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListedVideo {
    /// Its `localId`.
    pub local_id: String,
    /// The id of its narrator, as its author wrote it.
    pub narrator: String,
    /// The ids of its prebuilt voices, as its author wrote them.
    pub prebuilt_voices: Option<Vec<String>>,
}

impl ListedVideo {
    /// The ids of its prebuilt voices: its narrator alone when its author wrote no list.
    #[must_use]
    pub fn voices(&self) -> &[String] {
        self.prebuilt_voices.as_deref().unwrap_or(std::slice::from_ref(&self.narrator))
    }
}

/// A video whose chapters are loaded: what a check reads of it besides its chapters.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LoadedVideo {
    /// Its title.
    pub title: String,
    /// The name of each chapter, the title card first. A chapter that is not loaded has its number.
    pub names: Vec<String>,
    /// The ambient motion of each chapter, the title card first.
    pub ambient_motions: Vec<String>,
    /// Its written text with no chapter.
    #[ts(type = "VideoText")]
    pub text: VideoText,
    /// The findings of its fonts and its lexicon. The load puts those of its narrator before them.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// Its theme and its music.
    pub look: VideoLook,
    /// The background of its pictures (`#RRGGBB`).
    pub background: String,
}

impl LoadedVideo {
    /// The index of its last chapter: the number of its chapters, with no title card.
    #[must_use]
    pub fn last_chapter(&self) -> u32 {
        self.names.len().saturating_sub(1) as u32
    }
}

/// The findings of the rules.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct RuleFindings {
    /// Those of the hook `playlist`.
    #[ts(type = "Array<Diagnostic>")]
    pub playlist: Vec<Diagnostic>,
    /// Those of the hook `project`.
    #[ts(type = "Array<Diagnostic>")]
    pub project: Vec<Diagnostic>,
}
