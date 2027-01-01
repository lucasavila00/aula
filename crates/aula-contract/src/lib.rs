//! # What it is
//!
//! The contract between aula and what it does not call: a host of its videos, a player, a page, a speech server and the author of
//! a project ([the records](../../docs/contracts/build-play.md)). It has the types of what they exchange, and each side in Rust
//! uses these types. Its program writes the types of the pages as TypeScript, for the CLI, the player and the web app of
//! aula-cloud.
//!
//! # What it refuses
//!
//! **A type is here only when two programs, or a program and a page, exchange it.** Two crates of one program that share a type
//! are not a reason. These look right here, and are not:
//!
//! - **The text and the stored speech of a sentence.** Two programs use the same files, but the two get their bytes and their
//!   names from `aula-narration`.
//! - **What a commit changes in a video.** It comes from two `SnapshotVideo`, but only the server of aula-cloud and its web app
//!   exchange it: `aula-cloud-contract` has it.
//!
//! It opens no file, asks no server and makes no record.
//!
//! # What it exports
//!
//! | Concept | Who writes it | Who reads it |
//! | --- | --- | --- |
//! | `BuildJson`, with a `SnapshotVideo` and a `PlayFile` for each video | `aula build-cloud` | The host. `player` of a `PlayFile` is for the player of the same release |
//! | `VideoTimes`, next to the scenes of a video | `aula build-cloud` or `aula build` | The player of the same release |
//! | `Start` | The host, in the page of the player | The player |
//! | `PlayerMessage` | The player in a frame | The page of the host |
//! | `PageMessage` | The page of the host | The player in a frame |
//! | `PlayerList` | `aula player` | The host |
//! | `DrawnFrames`, a line of the progress | `aula export-cloud` | The host |
//! | `SoundList` | `aula speak` and `aula music`, in the page of their sounds | That page, which a person opens from the disk |
//! | `aula_json::AulaJson` | The author of a project | The CLI and the host |
//! | `link_id`: the form of a link id in an `aula.json`, and the fix of a wrong one | The author of a project | The CLI and the host: the two give the same fix |
//! | `ServerVoices`, and the header `SPEECH_COST` with its `Dollars` | [A speech server](../../docs/contracts/speech-server.md) | `aula` |
//! | `SpeechRequest`, with the `WordSounds` of its text | `aula` | A speech server |
//! | `settings_file`, and the setting `MaxMemoryGigabytes`, which a computer and aula-cloud have | A person | `aula` and the two servers of aula-cloud |
//! | `asset_cache`: the name and the limits of each folder where aula keeps a result | `aula` and the build server of a host | The same two: each one also cleans the folders |
//!
//! `typescript` is not a part of the contract. It starts the TypeScript file of each crate of aula that shares types with
//! TypeScript: a file that uses the types of the contract imports them, and does not declare them again.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Make the records of a build | `aula-runtime` |
//! | The bytes and the name of a stored speech, and the text that a voice gets | `aula-narration` |
//! | The pages and the actions of aula-cloud, and what a commit changes | `aula-cloud-contract` |
//! | The calls between the two servers of aula-cloud | `aula-cloud-rules`, in `s2s` |
//! | Write a Rust type as TypeScript | `aula-typescript` |
//! | Read a record in TypeScript, and refuse a wrong one | The package `aula-contract` |
//! | Clean the folders of the asset cache | `cached-dag` |
//!
//! # Change a record
//!
//! 1. Change the type here.
//! 2. Run `pnpm install`. It writes `packages/aula-contract/src/generated/contract.ts` again. `cargo check` and
//!    `pnpm check:static` then give an error for each place that does not agree with the change.
//! 3. If what a host does with it changes, correct `docs/contracts/build-play.md`. It does not copy the types.

pub mod asset_cache;
pub mod aula_json;
mod dollars;
mod drawn_frames;
pub mod link_id;
mod max_memory;
pub mod settings_file;
mod sound_list;
pub mod typescript;
mod video_playlist;

use std::collections::BTreeMap;
use std::fmt;

use aula_diagnostic::Diagnostic;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use ts_rs::TS;

pub use dollars::{Dollars, SPEECH_COST};
pub use drawn_frames::DrawnFrames;
pub use max_memory::MaxMemoryGigabytes;
pub use sound_list::{SOUNDS_ID, SoundFile, SoundList};
pub use video_playlist::{AfterVideo, ListedVideo, VideoPlaylist};

/// The number of the contract of a build: it is in [`BuildJson`]. A host accepts only its own number.
/// What a player and its host exchange has no number.
///
/// It is 1 until aula v1: before it, a format changes in place ([ADR 27]).
///
/// [ADR 27]: ../../docs/adr/27-cloud-reset-before-v1.md
pub const CONTRACT: u64 = 1;
/// The id of the element with the [`Start`] of a player, in the page that a host shows.
pub const START_ID: &str = "aula-start";
/// The code of the inline script that a host writes in each page of a player, before the code of the player: it sends
/// [`PlayerMessage::AulaStarted`]. The origin of a card is opaque or of the chat, and the message has no secret.
pub const STARTED_SCRIPT: &str = r#"parent.postMessage({ type: "aula-started" }, "*")"#;
/// The file with the [`Start`] of a video, in the folder of the page of the full player with it. The player reads it to open
/// the video in the place of another one.
pub const START_FILE: &str = "start.json";
/// The empty place for the picture of the video in the loading screen of a player page. The host puts an `<img>` in it, so
/// the picture shows before each script.
pub const STILL_PLACE: &str = r#"<div class="splash-still"></div>"#;
/// The folder of the player in a site. A path in it is of the player, and no path of a video is in it.
pub const PLAYER_FOLDER: &str = "aula-npm/";
/// The file of the [`PlayerList`], in the folder that `aula player` writes.
pub const PLAYER_LIST: &str = "player.json";
/// The folder of the files of the videos in the site of `aula build`. The name of a file is the SHA-256 of
/// its bytes, in lowercase hex ([`file_name`]). A clip and a PNG file have their extension after it, because a file host
/// gives the type of a file by its extension. A file is one of these:
///
/// - The final sound of a chapter by a prebuilt voice: the speech and the music, as Opus packets (`aula_sound::opus`). When
///   the music goes on in the next chapter, the sound is 2 seconds longer than the chapter.
/// - The scene of a chapter, of the texts of its slides, or of a thumbnail, with gzip. Only the sampler of the same
///   build of aula reads it. It has the SHA-256 of each of its pictures, and not their bytes.
/// - A picture of a scene: the bytes of the file of the project.
/// - A clip of an `embed`, or the picture of its sound: a copy of the file of the project, as `<hash>.<extension>`.
/// - The PNG file of a thumbnail, `<hash>.png`: the picture of the video in a list. The player paints the scene.
/// - The times of a video by a voice ([`VideoTimes`]).
pub const MIX_FOLDER: &str = "aula-mix/";
/// The file of the data `player` of a video ([`PlayerVideo`]), in the folder that `aula export-cloud` reads. Each other file there is
/// one of [`MIX_FOLDER`].
pub const VIDEO_FILE: &str = "video.json";
/// The name of a file in [`MIX_FOLDER`] with no extension: the SHA-256 of `bytes`, in lowercase hex.
pub fn file_name(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// The id of the intro of a video, which is its chapter 0: the title, and then the hook. No other chapter can have it.
pub const INTRO: &str = "intro";

/// The number of the chapter `id` of a video whose chapters have `ids`: the intro is 0, and the others count from 1. `None`:
/// the video does not have it.
pub fn chapter_number<'a>(ids: impl IntoIterator<Item = &'a str>, id: &str) -> Option<usize> {
    let mut number = 0;
    ids.into_iter().find_map(|one| {
        number += usize::from(one != INTRO);
        (one == id).then_some(if one == INTRO { 0 } else { number })
    })
}

/// How many chapters a video whose chapters have `ids` has, for a person: the intro is not one of them.
pub fn chapter_count<'a>(ids: impl IntoIterator<Item = &'a str>) -> usize {
    ids.into_iter().filter(|id| *id != INTRO).count()
}

/// When the parts of a video start with one voice, in seconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Starts {
    /// The start of each chapter. The first one is the intro.
    pub chapters: Vec<f64>,
    /// For each chapter: the start of each paragraph.
    pub paragraphs: Vec<Vec<f64>>,
    /// The length of the video.
    pub end: f64,
}

/// A file in [`MIX_FOLDER`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SavedFile {
    /// Its name.
    pub name: String,
    /// The number of its bytes.
    pub bytes: u32,
}

/// A scene and the pictures that it shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SavedScene {
    /// The file of the scene.
    pub scene: SavedFile,
    /// The file of each picture, one time.
    pub pictures: Vec<SavedFile>,
}

/// A video by one voice: its text, its times, and the names of its files. The player has all that it shows from it, but
/// the scenes, the pictures, the sounds and the speech. A time is a sample from the start of the video. There are 48,000 samples in
/// a second. A frame is a frame of the scene of its chapter.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct VideoTimes {
    /// The narration language.
    pub language: NarrationLanguage,
    /// The notice of the video.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub notice: Option<String>,
    /// The captions that the theme of the video has.
    pub captions: ThemeCaptions,
    /// The text of the video as Markdown.
    pub markdown: String,
    /// The outlines of the glyphs of the captions, each one time: the numbers that `aula-caption` writes and reads.
    pub outlines: Vec<i32>,
    /// The music under the sentences that the browser speaks. A video with no music has none, and a prebuilt voice has the
    /// music in the files of its sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub music: Option<VideoMusic>,
    /// Each chapter of the video, in order. The first one is the intro.
    pub chapters: Vec<ChapterTimes>,
}

/// The music of a video: a track of the library, and one file for each of its instruments, in their order.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct VideoMusic {
    /// The id of the track.
    pub track: String,
    /// The files.
    pub stems: Vec<PinnedFile>,
}

/// A file of aula's host. It has no origin: a page gets the URL of each file from the site list.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PinnedFile {
    /// Its key on the host.
    pub key: String,
    /// Its SHA-256, in lowercase hex.
    pub sha256: String,
}

/// The captions of a theme: what the player shows before the viewer picks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ThemeCaptions {
    /// Whether the player shows them.
    pub on: bool,
    /// Their size.
    pub size: CaptionSize,
    /// Their colours.
    pub colors: CaptionColors,
}

/// The size of the captions.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum CaptionSize {
    /// Small.
    Small,
    /// Medium.
    Medium,
    /// Large.
    Large,
}

/// The colours of the captions.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum CaptionColors {
    /// White on a dark box.
    WhiteOnDark,
    /// Yellow on a dark box.
    YellowOnDark,
}

/// A chapter of a video by one voice.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChapterTimes {
    /// Its heading. That of the intro is the title of the video.
    pub title: String,
    /// The number of its samples: the narration and each wait for the picture. The next chapter starts after them.
    pub samples: u32,
    /// Its sound.
    pub sound: ChapterSound,
    /// The scene, drawn on the times of the voice.
    pub scene: SavedScene,
    /// The width of the frame of the scene in pixels.
    pub width: u32,
    /// The height of the frame of the scene in pixels.
    pub height: u32,
    /// The background of the theme, around the clips.
    pub background: String,
    /// The second of the scene that shows the card of the chapter.
    pub card_seconds: f64,
    /// Its paragraphs. An intro that is only the title has none.
    pub paragraphs: Vec<ParagraphTimes>,
    /// The scene of the texts of its slides. None when it has no paragraph.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub slide_texts: Option<SavedScene>,
    /// The time of each cue: the title, or the heading and then each paragraph.
    pub cues: Vec<CueTimes>,
    /// The clips that play in it.
    pub clips: Vec<ClipTimes>,
    /// Its caption blocks.
    pub captions: Vec<CaptionTimes>,
}

/// The sound of a chapter.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChapterSound {
    /// The file of the final sound, by a prebuilt voice.
    Saved {
        /// The name of the file. After its pre-skip of 312 samples, it has the samples of the chapter, then `tail`
        /// samples. The decoded samples after them are not of the sound.
        file: String,
        /// The samples of the music after the chapter: the player adds them to the start of the next chapter.
        tail: u32,
    },
    /// The browser speaks it.
    Spoken {
        /// The speech of each cue, as in [`ChapterTimes::cues`].
        cues: Vec<SpokenCue>,
        /// The spans in which the light or the focus of the camera is on, in order: the first sample of the chapter, and the sample
        /// after the last one. The music is quieter there.
        lights: Vec<(u32, u32)>,
    },
}

/// The speech of a cue that the browser speaks.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct SpokenCue {
    /// The places of its speech in the chapter, in order: a picture that needs more time parts it. None when nobody speaks it.
    pub pieces: Vec<SpeechPiece>,
    /// The samples of silence between two sentences.
    pub gap: u32,
    /// The loudness of its speech, in LUFS: the level of the music under it comes from it. -70 for less.
    pub loudness: f64,
    /// The typical level of the mids of its speech over its loudness, in decibels: the mids of the music come from it. -60 for
    /// less.
    pub mids: f64,
    /// The typical level of the highs of its speech over its loudness, in decibels: the highs of the music come from it. -60 for
    /// less.
    pub highs: f64,
    /// Its sentences.
    pub sentences: Vec<SpeechSentence>,
}

/// A piece of the speech of a cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SpeechPiece {
    /// Its first sample in the speech of the cue.
    pub from: u32,
    /// The sample of the chapter where it goes.
    pub at: u32,
    /// The number of its samples.
    pub samples: u32,
}

/// What the voice of the browser speaks for a sentence, and how long.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SpeechSentence {
    /// The number of the samples of its speech, with the silence at its start and its end.
    pub samples: u32,
    /// The first sample of its sound in the audio that the model makes of `tokens` and `frames`, and the sample after its
    /// last one, at the rate of the video. The speech is this sound with 0.15 seconds before it and 0.2 seconds
    /// after it.
    pub sound: (u32, u32),
    /// The number of each sound and mark in the table of the voice.
    pub tokens: Vec<u32>,
    /// The length of each of them, in frames of the voice.
    pub frames: Vec<u32>,
    /// The words and the marks that the voice reads, with a space between them.
    pub text: String,
    /// For each of `tokens`, the number of its word or mark in `text`, from 1, or 0 for none.
    pub words: Vec<u32>,
}

/// A paragraph of a chapter. Its times are seconds of the scene of the chapter.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ParagraphTimes {
    /// Its text.
    pub text: String,
    /// The time that shows its complete picture: the article and its slide have it.
    pub still_seconds: f64,
    /// The start of the paragraph, and its end.
    pub window_seconds: (f64, f64),
    /// The notes of its `show` items: the text of its picture.
    pub alt: String,
    /// Whether it has an `embed`.
    pub embed: bool,
    /// The second of `slideTexts` that has its text.
    pub text_seconds: f64,
}

/// A sample from the start of the video. A place in the sound of a chapter counts from the start of the chapter:
/// [`VideoSample::in_chapter`] gives it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct VideoSample(u32);

impl VideoSample {
    /// The sample `sample` of the video.
    pub fn new(sample: u32) -> VideoSample {
        VideoSample(sample)
    }

    /// The same sample from the start of a chapter, which starts at the sample `start` of the video.
    pub fn in_chapter(self, start: u32) -> u32 {
        self.0 - start
    }
}

/// The time of a cue: that of its speech.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CueTimes {
    /// Its first sample.
    pub start: VideoSample,
    /// The sample after its last one.
    pub end: VideoSample,
    /// The number of its sentences: 0 when nobody speaks it.
    pub sentences: u32,
}

/// A clip of an `embed`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ClipTimes {
    /// The path of its file in the project, for a message.
    pub path: String,
    /// The name of its file in [`MIX_FOLDER`].
    pub file: String,
    /// The name of the file of the picture of a sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub image: Option<String>,
    /// What it is.
    pub kind: ClipKind,
    /// Its first sample.
    pub start: VideoSample,
    /// The sample after its last one.
    pub end: VideoSample,
}

/// A caption block.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CaptionTimes {
    /// Its first sample.
    pub start: VideoSample,
    /// The sample after its last one.
    pub end: VideoSample,
    /// Its one or two lines.
    pub lines: Vec<String>,
    /// Its words.
    pub words: Vec<CaptionWordTimes>,
    /// What the player draws it from: the numbers that `aula-caption` writes and reads.
    pub shape: Vec<i32>,
}

/// A word of a caption block.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CaptionWordTimes {
    /// Its text.
    pub text: String,
    /// The sample where its speech starts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub start: Option<VideoSample>,
}

/// What a clip is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ClipKind {
    /// A video.
    Video,
    /// A sound.
    Sound,
}

/// The file of the [`BuildJson`], in the folder that `aula build-cloud` writes. That folder has nothing else than this file
/// and the three folders below.
pub const BUILD_JSON: &str = "build.json";
/// The folder of what the videos say and show: a [`SnapshotVideo`] for each file. The name of a file is the SHA-256 of its
/// bytes ([`file_name`]), as in the two other folders.
pub const TEXTS: &str = "texts";
/// The folder of what plays the videos: a [`PlayFile`] for each file.
pub const PLAYS: &str = "plays";
/// The folder of the files that a viewer loads: those of [`MIX_FOLDER`]. The project chooses the bytes of a clip, so a
/// server reads no JSON from this folder.
pub const FILES: &str = "files";

/// The kinds of the clips and the pictures that a video can have on a server, by the extension of the name, each with its
/// `Content-Type`. The project chooses their bytes, and a site is on the origin of the app: a browser must run none of them.
const TYPES: [(&str, &str); 8] = [
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("svg", "image/svg+xml"),
    ("mp4", "video/mp4"),
    ("webm", "video/webm"),
    ("wav", "audio/wav"),
    ("mp3", "audio/mpeg"),
];

/// The `Content-Type` of the file `name` of a video on a server. `None`: a server does not take it. Only the player reads a
/// file with no extension: a sound, a scene, a picture of a scene or the times of a video.
pub fn file_type(name: &str) -> Option<&'static str> {
    let Some((_, extension)) = name.split_once('.') else {
        return Some("application/octet-stream");
    };
    TYPES.iter().find(|(known, _)| extension == *known).map(|(_, kind)| *kind)
}

/// What `aula build-cloud` made: the file [`BUILD_JSON`].
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildJson {
    /// The contract that the CLI follows: `CONTRACT`.
    pub contract: u64,
    /// The version of the aula CLI that wrote the file.
    pub aula: String,
    /// The warnings of the check. They do not stop a build.
    pub warnings: Vec<Finding>,
    /// Its result.
    #[serde(flatten)]
    pub end: BuildEnd,
}

/// The result of `aula build-cloud`.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "result", rename_all = "lowercase")]
pub enum BuildEnd {
    /// The project is wrong: the check found errors, or the speech server refused a sentence.
    Failed {
        /// The errors. One or more.
        errors: Vec<Finding>,
    },
    /// The speech server does not work. A person who runs the install can fix it.
    Stopped {
        /// The errors. One or more.
        errors: Vec<Finding>,
    },
    /// The files of the videos are in the folder.
    Built(BuiltSite),
}

/// The site of a build that passed.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuiltSite {
    /// The description of the project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub description: Option<String>,
    /// Each playlist, in order.
    pub playlists: Vec<BuildPlaylist>,
    /// Its videos, in order. It has one or more.
    pub videos: Vec<SiteVideo>,
}

/// A video of a site.
#[derive(Clone, Debug, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteVideo {
    /// Its `localId` in `aula.json`. The files of a build name it `id`.
    pub id: String,
    /// Its `linkId` in `aula.json`: the end of its link when it is published.
    pub link_id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub description: Option<String>,
    /// Its length with its first narrator.
    pub seconds: f64,
    /// Its first narrator.
    pub narrator: String,
    /// The ids of its prebuilt voices.
    pub voices: Vec<String>,
    /// The name of its picture in [`FILES`].
    pub picture: String,
    /// Its chapters, in order. The first one is the intro ([`INTRO`]).
    pub chapters: Vec<SiteChapter>,
    /// The name of what it says and shows, in [`TEXTS`]. When it is the same in two builds, the video did not change.
    pub text: String,
    /// The name of what plays it, in [`PLAYS`].
    pub play: String,
    /// The files of the project that it reaches through its imports, from the folder of `aula.json`, in the order of the
    /// paths. Each video has `package.json` and `package-lock.json`. Absent: the aula that built it does not write them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub files: Option<Vec<String>>,
    /// The hash of each of its settings that the site has no text of. Absent: the aula that built it does not write them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub settings: Option<SiteSettings>,
}

/// The hashes of the settings of a video. The same setting has the same hash in two builds.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SiteSettings {
    /// That of its music.
    pub music: String,
    /// That of its captions.
    pub captions: String,
}

/// A chapter of a video of a site.
#[derive(Clone, Debug, Deserialize, Serialize, TS)]
pub struct SiteChapter {
    /// Its id.
    pub id: String,
    /// Its heading.
    pub heading: String,
    /// Its start with the first narrator of the video, in seconds.
    pub start: f64,
}

/// What plays a video: a file of [`PLAYS`].
#[derive(Clone, Debug, Deserialize, Serialize, TS)]
pub struct PlayFile {
    /// When its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
    /// `player` of a [`Start`]. Only the player of the version of aula of the site reads it.
    #[ts(as = "PlayerVideo")]
    pub player: Value,
    /// Each file of the video by its name in [`FILES`].
    pub files: BTreeMap<String, StoredFile>,
}

/// A file that a viewer loads. Its name is the SHA-256 of its bytes, and the extension of a clip or of a PNG file.
#[derive(Clone, Debug, Deserialize, Serialize, TS)]
pub struct StoredFile {
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type` ([`file_type`]).
    #[serde(rename = "type")]
    pub kind: String,
}

/// An error or a warning of a build. The check gives each field that it knows. An error of another step of a host, for
/// example `npm ci`, has only `message`: the end of the output of that step.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// The `localId` of the video. `null`: it is of the project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
    /// The number of the chapter; the intro is 0. `null`: it is of the video or of the project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chapter_number: Option<u32>,
    /// What is wrong.
    pub message: String,
    /// How to correct it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
    /// The name of the rule. Each warning has one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
    /// The path of the file, from the root of the project. `null`: aula does not know the place.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// The line in `file`, from 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
}

impl Finding {
    /// A finding that has only a text.
    pub fn text(message: impl Into<String>) -> Self {
        Self { message: message.into(), ..Self::default() }
    }
}

impl From<Diagnostic> for Finding {
    fn from(problem: Diagnostic) -> Self {
        let Diagnostic { message, code, hint, chapter, location, .. } = problem;
        let (file, line) = location.map(|place| (place.file, place.line)).unzip();
        Self { video: None, chapter_number: chapter, message, fix: hint, rule: code, file, line }
    }
}

/// `<video>, chapter <n> (<file>:<line>) [<rule>]: <message>`, with the parts that it has, then the fix on a line of its
/// own.
impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let Self { video, chapter_number, message, fix, rule, file, line } = self;
        let mut place = Vec::new();
        if let Some(video) = video {
            let chapter = chapter_number.map(|chapter| format!(", chapter {chapter}"));
            place.push(format!("{video}{}", chapter.unwrap_or_default()));
        }
        if let Some(file) = file {
            let at = line.map_or_else(|| file.clone(), |line| format!("{file}:{line}"));
            place.push(if video.is_some() { format!("({at})") } else { at });
        }
        place.extend(rule.as_ref().map(|rule| format!("[{rule}]")));
        if !place.is_empty() {
            write!(f, "{}: ", place.join(" "))?;
        }
        f.write_str(message)?;
        fix.as_ref().map_or(Ok(()), |fix| write!(f, "\n  fix: {fix}"))
    }
}

/// A playlist of a site.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BuildPlaylist {
    /// Its id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// What it is about.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub description: Option<String>,
    /// The ids of its videos, in order.
    pub videos: Vec<String>,
}

/// The exact sounds of one word of a sentence.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WordSounds {
    /// The place of the word in the text, from 1. The words are the parts between the spaces.
    pub word: u32,
    /// All its sounds, in the International Phonetic Alphabet. A space is between two spoken words.
    pub sounds: String,
}

/// A language that aula has: of the text and the narration of a project (the required `language` of its `aula.json`), and of the
/// controls of the player. The JSON has its tag (BCP 47).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum NarrationLanguage {
    /// English: British and American English.
    En,
    /// Brazilian Portuguese.
    #[serde(rename = "pt-BR")]
    PtBr,
    /// Spanish.
    Es,
}

impl NarrationLanguage {
    /// Each language.
    pub const ALL: [Self; 3] = [Self::En, Self::PtBr, Self::Es];

    /// Its tag, as the JSON has it: `en`, `pt-BR` or `es`.
    pub const fn tag(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::PtBr => "pt-BR",
            Self::Es => "es",
        }
    }
}

/// What a video says and shows: a file of [`TEXTS`]. The diff of two of them is what a change does.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotVideo {
    /// Its `localId` in `aula.json`. The files of a build name it `id`.
    pub id: String,
    /// Its title.
    pub title: String,
    /// The hash of what is not in a chapter: its thumbnail and its settings.
    pub head: String,
    /// Each chapter. The first one is the intro ([`INTRO`]).
    pub chapters: Vec<SnapshotChapter>,
}

/// What a chapter says and shows.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SnapshotChapter {
    /// Its id.
    pub id: String,
    /// Its heading.
    pub heading: String,
    /// The hash of all that it says and shows.
    pub fingerprint: String,
    /// The hash of what it shows. With the default card, it does not have the number and the heading of the chapter.
    pub picture: String,
    /// What it says and shows, in order.
    pub items: Vec<SnapshotItem>,
}

/// An item of what a chapter says and shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SnapshotItem {
    /// What it is.
    pub kind: ItemKind,
    /// Its text.
    pub text: String,
}

/// What an item of a chapter is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum ItemKind {
    /// The start of a paragraph.
    Paragraph,
    /// A `say`.
    Say,
    /// A move with its function.
    Show,
    /// An open move: a `show` with no function.
    Open,
    /// An `embed`: a prepared clip between says.
    Embed,
}

/// What a player knows of a video before it loads a file: the `player` of a [`PlayFile`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PlayerVideo {
    /// Its `localId`.
    pub local_id: String,
    /// Its title.
    pub title: String,
    /// The language of its text and of its narration.
    pub language: NarrationLanguage,
    /// The id of the initial narrator. It is one of `voices`.
    pub narrator: String,
    /// Its voices, in the order of the dialog of the voices: the player offers only these. In a site whose sentences the
    /// browser speaks, it is the voice of the browser.
    pub voices: Vec<PlayerVoice>,
    /// The scene of its thumbnail, with one frame: the player paints it before the first play.
    pub thumbnail: SavedScene,
    /// The name of the file of its times ([`VideoTimes`]) by each of its voices.
    pub times: BTreeMap<String, String>,
}

/// The facts of a voice. A speech server gives them, a build keeps them, and a player shows them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PlayerVoice {
    /// Its id: `<family>/<speaker>`.
    pub id: String,
    /// Its name.
    pub name: String,
    /// The locale of its speech (BCP 47).
    pub locale: String,
    /// Its gender.
    pub gender: Gender,
    /// One line about it.
    pub description: String,
    /// Its version, any text. With another text, all the speech of the voice is made again. In a build, it is that of the
    /// voice that made the sounds.
    pub version: String,
    /// Who speaks it, for a person: `aula`, or the name of its speech server in the settings of aula-cloud. None: its speech
    /// server gives no name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub provider: Option<String>,
}

/// The answer of a speech server to `GET /voices` ([the contract]).
///
/// [the contract]: ../../docs/contracts/speech-server.md
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ServerVoices {
    /// The voices that it speaks.
    pub voices: Vec<ServerVoice>,
}

/// A voice of a speech server. Its id never starts with `aula/`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerVoice {
    /// What a build keeps of it.
    #[serde(flatten)]
    pub voice: PlayerVoice,
    /// The estimated price of one minute of its sound. The server calculates it.
    pub dollars_per_minute: Dollars,
}

/// The body of `POST /speech` of a speech server: one sentence.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SpeechRequest {
    /// The id of the voice.
    pub voice: String,
    /// The sentence.
    pub text: String,
    /// The words of `text` that must have exact sounds.
    #[serde(default, deserialize_with = "or_empty")]
    pub ipa: Vec<WordSounds>,
}

/// A list. `null` is a list with nothing.
fn or_empty<'de, D: Deserializer<'de>, T: Deserialize<'de>>(field: D) -> Result<Vec<T>, D::Error> {
    Ok(Option::deserialize(field)?.unwrap_or_default())
}

/// The gender of a voice.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Gender {
    /// Female.
    Female,
    /// Male.
    Male,
}

/// All that a player needs to start: the element [`START_ID`] of the page that a host shows. The player asks the host for
/// no list. Its first request is for a file of the video.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Start {
    /// The origin of the host. The player sends its messages ([`PlayerMessage`]) only to it.
    pub app: String,
    /// The URL of the folder of the files of the video: the name of a file comes after it. It is absolute, and it ends with
    /// `/`.
    pub files: String,
    /// The language of the controls of the player: that of the person who watches. It changes nothing of the video.
    pub language: NarrationLanguage,
    /// The video: `player` of its [`PlayFile`]. The host does not read it.
    #[ts(as = "PlayerVideo")]
    pub player: Value,
    /// What a person can write on the video. The player shows the write button for it, and says where the video pauses.
    /// None: it does neither. Only the lite player reads it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub takes: Option<Writing>,
    /// True: the player fills its frame. Else it has the layout of a page, with a margin around it. Only the lite player
    /// reads it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub fills: Option<bool>,
    /// The URL of the page of the full video, on the embed page: the aula button opens it. Only the lite player reads it. With
    /// none, the button asks the card to open its page ([`PlayerMessage::AulaOpen`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub page: Option<String>,
    /// The id of each chapter, in order, on the embed page: the page of another site can choose one
    /// ([`PageMessage::AulaChapter`]). Only the lite player reads it. With none, no page can.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub chapters: Option<Vec<String>>,
}

/// What a person writes on a video with the write button of the player.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Writing {
    /// An issue: it asks for a change of a published video.
    Issue,
    /// A comment on a draft.
    Comment,
}

/// A message of a player to the page that shows it in a frame.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum PlayerMessage {
    /// The page of the player runs: the browser did not refuse the frame. The script of the host in that page sends it
    /// ([`STARTED_SCRIPT`]), before the player loads a script or the video.
    AulaStarted,
    /// A file of the player or of the video did not load.
    AulaFileMissing {
        /// The name of the file, with no folder: its URL can have a token.
        file: String,
    },
    /// A person pressed the write button. The player stopped and left full screen.
    AulaWrite {
        /// The paragraph of the position: the last one that starts at or before it. Before the first paragraph of the
        /// video, it is the first one.
        at: Paragraph,
    },
    /// The video paused. Only the lite player sends it.
    AulaPaused {
        /// The paragraph of the position, as in `AulaWrite`.
        at: Paragraph,
    },
    /// The player has this voice now. It sends this when a video opens, and when the person changes the voice.
    AulaNarrator {
        /// The id of a prebuilt voice.
        narrator: String,
    },
    /// The player shows this view now. It sends this when it opens, and when the person changes the view. Only the full player
    /// sends it.
    AulaView {
        /// The view.
        view: ShownView,
    },
    /// A person opened another video of the last `AulaPlaylist`: the player shows it now, in the same document. Only the full
    /// player sends it.
    AulaVideo {
        /// The `localId` of the video.
        #[serde(rename = "localId")]
        local_id: String,
    },
    /// A person pressed the aula button in a card: the card opens the page of the full video. Only the lite player sends it.
    AulaOpen,
}

/// What the full player shows of a video: one tab of its views.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum ShownView {
    /// The picture, with the chapters or the transcript.
    Video,
    /// The text with a picture for each chapter.
    Article,
    /// The slides.
    Slides,
    /// The text as Markdown.
    Markdown,
}

/// The place of a paragraph of narration in a video.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    /// The number of its chapter. The intro is 0.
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
        /// The mode of the page.
        mode: PageMode,
    },
    /// Move to the start of a paragraph. The player does not start and does not stop.
    AulaGo {
        /// The paragraph.
        at: Paragraph,
    },
    /// The page of another site moves the video of its embed to the start of a chapter. The player does not start and does not stop.
    /// It ignores a chapter that the video does not have.
    AulaChapter {
        /// The id of the chapter. With it, the player does not read the number.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        chapter: Option<String>,
        /// The number of the chapter. The intro is 0.
        #[serde(default, rename = "chapterNumber", skip_serializing_if = "Option::is_none")]
        #[ts(optional = nullable)]
        chapter_number: Option<u32>,
    },
    /// A person can write on the video: the player shows the write button. Without this message, it has none.
    AulaTakes {
        /// What the person writes.
        what: Writing,
    },
    /// The playlist of the video, and what comes after the video. Without this message, the player shows no other video.
    AulaPlaylist {
        /// The playlist.
        playlist: VideoPlaylist<ListedVideo>,
    },
}

/// The player of a version of aula: `aula player` writes it as [`PLAYER_LIST`], next to the files.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlayerList {
    /// The path of the page of the full player.
    pub full: String,
    /// The path of the page of the lite player.
    pub lite: String,
    /// The path of each file, the two pages too.
    pub files: Vec<String>,
}

#[cfg(test)]
mod tests;
