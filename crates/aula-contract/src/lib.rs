//! Contract 2 between aula and a host of its videos ([the records](../../docs/contracts/build-play.md)):
//! what `aula build` writes, and what a player reads. It is the one source of both sides. A host in Rust
//! uses the types of this crate, and its program writes them as TypeScript for the CLI and the player.
//!
//! `pnpm install` and `pnpm build:engine` run the program and write
//! `packages/aula-engine/src/generated/contract.ts`. The code of a package imports it from
//! `aula-engine/contract`, which also has the readers of the records.
//!
//! | Record | Who writes it | Who reads it |
//! | --- | --- | --- |
//! | `BuildMetadata`, with its `Snapshot` | `aula build --json-metadata` | The host |
//! | `MissingCue` | The host | `aula narrate` |
//! | `HostData` | The host | The player |
//! | `LiteStart` | The host | The lite player |
//! | `PlayerMessage` | The player in a frame | The page of the host |
//! | `PageMessage` | The page of the host | The player in a frame |
//! | `AulaProgram`, `AulaPlayer` | The npm package `@beff/aula-cli` | The host |
//!
//! # Change a record
//!
//! 1. Change the type here.
//! 2. Run `pnpm install`. `cargo check` and `pnpm check:static` then give an error for each place that does
//!    not agree with the change.
//! 3. Write the change in `docs/contracts/build-play.md`.

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest as _, Sha256};
use ts_rs::TS;

/// The number of the contract that this source follows.
pub const CONTRACT: u64 = 2;
/// The file of the host data, at the root of a site.
pub const HOST_FILE: &str = "aula-host.json";
/// The folder of the player in a site. A path in it is of the player, and no path of a video is in it.
pub const PLAYER_FOLDER: &str = "aula-npm/";
/// The folder of the narration cues in a site.
pub const CUE_FOLDER: &str = "aula-cue/";

/// The metadata file of `aula build --json-metadata`.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "result", rename_all = "lowercase")]
pub enum BuildMetadata {
    /// The build passed: the site is written.
    Built(BuildBuilt),
    /// The check found errors, or a thumbnail cannot be drawn.
    Failed(BuildFailed),
}

/// The metadata of a build that passed.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildBuilt {
    /// `CONTRACT`.
    pub contract: u64,
    /// The version of aula that made the site.
    pub aula: String,
    /// The warnings of the check.
    pub warnings: Vec<Finding>,
    /// The time of each part.
    pub times: BuildTimes,
    /// What the site lists.
    pub site: BuildSite,
    /// Each video, in the order of the site. One or more.
    pub videos: Vec<BuildVideo>,
    /// Each file of the CDN that a player of the site can load.
    pub cdn: Vec<BuildCdn>,
    /// Each narration cue.
    pub cues: Vec<BuildCue>,
    /// What each chapter says and shows.
    pub snapshot: Snapshot,
}

/// The metadata of a build that failed.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildFailed {
    /// `CONTRACT`.
    pub contract: u64,
    /// The version of aula that ran.
    pub aula: String,
    /// The errors. One or more.
    pub errors: Vec<Finding>,
    /// The warnings of the check.
    pub warnings: Vec<Finding>,
    /// The time of the check.
    pub times: CheckTimes,
}

/// The time of each part of a build in milliseconds.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
pub struct BuildTimes {
    /// The check.
    pub check: u64,
    /// The site.
    pub site: u64,
}

/// The time of a check that found errors, in milliseconds.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
pub struct CheckTimes {
    /// The check.
    pub check: u64,
}

/// An error of the check, or a warning.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Finding {
    /// The id of the video. `null`: the finding is of the repository.
    pub video: Option<String>,
    /// The number of the chapter; the title card is 0. `null`: the finding is of the video or of the
    /// repository.
    pub chapter: Option<u32>,
    /// What is wrong.
    pub message: String,
    /// How to correct it.
    pub fix: Option<String>,
    /// The name of the rule of a warning. An error has none.
    pub rule: Option<String>,
}

/// The text of a finding, as `aula build` writes it.
impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match (&self.video, self.chapter) {
            (None, _) => f.write_str("the repository")?,
            (Some(video), None) => f.write_str(video)?,
            (Some(video), Some(chapter)) => write!(f, "{video}, chapter {chapter}")?,
        }
        write!(f, ": {}", self.message)?;
        if let Some(rule) = &self.rule {
            write!(f, " ({rule})")?;
        }
        match self.fix.as_deref() {
            None | Some("") => Ok(()),
            Some(fix) => write!(f, "\n  fix: {fix}"),
        }
    }
}

/// What a site lists.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildSite {
    /// What the root of the site is.
    pub root: BuildRoot,
    /// Each series.
    pub series: Vec<BuildSeries>,
}

/// What the root of a site is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum BuildRoot {
    /// One video.
    Video,
    /// One series.
    Series,
    /// More series.
    Library,
}

/// A series of a site.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildSeries {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// What it is about.
    pub description: Option<String>,
    /// The ids of its videos, in order.
    pub videos: Vec<String>,
}

/// A video of a site.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BuildVideo {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its description.
    pub description: Option<String>,
    /// The number of its chapters.
    pub chapters: u32,
    /// The path of its page from the root of the site: `<id>/`.
    pub page: String,
    /// The path of the PNG file of its thumbnail. `null`: the command has no `--thumbnails`.
    pub thumbnail: Option<String>,
    /// The id of its first narrator.
    pub narrator: String,
    /// The ids of the voices that need audio.
    pub pre_narrators: Vec<String>,
}

/// A file of aula's CDN that a player of a site can load.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildCdn {
    /// Its key.
    pub key: String,
    /// The SHA-256 of its bytes.
    pub sha256: String,
    /// Its size.
    pub bytes: u64,
}

/// A narration cue of a video.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildCue {
    /// The id of the video.
    pub video: String,
    /// The number of its chapter. The title card is 0. The first cue of a chapter is its heading.
    pub chapter: u32,
    /// The length of its speech in the predicted clock, which the times of the snapshot have.
    pub seconds: f64,
    /// The cue.
    pub key: BuildCueKey,
}

/// What a cue says, for each voice.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BuildCueKey {
    /// The SHA-256 of the engine and of the pins of its weights.
    pub build: String,
    /// The language of the text.
    pub language: CueLanguage,
    /// The plain text of each word.
    pub plain: Vec<String>,
    /// The seconds between two sentences.
    pub sentence_pause: f64,
    /// The first word of each sentence.
    pub sentences: Vec<u32>,
    /// The words, with their readings.
    pub words: Vec<String>,
}

/// The hash of the cue `key` in the voice `voice`. No voice: the kept time of the predicted clock.
///
/// It is the SHA-256, in lowercase hex, of the text that `JSON.stringify` of JavaScript writes for
/// `{ key, voice }`, with the names of each object in order.
pub fn cue_hash(key: &BuildCueKey, voice: Option<&str>) -> String {
    let canonical = format!(
        r#"{{"key":{{"build":{},"language":{},"plain":{},"sentencePause":{},"sentences":{},"words":{}}},"voice":{}}}"#,
        json!(key.build),
        json!(key.language),
        json!(key.plain),
        ryu_js::Buffer::new().format(key.sentence_pause),
        json!(key.sentences),
        json!(key.words),
        json!(voice)
    );
    format!("{:x}", Sha256::digest(canonical))
}

/// The language of a cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum CueLanguage {
    /// English.
    En,
    /// Spanish.
    Es,
    /// Brazilian Portuguese.
    PtBr,
}

/// A cue to narrate, in one voice.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct MissingCue {
    /// The name of its audio.
    pub hash: String,
    /// The cue.
    pub key: BuildCueKey,
    /// The id of the voice.
    pub voice: String,
}

/// What each chapter of the videos of a build says and shows. The diff of two of them is what a change
/// does.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Snapshot {
    /// The version of aula that made it.
    pub aula: String,
    /// Each video.
    pub videos: Vec<SnapshotVideo>,
}

/// A video of a snapshot.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotVideo {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The hash of what is not in a chapter: its title card, its thumbnail and its settings.
    pub head: String,
    /// The length of its title card in seconds.
    pub title_seconds: f64,
    /// Each chapter.
    pub chapters: Vec<SnapshotChapter>,
}

/// A chapter of a snapshot.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SnapshotChapter {
    /// Its id.
    pub id: String,
    /// Its heading.
    pub heading: String,
    /// The hash of all that it says and shows.
    pub fingerprint: String,
    /// The hash of what it shows.
    pub picture: String,
    /// Its length. `null`: the length is not known.
    #[ts(optional = nullable)]
    pub seconds: Option<f64>,
    /// What it says and shows, in order.
    pub items: Vec<SnapshotItem>,
}

/// An item of a chapter of a snapshot.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SnapshotItem {
    /// What it is: `paragraph`, `say`, `show`, `open` or `embed`.
    pub kind: String,
    /// Its time in the chapter. `null`: the time is not known.
    #[ts(optional = nullable)]
    pub seconds: Option<f64>,
    /// Its text.
    pub text: String,
    /// The timing of a move.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub timing: Option<String>,
}

/// The first narrator of a video, and the voices that need audio.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct NarratorPick {
    /// The id of the first narrator.
    pub narrator: String,
    /// The ids of the voices that have audio.
    pub pre_narrators: Vec<String>,
}

/// The host data, `aula-host.json`. A URL is absolute, or relative to the URL of the file.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct HostData {
    /// `CONTRACT`.
    pub contract: u64,
    /// The origin of the page that shows the player in a frame. The player sends its messages
    /// (`PlayerMessage`) only to it.
    pub app: String,
    /// The base URL of the files of the CDN.
    pub cdn: String,
    /// The audio of the videos.
    pub narration: HostNarration,
}

/// The audio that a host has.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct HostNarration {
    /// The voices of each video, by its id.
    pub videos: BTreeMap<String, NarratorPick>,
    /// The base URL of the audio of a cue: the name of a file is the hash of the cue.
    pub cue_folder: String,
}

/// The start data of a lite player: the element `aula-lite` of its page.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct LiteStart {
    /// `CONTRACT`.
    pub contract: u64,
    /// The URL of the root of the site. It is absolute, and it ends with `/`.
    pub site: String,
    /// The id of the video.
    pub video: String,
    /// The path of the page of the video from the root of the site.
    pub page: String,
    /// The card takes a comment on the video: the player shows the comment button, and says where the video
    /// pauses.
    pub comment: bool,
}

/// A message of a player to the page that shows it in a frame.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum PlayerMessage {
    /// A file of the player or of the video did not load.
    AulaFileMissing {
        /// `CONTRACT`.
        contract: u64,
        /// The name of the file, with no folder: its URL can have a token.
        file: String,
    },
    /// A person pressed the comment button. The player stopped and left full screen.
    AulaComment {
        /// `CONTRACT`.
        contract: u64,
        /// The sentence of the position: the last one that starts at or before it. Before the first sentence of the
        /// video, it is the first one.
        at: Sentence,
    },
    /// The video paused. Only the lite player sends it.
    AulaPaused {
        /// `CONTRACT`.
        contract: u64,
        /// The sentence of the position, as in `AulaComment`.
        at: Sentence,
    },
    /// The player has this voice now. It sends this when a video opens, and when the person changes the voice or the
    /// pauses.
    AulaNarrator {
        /// `CONTRACT`.
        contract: u64,
        /// The id of a pre-narrator. `null`: the host does not know the times of what the person hears, because the
        /// browser makes the voice or the person changed the pauses.
        narrator: Option<String>,
    },
}

/// The place of a sentence in a video. A sentence is a paragraph of narration.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Sentence {
    /// The number of its chapter. The first is 1: the title card is 0, and it has no sentence.
    pub chapter: u32,
    /// Its number in the chapter. The first is 1.
    pub number: u32,
}

/// The start of the name of the frame of a player. The mode of the page comes after it: `aula-mode-dark`.
pub const MODE_FRAME: &str = "aula-mode-";

/// The mode of a page: its colours.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum PageMode {
    /// Dark text on a light page.
    Light,
    /// Light text on a dark page.
    Dark,
}

/// A message of the page that shows a player in a frame to that player.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum PageMessage {
    /// The page is in this mode: the player shows in it too.
    AulaMode {
        /// `CONTRACT`.
        contract: u64,
        /// The mode of the page.
        mode: PageMode,
    },
    /// Move to the start of a sentence. The player does not start and does not stop.
    AulaGo {
        /// `CONTRACT`.
        contract: u64,
        /// The sentence.
        at: Sentence,
    },
}

/// The field `aulaProgram` of the package.json of `@beff/aula-cli`: the package runs the program
/// `aula-<version>` of the release.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct AulaProgram {
    /// The commit of the program.
    pub commit: String,
}

/// The field `aulaPlayer` of the package.json of `@beff/aula-cli`: the player that the package has.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct AulaPlayer {
    /// The path of the page of the lite player in `PLAYER_FOLDER`.
    pub lite: String,
    /// Each file, by its path in `PLAYER_FOLDER`.
    pub files: BTreeMap<String, AulaPlayerFile>,
}

/// A file of the player.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct AulaPlayerFile {
    /// The path in the package of a file with its bytes.
    pub file: String,
    /// The SHA-256 of its bytes.
    pub sha256: String,
}

#[cfg(test)]
mod tests;
