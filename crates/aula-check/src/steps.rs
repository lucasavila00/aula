//! The steps of a check that run the code of the whole project: the list of its videos, their load and the rules of their
//! themes. The steps of one chapter are those of `aula-narration`.

use aula_contract::{Finding, SiteMix};
use aula_diagnostic::{Diagnostic, Location, Severity};
use aula_narration::script::VideoText;
use aula_stage::timeline::ChapterTimeline;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::modules::RepositoryFacts;
use crate::types::SnapshotLook;

/// A step on the videos of a project.
#[derive(Debug, Serialize, TS)]
#[serde(tag = "step", rename_all = "kebab-case")]
pub enum ProjectStep<'a> {
    /// Lists the videos: the answer is a [`ListedProject`], or why they do not load.
    List,
    /// Loads videos with their chapters: the answer has a [`LoadedVideo`] for each one of `videos`, or its errors.
    Load(LoadStep),
    /// Draws the thumbnail of a video: the answer is a [`ThumbnailDrawn`].
    Thumbnail(ThumbnailStep<'a>),
    /// Draws the texts of the slides of a video: the bytes are one scene for each chapter that has a paragraph.
    SlideTexts(SlideTextsStep<'a>),
    /// Calls the hooks of the rules that run one time for all the videos: the answer is a [`RuleFindings`].
    Rules(RulesStep<'a>),
}

/// The videos to load.
#[derive(Clone, Debug, Serialize, TS)]
pub struct LoadStep {
    /// The ids of the videos.
    pub videos: Vec<String>,
    /// The chapters to load of each video, from 1: every chapter when none.
    pub chapters: Option<Vec<u32>>,
    /// Whether it draws the thumbnail of each video. The answer has the scene of each one: it is empty after an error.
    pub thumbnails: bool,
}

/// The thumbnail to draw.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ThumbnailStep<'a> {
    /// The id of the video.
    pub video: &'a str,
}

/// What the drawing of a thumbnail gives. The bytes of its scene and those of `pictures` are next to it: there are none after
/// an error.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ThumbnailDrawn {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The name of each picture of the scene.
    pub pictures: Vec<String>,
}

/// The texts to draw. A scene shows one paragraph after the other. All the paragraphs of a video have one text size.
#[derive(Clone, Debug, Serialize, TS)]
pub struct SlideTextsStep<'a> {
    /// The id of the video.
    pub video: &'a str,
    /// The text of each paragraph of each chapter.
    pub chapters: &'a [Vec<String>],
    /// The seconds of the scene that show one paragraph.
    pub seconds: f64,
}

/// What the drawing of a chapter gives with its scene. The bytes of the scene and those of `pictures` are next to it. After an
/// error it has only the findings.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct SceneDrawn {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The timeline.
    #[ts(type = "DrawnTimeline", optional = nullable)]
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
    /// Its paragraphs.
    pub paragraphs: Vec<SceneParagraph>,
}

/// A paragraph of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneParagraph {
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
    /// The ids of the checked videos.
    pub videos: Vec<String>,
    /// The project: none for a check of some chapters.
    pub facts: Option<&'a RepositoryFacts>,
}

/// What the entry of a project gives.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ListedProject {
    /// Whether the entry is one video, and not a playlist or a library.
    pub single: bool,
    /// The videos, in their order.
    pub videos: Vec<ListedVideo>,
}

/// A video whose chapters are not loaded.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ListedVideo {
    /// Its id.
    pub id: String,
    /// Its link id, as its author wrote it.
    pub link_id: Option<String>,
    /// The place of its `AulaVideo` call, from the root of the tree of the modules.
    #[ts(type = "Location")]
    pub place: Location,
    /// The number of its chapters, with no title card.
    pub chapters: u32,
    /// The ids of its prebuilt voices.
    pub voices: Vec<String>,
}

/// A video whose chapters are loaded: what a check reads of it besides its chapters.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LoadedVideo {
    /// Its title.
    pub title: String,
    /// Its storyboard text.
    pub storyboard: String,
    /// The name of each chapter, the title card first. A chapter that is not loaded has its number.
    pub names: Vec<String>,
    /// The ambient motion of each chapter, the title card first.
    pub ambient_motions: Vec<String>,
    /// The place of the `AulaChapter` call of each chapter that loaded, from the root of the tree of the modules.
    #[ts(type = "Array<Location>")]
    pub chapters: Vec<Location>,
    /// Its written text with no chapter.
    #[ts(type = "VideoText")]
    pub text: VideoText,
    /// The findings of its narrator, its fonts and its lexicon.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// The findings of its thumbnail, when the step draws it.
    #[ts(type = "Array<Diagnostic>")]
    pub thumbnail: Vec<Diagnostic>,
    /// Its theme and its music.
    pub look: SnapshotLook,
    /// The background of its pictures (`#RRGGBB`).
    pub background: String,
}

/// The findings of the rules.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct RuleFindings {
    /// Those of the hook `playlist`.
    #[ts(type = "Array<Diagnostic>")]
    pub playlist: Vec<Diagnostic>,
    /// Those of the hook `repository`.
    #[ts(type = "Array<Diagnostic>")]
    pub repository: Vec<Diagnostic>,
}

/// How `aula build` checks its project.
#[derive(Clone, Copy, Debug, Default, Deserialize, TS)]
pub struct BuildCheck {
    /// Whether the output has no `next:` line: that of a plain `aula build`.
    pub site: bool,
    /// Whether it makes the snapshot of the videos.
    pub snapshot: bool,
    /// Whether each prebuilt voice must be one that this computer speaks (`--prebuilt`).
    pub prebuilt: bool,
}

/// How `aula build` saves the files of its videos.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct BuildSave {
    /// The folder that gets the files.
    pub folder: String,
    /// Whether the final sound of each chapter is a file (`--prebuilt`), and the browser speaks nothing.
    pub prebuilt: bool,
}

/// The saved files of the videos.
#[derive(Clone, Debug, Serialize, TS)]
pub struct SavedFiles {
    /// The name of each file, one time.
    pub files: Vec<String>,
    /// The record of each video.
    #[ts(type = "SiteMix")]
    pub mix: SiteMix,
}

/// What the check of a project gives.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectChecked {
    /// The lines that it prints.
    pub lines: Vec<String>,
    /// Whether it found no error.
    pub ok: bool,
    /// The findings of the videos in their order, then those of the project.
    pub findings: Vec<CheckFinding>,
    /// The JSON of the snapshot, for a check that makes it and found no error.
    pub snapshot: Option<String>,
}

/// One finding of the check of a project.
#[derive(Clone, Debug, Serialize, TS)]
pub struct CheckFinding {
    /// Its severity.
    #[ts(type = "Diagnostic[\"severity\"]")]
    pub severity: Severity,
    /// The finding, as the metadata file of a build has it.
    #[ts(type = "Finding")]
    pub finding: Finding,
}
