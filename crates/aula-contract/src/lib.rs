//! The contract between aula and a host of its videos ([the records](../../docs/contracts/build-play.md)):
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
//! | `MissingSpeech` | The host | `aula narrate` |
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
//! 4. If the last release has the same number as [`CONTRACT`], add 1 to it.

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use ts_rs::TS;

/// The number of the contract that this source follows. A reader accepts only its own number.
///
/// It goes up by 1 in the release whose formats changed: the records of this crate, the stored speech or
/// its name. More changes before that release do not change it again.
pub const CONTRACT: u64 = 3;
/// The file of the host data, at the root of a site.
pub const HOST_FILE: &str = "aula-host.json";
/// The folder of the player in a site. A path in it is of the player, and no path of a video is in it.
pub const PLAYER_FOLDER: &str = "aula-npm/";
/// The folder of the speech in a site: the name of a file is the hash of its sentence.
pub const SPEECH_FOLDER: &str = "aula-speech/";
/// The first bytes of the stored speech of a sentence. After them:
///
/// 1. The length of the clock in bytes: 4 bytes, little-endian.
/// 2. The clock: a [`SpeechClock`] in JSON.
/// 3. The samples: mono, 24,000 a second, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is
///    multiplied by 32,767 and rounded. A reader divides by 32,767.
pub const SPEECH_START: &[u8; 8] = b"aulaspk1";

/// The clock of a stored speech ([`SPEECH_START`]).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SpeechClock {
    /// The number of its samples.
    pub samples: u32,
    /// The sample where each word of its sentence starts: one for each of `SpokenSentence::words`.
    pub words: Vec<u32>,
}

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
#[serde(rename_all = "camelCase")]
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
    /// The language of what the videos say.
    pub language: SpeechLanguage,
    /// The cache number of each voice that needs audio, by the id of the voice.
    pub cache_numbers: BTreeMap<String, u32>,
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
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// The id of the video. `null`: the finding is of the repository.
    pub video: Option<String>,
    /// The number of the chapter; the title card is 0. `null`: the finding is of the video or of the
    /// repository.
    pub chapter_number: Option<u32>,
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
        match (&self.video, self.chapter_number) {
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

/// A narration cue of a video: a title, a heading or a paragraph.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BuildCue {
    /// The id of the video.
    pub video: String,
    /// The number of its chapter. The title card is 0. The first cue of a chapter is its heading.
    pub chapter_number: u32,
    /// The length of its speech in the predicted clock, which the times of the snapshot have.
    pub seconds: f64,
    /// The seconds of silence that a player puts between the files of two sentences.
    pub gap: f64,
    /// Its sentences, in order.
    pub sentences: Vec<SpokenSentence>,
}

/// The text of one sentence, for each voice.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SpokenSentence {
    /// Its text for a voice that reads text.
    pub plain: String,
    /// Its words with their readings, for a voice that reads phonemes.
    pub words: Vec<String>,
}

/// All that decides the speech of one sentence, and nothing else ([ADR 59]).
///
/// [ADR 59]: ../../docs/adr/59-speech-is-one-sentence.md
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SpeechKey {
    /// The cache number of the voice.
    pub cache: u32,
    /// The language of the text.
    pub language: SpeechLanguage,
    /// The sentence.
    pub sentence: SpokenSentence,
    /// The id of the voice.
    pub voice: String,
}

/// The name of the speech of one sentence in each store: in a host, in the cache of the CLI and in the
/// memory of a player.
///
/// It is the SHA-256, in lowercase hex, of `key` in canonical JSON ([RFC 8785]). The fields of [`SpeechKey`]
/// and of [`SpokenSentence`] are in the order of their names, as that form needs.
///
/// [RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
///
/// # Panics
///
/// Never: a key is always JSON.
pub fn speech_hash(key: &SpeechKey) -> String {
    let canonical = serde_json::to_vec(key).expect("a key is JSON");
    format!("{:x}", Sha256::digest(canonical))
}

impl BuildBuilt {
    /// The name of the speech of `sentence` by `voice`, and its key. None when the build has no cache number of
    /// the voice.
    pub fn speech(&self, voice: &str, sentence: &SpokenSentence) -> Option<MissingSpeech> {
        let key = SpeechKey {
            cache: *self.cache_numbers.get(voice)?,
            language: self.language,
            sentence: sentence.clone(),
            voice: voice.to_owned(),
        };
        Some(MissingSpeech { hash: speech_hash(&key), key })
    }
}

/// The language of speech.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum SpeechLanguage {
    /// English.
    En,
    /// Spanish.
    Es,
    /// Brazilian Portuguese.
    PtBr,
}

/// A sentence to speak.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct MissingSpeech {
    /// The name of its audio (`speech_hash`).
    pub hash: String,
    /// What to speak.
    pub key: SpeechKey,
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
    /// The base URL of the speech: the name of a file is the hash of its sentence.
    pub speech_folder: String,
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
#[serde(rename_all = "camelCase")]
pub struct Sentence {
    /// The number of its chapter. The first is 1: the title card is 0, and it has no sentence.
    pub chapter_number: u32,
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
