//! The steps of a check that run the code of the whole project: the list of its videos, their load and the rules of their
//! themes. The steps of one chapter are those of `aula-narration`.

use aula_contract::Finding;
use aula_diagnostic::{Diagnostic, Location, Severity};
use aula_narration::script::VideoText;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::modules::RepositoryFacts;
use crate::types::SnapshotLook;

/// A step on the videos of a project.
#[derive(Debug, Serialize, TS)]
#[serde(tag = "step", rename_all = "lowercase")]
pub enum ProjectStep<'a> {
    /// Lists the videos: the answer is a [`ListedProject`], or why they do not load.
    List,
    /// Loads videos with their chapters: the answer has a [`LoadedVideo`] for each one of `videos`, or its errors.
    Load(LoadStep),
    /// Draws the thumbnail of a video: the answer is a [`ThumbnailDrawn`].
    Thumbnail(ThumbnailStep<'a>),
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
