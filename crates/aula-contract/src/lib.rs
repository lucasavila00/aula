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
//! | `BuildMetadata`, with its `Snapshot` | `aula build --for-server` | The host |
//! | `MissingSpeech` | The host | `aula narrate` |
//! | `SiteMix` | `aula mix` | The host. Its `player` is for the player of the same release |
//! | `VideoTimes`, next to the scenes of a video | `aula mix` or `aula build` | The player of the same release |
//! | `Start` | The host, in the page of the player | The player |
//! | `PlayerMessage` | The player in a frame | The page of the host |
//! | `PageMessage` | The page of the host | The player in a frame |
//! | `PlayerList` | `aula player` | The host |
//! | `aula_json::AulaJson` | The author of a project | The CLI and the host |
//!
//! # Change a record
//!
//! 1. Change the type here.
//! 2. Run `pnpm install`. `cargo check` and `pnpm check:static` then give an error for each place that does
//!    not agree with the change.
//! 3. If the behaviour changes, correct `docs/contracts/build-play.md`. It does not copy the types.

pub mod aula_json;

use std::collections::{BTreeMap, HashSet};
use std::fmt;
use std::io::{self, Read};

use aula_diagnostic::Diagnostic;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest as _, Sha256};
use ts_rs::TS;

/// The number of the contract of a build: it is in `BuildMetadata`. A host accepts only its own number.
/// What a player and its host exchange has no number.
///
/// It is 1 until aula v1: before it, a format changes in place ([ADR 27]).
///
/// [ADR 27]: ../../docs/adr/27-cloud-reset-before-v1.md
pub const CONTRACT: u64 = 1;
/// The command that installs and updates aula in a project.
pub const INSTALL_COMMAND: &str = "npx -y @beff/aula-cli@latest install";
/// The file that `aula build --for-server` writes: a [`BuildMetadata`].
pub const BUILD_FILE: &str = "aula-build.json";
/// The id of the element with the [`Start`] of a player, in the page that a host shows.
pub const START_ID: &str = "aula-start";
/// The folder of the player in a site. A path in it is of the player, and no path of a video is in it.
pub const PLAYER_FOLDER: &str = "aula-npm/";
/// The file of the [`PlayerList`], in the folder that `aula player` writes.
pub const PLAYER_LIST: &str = "player.json";
/// The folder of the speech in a store: in a host, and in the cache of the CLI. A file is the speech of a sentence,
/// with the name [`speech_hash`]. No page reads it.
pub const SPEECH_FOLDER: &str = "aula-speech/";
/// The folder of the files of the videos, which `aula mix` and `aula build` write, in a site and in a host. The name of a file is the SHA-256 of
/// its bytes, in lowercase hex ([`file_name`]). A clip and a PNG file have their extension after it, because a file host
/// gives the type of a file by its extension. A file is one of these:
///
/// - The final sound of a chapter by a prebuilt voice: the speech and the music, mono, 24,000 samples a second, as Opus packets of 20 ms and
///   240 bytes, with no header. When the music goes on in the next chapter, the sound is 2 seconds longer than the
///   chapter.
/// - The scene of a chapter, of the texts of its slides, or of a thumbnail, with gzip. Only the sampler of the same
///   build of aula reads it. It has the SHA-256 of each of its pictures, and not their bytes.
/// - A picture of a scene: the bytes of the file of the project.
/// - A clip of an `embed`, or the picture of its sound: a copy of the file of the project, as `<hash>.<extension>`.
/// - The PNG file of a thumbnail, `<hash>.png`: the picture of the video in a list. The player paints the scene.
/// - The times of a video by a voice ([`VideoTimes`]).
pub const MIX_FOLDER: &str = "aula-mix/";
/// The file with the [`ServerVoices`] of the videos, in the folder of the speech that `aula mix` reads.
pub const VOICES_FILE: &str = "voices.json";
/// The file of the [`SiteMix`], in the folder that `aula mix` writes. Each other file there is one of [`MIX_FOLDER`].
pub const MIX_FILE: &str = "mix.json";
/// The file of the data `player` of a video ([`PlayerVideo`]), in the folder that `aula export-cloud` reads. Each other file there is
/// one of [`MIX_FOLDER`].
pub const VIDEO_FILE: &str = "video.json";
/// The first bytes of the stored speech of a sentence. After them:
///
/// 1. The length of the clock in bytes: 4 bytes, little-endian.
/// 2. The clock: a [`SpeechClock`] in JSON.
/// 3. The samples: mono, 24,000 a second, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is
///    multiplied by 32,767 and rounded. A reader divides by 32,767.
pub const SPEECH_START: &[u8; 8] = b"aulaspk1";

/// The clock of a stored speech ([`SPEECH_START`]).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpeechClock {
    /// The number of its samples.
    pub samples: u32,
    /// The sample where each word of its sentence starts: one for each of `SpokenSentence::words`.
    pub words: Vec<u32>,
}

impl SpeechClock {
    /// The clock at the start of the stored speech `file`. After it, `file` is at the samples.
    ///
    /// # Errors
    ///
    /// The file cannot be read, or it is not a stored speech.
    pub fn read(file: &mut impl Read) -> io::Result<Self> {
        let mut head = [0; 12];
        file.read_exact(&mut head)?;
        let size = head.strip_prefix(SPEECH_START).and_then(|size| size.try_into().ok());
        let size =
            size.ok_or_else(|| io::Error::other("the file is not the speech of a sentence"))?;
        let mut clock = Vec::new();
        file.take(u32::from_le_bytes(size).into()).read_to_end(&mut clock)?;
        Ok(serde_json::from_slice(&clock)?)
    }
}

/// The name of a file in [`MIX_FOLDER`] with no extension: the SHA-256 of `bytes`, in lowercase hex.
pub fn file_name(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// What `aula mix` made: the file [`MIX_FILE`].
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct SiteMix {
    /// Each video, by its id.
    pub videos: BTreeMap<String, VideoMix>,
}

/// What `aula mix` made of a video.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct VideoMix {
    /// The name of each file of the video in the folder, one time.
    pub files: Vec<String>,
    /// The name of the PNG file of its thumbnail, for the lists of videos. It is one of `files`.
    pub thumbnail: String,
    /// When its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
    /// What the player of this build reads of the video. A host keeps it and gives it back in the [`Start`]. It reads
    /// nothing of it.
    #[ts(as = "PlayerVideo")]
    pub player: Value,
}

/// When the parts of a video start with one voice, in seconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Starts {
    /// The start of each chapter. The title card is before the first one.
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
/// the scenes, the pictures, the sounds and the speech. A time is a sample from the start of the video. There are 24,000 samples in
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
    /// The outlines of the glyphs of the captions, each one time ("The shaped captions").
    pub outlines: Vec<i32>,
    /// The music under the sentences that the browser speaks. A video with no music has none, and a prebuilt voice has the
    /// music in the files of its sound.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub music: Option<VideoMusic>,
    /// Each chapter of the video, in order. The first one is the title card.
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

/// A file that aula loads from a host, as it is pinned.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PinnedFile {
    /// The base URL of its folder on the host. It ends with `/`.
    pub host: String,
    /// Its name on the host, with the hash of its content.
    pub name: String,
    /// The number of its bytes.
    pub bytes: u32,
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
    /// Its title.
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
    /// Its paragraphs. The title card has none.
    pub paragraphs: Vec<ParagraphTimes>,
    /// The scene of the texts of its slides. The title card has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub slide_texts: Option<SavedScene>,
    /// The speech of each cue: the title, or the heading and then each paragraph.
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
        /// The name of the file. After its pre-skip of 156 samples, it has the samples of the chapter, then `tail`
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
    /// The places of its speech in the chapter, in order: a picture that needs more time parts it.
    pub pieces: Vec<SpeechPiece>,
    /// The samples of silence between two sentences.
    pub gap: u32,
    /// The loudness of its speech, in LUFS: the level of the music under it comes from it. -70 for less.
    pub loudness: f64,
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
    /// last one. The speech is this sound with 0.15 seconds before it and 0.2 seconds after it.
    pub sound: (u32, u32),
    /// The number of each sound and mark in the table of the voice.
    pub tokens: Vec<u32>,
    /// The length of each of them, in frames of the voice.
    pub frames: Vec<u32>,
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

/// The speech of a cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CueTimes {
    /// Its first sample.
    pub start: VideoSample,
    /// The sample after its last one.
    pub end: VideoSample,
    /// The number of its sentences.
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
    /// What the player draws it from ("The shaped captions").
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

/// The metadata file of `aula build --for-server`: [`BUILD_FILE`].
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "result", rename_all = "lowercase")]
pub enum BuildMetadata {
    /// The check passed.
    Built(BuildBuilt),
    /// The check found errors.
    Failed(BuildFailed),
}

/// The metadata of a build that passed.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BuildBuilt {
    /// The contract that the CLI follows: `CONTRACT`.
    pub contract: u64,
    /// The version of the aula CLI that wrote the file.
    pub aula: String,
    /// The warnings of the check. They do not stop a build.
    pub warnings: Vec<Finding>,
    /// The time of each part.
    pub times: BuildTimes,
    /// What the site lists.
    pub site: BuildSite,
    /// Each video, in the order of the site. A host refuses a build with no video.
    pub videos: Vec<BuildVideo>,
    /// The narration language of the project.
    pub language: NarrationLanguage,
    /// The version of each prebuilt voice that is of aula, by its id. The speech server gives that of each other one
    /// ([`ServerVoice`]).
    pub versions: BTreeMap<String, String>,
    /// The cues of each video, in the order of the video.
    pub cues: Vec<BuildCue>,
    /// What each chapter says and shows.
    pub snapshot: Snapshot,
}

/// The metadata of a build that failed.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct BuildFailed {
    /// The contract that the CLI follows: `CONTRACT`.
    pub contract: u64,
    /// The version of the aula CLI that wrote the file.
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

/// An error or a warning of a build. The check gives each field that it knows. An error of another step of a host, for
/// example `npm ci`, has only `message`: the end of the output of that step.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// The id of the video. `null`: it is of the project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<String>,
    /// The number of the chapter; the title card is 0. `null`: it is of the video or of the project.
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

/// What a site lists.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BuildSite {
    /// What the root of the site is.
    pub root: BuildRoot,
    /// Each playlist, in order.
    pub playlists: Vec<BuildPlaylist>,
}

/// What the root of a site is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum BuildRoot {
    /// One video.
    Video,
    /// One playlist.
    Playlist,
    /// More playlists.
    Library,
}

/// A playlist of a site.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct BuildPlaylist {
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
    /// Its link id: `linkId` of its `AulaVideo`. `null`: it has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub link_id: Option<String>,
    /// Its title.
    pub title: String,
    /// The first paragraph of its description.
    pub description: Option<String>,
    /// The number of its chapters.
    pub chapters: u32,
    /// The id of its initial narrator. It is one of `prebuiltVoices`.
    pub narrator: String,
    /// The ids of its prebuilt voices: the host makes their speech.
    pub prebuilt_voices: Vec<String>,
}

/// A narration cue of a video: a title, a heading or a paragraph.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct BuildCue {
    /// The id of the video.
    pub video: String,
    /// The number of its chapter. The title card is 0. The first cue of a chapter is its heading.
    pub chapter_number: u32,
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
    /// `language` of the metadata.
    pub language: NarrationLanguage,
    /// The sentence.
    pub sentence: SpokenSentence,
    /// The version of the voice. Another text gives all the speech of the voice a new name, so it is made again.
    pub version: String,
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

impl MissingSpeech {
    /// `sentence` in `language` by `voice`. None when `versions` has no version of the voice.
    fn of(
        language: NarrationLanguage,
        versions: &BTreeMap<String, String>,
        voice: &str,
        sentence: &SpokenSentence,
    ) -> Option<Self> {
        let key = SpeechKey {
            language,
            sentence: sentence.clone(),
            version: versions.get(voice)?.clone(),
            voice: voice.to_owned(),
        };
        Some(Self { hash: speech_hash(&key), key })
    }
}

/// The speech that a site needs: each sentence of `cues` by each prebuilt voice of its video, one time for each
/// name. `prebuilt_voices` has the voices of each video by its id, and a cue is the id of its video and its
/// sentences.
///
/// The voices of a sentence are next to each other: the CLI keeps its last speeches, so it speaks a sentence
/// one time for a voice of aula and for the times of the others.
///
/// # Errors
///
/// A cue is of a video that is not there, or a voice has no version.
pub fn site_speech<'a>(
    language: NarrationLanguage,
    versions: &BTreeMap<String, String>,
    prebuilt_voices: &BTreeMap<&str, &[String]>,
    cues: impl IntoIterator<Item = (&'a str, &'a [SpokenSentence])>,
) -> Result<Vec<MissingSpeech>, String> {
    let (mut hashes, mut speech) = (HashSet::new(), Vec::new());
    for (video, sentences) in cues {
        let voices = prebuilt_voices.get(video).ok_or_else(|| format!("invalid cue of {video}"))?;
        for sentence in sentences {
            for voice in *voices {
                let one = MissingSpeech::of(language, versions, voice, sentence)
                    .ok_or_else(|| format!("the build has no version of {voice}"))?;
                if hashes.insert(one.hash.clone()) {
                    speech.push(one);
                }
            }
        }
    }
    Ok(speech)
}

/// The language of a narration: the required `language` of the `aula.json` of a project. The JSON has its tag
/// (BCP 47).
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
    pub(crate) const ALL: [Self; 3] = [Self::En, Self::PtBr, Self::Es];

    /// Its tag, as the JSON has it: `en`, `pt-BR` or `es`.
    pub const fn tag(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::PtBr => "pt-BR",
            Self::Es => "es",
        }
    }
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
    /// Its length in seconds.
    pub seconds: f64,
    /// What it says and shows, in order.
    pub items: Vec<SnapshotItem>,
}

/// An item of a chapter of a snapshot.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct SnapshotItem {
    /// What it is.
    pub kind: ItemKind,
    /// Its time in the chapter, in seconds.
    pub seconds: f64,
    /// Its text.
    pub text: String,
    /// The timing of a move: a share of its `say` (`25%`), or seconds (`3s`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub timing: Option<String>,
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

/// What a change does to a video, a chapter or a paragraph.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum ChangeState {
    /// It is the same in the two snapshots.
    Same,
    /// It is in the two snapshots, and it is not the same.
    Changed,
    /// It is only in the new snapshot.
    New,
    /// It is only in the old snapshot.
    Removed,
}

/// One span of a paragraph: the same words, or the words that one side has.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct ChangeSpan {
    /// The words, with their spaces.
    pub text: String,
    /// The side that has the words. `null`: the two sides have them.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub change: Option<SpanChange>,
}

/// The side that has the words of a span.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum SpanChange {
    /// Only the new side has them.
    Added,
    /// Only the old side has them.
    Removed,
}

/// What a player knows of a video before it loads a file: the `player` of a [`VideoMix`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PlayerVideo {
    /// Its id.
    pub id: String,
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

/// A voice of a video, as the dialog of the voices shows it.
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
pub struct ServerVoice {
    /// What a player shows of it.
    #[serde(flatten)]
    pub voice: PlayerVoice,
    /// Its version, any text. With another text, all the speech of the voice is made again.
    pub version: String,
}

/// The body of `POST /speech` of a speech server: one sentence.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SpeechRequest {
    /// The id of the voice.
    pub voice: String,
    /// The sentence.
    pub text: String,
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
    /// The video: `player` of its [`VideoMix`]. The host does not read it.
    #[ts(as = "PlayerVideo")]
    pub player: Value,
    /// True: the page takes a comment on the video. The player shows the comment button, and says where the video pauses.
    /// Only the lite player reads it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub comment: Option<bool>,
    /// True: the player fills its frame. Else it has the layout of a page, with a margin around it. Only the lite player
    /// reads it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub fills: Option<bool>,
}

/// A message of a player to the page that shows it in a frame.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum PlayerMessage {
    /// A file of the player or of the video did not load.
    AulaFileMissing {
        /// The name of the file, with no folder: its URL can have a token.
        file: String,
    },
    /// A person pressed the comment button. The player stopped and left full screen.
    AulaComment {
        /// The paragraph of the position: the last one that starts at or before it. Before the first paragraph of the
        /// video, it is the first one.
        at: Paragraph,
    },
    /// The video paused. Only the lite player sends it.
    AulaPaused {
        /// The paragraph of the position, as in `AulaComment`.
        at: Paragraph,
    },
    /// The player has this voice now. It sends this when a video opens, and when the person changes the voice.
    AulaNarrator {
        /// The id of a prebuilt voice.
        narrator: String,
    },
}

/// The place of a paragraph of narration in a video.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    /// The number of its chapter. The first is 1: the title card is 0, and it has no paragraph.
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
    /// The page takes a comment on the video: the player shows the comment button. Without this message, it has none.
    AulaTakesComment,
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
