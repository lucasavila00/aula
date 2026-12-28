//! The steps of a check that run the code of the whole project: the list of its videos, their load and the rules of their
//! themes. The steps of one chapter are those of `aula-narration`.

use aula_contract::BuildRoot;
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::script::VideoText;
use aula_site::SiteSourcePlaylist;
use aula_stage::timeline::ChapterTimeline;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::modules::ProjectFacts;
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
    /// The module that its `import()` gave, from the root of the tree of the modules.
    #[ts(optional = nullable)]
    pub module: Option<String>,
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
    /// The checked videos.
    pub videos: Vec<RulesVideo>,
    /// The project: none for a check of some chapters.
    pub facts: Option<&'a ProjectFacts>,
}

/// A checked video, for the hook `playlist`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct RulesVideo {
    /// Its id.
    pub id: String,
    /// The name of its music bed. A video with no music has none, and a video that did not load.
    pub bed: Option<String>,
}

/// What the entry of a project gives.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ListedProject {
    /// What the entry is.
    #[ts(type = "BuildRoot")]
    pub root: BuildRoot,
    /// Its title.
    pub title: String,
    /// Its description.
    pub description: Option<String>,
    /// Its playlists, in their order. A video or a playlist is one playlist.
    pub playlists: Vec<SiteSourcePlaylist>,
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
    /// The id of its playlist.
    pub playlist: String,
    /// The place of its `AulaVideo` call, from the root of the tree of the modules.
    #[ts(type = "Location")]
    pub place: Location,
    /// The module whose code made the `AulaVideo` call, from the same root: `place` is in a kit when a function of a kit
    /// has the call.
    pub module: String,
    /// Whether its playlist or its library gives it a theme.
    pub entry_theme: bool,
    /// The number of its chapters, with no title card.
    pub chapters: u32,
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
    /// Its storyboard text.
    pub storyboard: String,
    /// The name of each chapter, the title card first. A chapter that is not loaded has its number.
    pub names: Vec<String>,
    /// The ambient motion of each chapter, the title card first.
    pub ambient_motions: Vec<String>,
    /// Each chapter that loaded.
    pub chapters: Vec<LoadedChapter>,
    /// Its written text with no chapter.
    #[ts(type = "VideoText")]
    pub text: VideoText,
    /// The findings of its fonts and its lexicon. The load puts those of its narrator before them.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// Its theme and its music.
    pub look: SnapshotLook,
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

/// Where a loaded chapter comes from. Each path is from the root of the tree of the modules.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct LoadedChapter {
    /// The place of its `AulaChapter` call. It is in another module than `module` when a function of that one has the call.
    #[ts(type = "Location")]
    pub place: Location,
    /// The module that its `import()` gave. None when the video gave something else than the exports of a module.
    #[ts(optional = nullable)]
    pub module: Option<String>,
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
