//! What a check takes and gives.

use aula_contract::{CaptionColors, CaptionSize, ItemKind, NarrationLanguage};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::script::Cue;
use aula_narration::unclear::{UnclearKind, UnclearWord};
use aula_stage::{ChapterText, Narration};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What the passes of one chapter gave.
#[derive(Clone, Debug, Default, Deserialize, TS)]
pub struct ChapterFindings {
    /// The read of its text, or why it did not load.
    #[ts(type = "Array<Diagnostic>")]
    pub read: Vec<Diagnostic>,
    /// The rules of its text.
    #[ts(type = "Array<Diagnostic>")]
    pub rules: Vec<Diagnostic>,
    /// Its order pass, which takes the place of `read` when it ran.
    #[ts(optional = nullable, type = "Array<Diagnostic> | null")]
    pub order: Option<Vec<Diagnostic>>,
    /// Its timed run.
    #[ts(type = "Array<Diagnostic>")]
    pub timing: Vec<Diagnostic>,
    /// A `cue-no-spoken` for each of its cues with no spoken words.
    #[ts(type = "Array<Diagnostic>")]
    pub unspoken: Vec<Diagnostic>,
}

/// The part of the timeline of a drawn chapter that the check reads.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckedTimeline {
    /// The samples of the chapter in one second.
    pub sample_rate: f64,
    /// The samples of the chapter.
    pub samples: u32,
    /// The frames of its scene.
    pub frames: u32,
    /// The narration on the clock of the picture.
    #[ts(type = "Narration")]
    pub narration: Narration,
    /// The frame where each move started, in order.
    pub moves: Vec<u32>,
}

/// One chapter of a check, as its runs give it.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckedChapter {
    /// The name of the chapter.
    pub name: String,
    /// Its text: none when it did not load. Its open moves are counted.
    #[ts(optional = nullable, type = "WrittenChapter | null")]
    pub text: Option<ChapterText>,
    /// Its ambient motion.
    pub ambient_motion: String,
    /// What its passes gave.
    pub findings: ChapterFindings,
    /// The timeline of its timed run, or none.
    #[ts(optional = nullable)]
    pub timeline: Option<CheckedTimeline>,
    /// The pace of its timed run, or none.
    #[ts(optional = nullable)]
    pub pace: Option<Pace>,
}

/// A target of a check: a chapter, whole, or only one of its paragraphs.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct CheckTarget {
    /// The index of the chapter in the list of the checked chapters.
    pub chapter: u32,
    /// The line of a `<chapter>:<line>` target.
    #[ts(optional = nullable)]
    pub line: Option<u32>,
    /// The paragraph (from 1) that holds `line`.
    #[ts(optional = nullable)]
    pub cue: Option<u32>,
}

/// What a check is of.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckOptions {
    /// The id of the video.
    pub name: String,
    /// Its title.
    pub title: String,
    /// Its storyboard text.
    pub storyboard: String,
    /// The voice that the model names.
    pub voice: String,
    /// The findings of the video: its fonts, lexicon, title and lazy parts.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// What the passes of the title card gave. They are findings of the video too.
    pub title_card: ChapterFindings,
    /// The timeline of the title card: none when it is not timed.
    #[ts(optional = nullable)]
    pub title_timeline: Option<CheckedTimeline>,
    /// The targets.
    pub targets: Vec<CheckTarget>,
    /// The narration script, the title card first.
    pub script: Vec<Vec<Cue>>,
    /// The chapters of the script that are checked: all when none.
    #[ts(optional = nullable)]
    pub scope: Option<Vec<u32>>,
    /// The words of each cue whose reading is not clear.
    pub unclear: Vec<Vec<Vec<UnclearWord>>>,
    /// Makes each warning an error, in the counts too.
    pub warnings_are_errors: bool,
    /// Adds the error `show-open-move` for each open move (`aula export`: a video has no hold for a move that is not
    /// written).
    pub open_moves_are_errors: bool,
}

/// The model of a check, as `aula timeline --json` prints it. `findings` and `notes` are those that no chapter owns.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckedVideo {
    /// The id of the video.
    pub name: String,
    /// Its title.
    pub title: String,
    /// Its storyboard text.
    pub storyboard: String,
    /// The voice.
    pub voice: String,
    /// The number of errors.
    pub errors: u32,
    /// The number of warnings.
    pub warnings: u32,
    /// The number of open moves.
    pub open_moves: u32,
    /// The findings of the video.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// The notes of the video.
    pub notes: Vec<WordNote>,
    /// The chapters of the targets.
    pub chapters: Vec<ChapterCheck>,
    /// The pace of the video.
    pub video: Option<Pace>,
    /// Its length: none when the check does not time each chapter.
    pub length: Option<VideoLength>,
}

/// The length of a video in seconds, and that of its title card.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VideoLength {
    /// The seconds of the video, with its title card.
    pub seconds: f64,
    /// The seconds of the title card.
    pub title_card: f64,
}

/// A chapter of the model, with the findings and the notes that no item owns.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChapterCheck {
    /// The name of the chapter.
    pub name: String,
    /// Its heading.
    pub heading: String,
    /// Its file.
    pub file: String,
    /// Its metaphor.
    pub metaphor: String,
    /// Its ambient motion.
    pub ambient_motion: String,
    /// Its start in the video in seconds: none when the check does not time each chapter.
    pub start: Option<f64>,
    /// Its length in seconds.
    pub seconds: Option<f64>,
    /// Its findings.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// Its notes.
    pub notes: Vec<WordNote>,
    /// Its items.
    pub items: Vec<CheckedItem>,
    /// Its pace.
    pub pace: Option<Pace>,
    /// The line of a `<chapter>:<line>` target, which has only the items of its paragraph.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub line: Option<u32>,
}

/// An item of a chapter, with the findings and the notes that it owns.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct CheckedItem {
    /// What it is.
    pub kind: ItemKind,
    /// Its line.
    pub line: u32,
    /// Its column.
    pub col: u32,
    /// Its second in the chapter.
    pub seconds: Option<f64>,
    /// The words of a `say`, or the note of a move or an `embed`.
    pub text: String,
    /// The timing of a move, as written.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub timing: Option<String>,
    /// The notes of a paragraph: the key and the values of each.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub notes: Option<Vec<(String, Vec<String>)>>,
    /// The clip of an `embed`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub clip: Option<ItemClip>,
    /// The name of its still in `aula preview`: `L0131` for a move, `E0020` for an `embed`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub still: Option<String>,
    /// Its findings.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
    /// The notes of its words.
    pub unclear: Vec<WordNote>,
}

/// The clip of an `embed`.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ItemClip {
    /// Its file, as written.
    pub path: String,
    /// Its length (`2.0 s`).
    pub length: String,
}

/// A word whose reading is not clear.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct WordNote {
    /// The word.
    pub word: String,
    /// Why it is not clear.
    pub kind: UnclearKind,
    /// The reading that aula gives it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub reading: Option<String>,
    /// How many times the narration has it.
    pub uses: u32,
    /// Its first use (`file:line`): none for the title.
    pub place: Option<String>,
}

/// The pace of a chapter or of a video, with the numbers that come from the others.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Pace {
    /// The length in seconds.
    pub seconds: f64,
    /// The words that the narrator spoke.
    pub words: u32,
    /// The words of one minute.
    pub words_a_minute: f64,
    /// The seconds of silence.
    pub silence: f64,
    /// The share of the silence in the length.
    pub silence_share: f64,
    /// The paragraph that speaks the most words.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub longest_paragraph: Option<PaceParagraph>,
    /// The longest silence.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub longest_silence: Option<PaceStretch>,
    /// The longest time with no move start.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub longest_still: Option<PaceStretch>,
    /// The number of shots.
    pub shots: u32,
    /// The seconds of all the shots.
    pub shot_seconds: f64,
    /// The mean length of a shot.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub mean_shot: Option<f64>,
    /// The number of waits of the narration for a move.
    pub waits: u32,
    /// The seconds of these waits.
    pub wait_seconds: f64,
}

/// The paragraph that speaks the most words.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct PaceParagraph {
    /// Its words.
    pub words: u32,
    /// Its seconds.
    pub seconds: f64,
    /// Its place.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable, type = "Location | null")]
    pub place: Option<Location>,
}

/// A stretch of a chapter.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct PaceStretch {
    /// Its length in seconds.
    pub seconds: f64,
    /// Its start in the chapter, in seconds.
    pub at: f64,
    /// The item where it starts.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable, type = "Location | null")]
    pub place: Option<Location>,
}

impl From<&aula_stage::Pace> for Pace {
    fn from(pace: &aula_stage::Pace) -> Self {
        let stretch = |s: &aula_stage::pace::Stretch| PaceStretch {
            seconds: s.seconds,
            at: s.at,
            place: s.place.clone(),
        };
        Self {
            seconds: pace.seconds,
            words: pace.words as u32,
            words_a_minute: pace.words_a_minute(),
            silence: pace.silence,
            silence_share: pace.silence_share(),
            longest_paragraph: pace.longest_paragraph.as_ref().map(|p| PaceParagraph {
                words: p.words as u32,
                seconds: p.seconds,
                place: p.place.clone(),
            }),
            longest_silence: pace.longest_silence.as_ref().map(stretch),
            longest_still: pace.longest_still.as_ref().map(stretch),
            shots: pace.shots as u32,
            shot_seconds: pace.shot_seconds,
            mean_shot: pace.mean_shot(),
            waits: pace.waits as u32,
            wait_seconds: pace.wait_seconds,
        }
    }
}

impl From<&Pace> for aula_stage::Pace {
    fn from(pace: &Pace) -> Self {
        let stretch = |s: &PaceStretch| aula_stage::pace::Stretch {
            seconds: s.seconds,
            at: s.at,
            place: s.place.clone(),
        };
        Self {
            seconds: pace.seconds,
            words: pace.words as usize,
            silence: pace.silence,
            longest_paragraph: pace.longest_paragraph.as_ref().map(|p| {
                aula_stage::pace::Paragraph {
                    words: p.words as usize,
                    seconds: p.seconds,
                    place: p.place.clone(),
                }
            }),
            longest_silence: pace.longest_silence.as_ref().map(stretch),
            longest_still: pace.longest_still.as_ref().map(stretch),
            shots: pace.shots as usize,
            shot_seconds: pace.shot_seconds,
            waits: pace.waits as usize,
            wait_seconds: pace.wait_seconds,
        }
    }
}

/// The outcome of one video of a check run.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(tag = "outcome", rename_all = "lowercase")]
pub enum VideoOutcome {
    /// Its check ended.
    Checked {
        /// Its model.
        model: Box<CheckedVideo>,
    },
    /// An error stopped its check.
    Failed {
        /// The id of the video.
        name: String,
        /// The error.
        #[ts(type = "Array<Diagnostic>")]
        findings: Vec<Diagnostic>,
    },
}

/// A check of videos.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CheckRun {
    /// The name of the project.
    pub label: String,
    /// The outcome of each video, in the order of the project.
    pub videos: Vec<VideoOutcome>,
    /// The findings of the checks of the whole project.
    #[ts(type = "Array<Diagnostic>")]
    pub playlist: Vec<Diagnostic>,
    /// Gives one JSON object for each result.
    pub json: bool,
    /// Makes each warning of `playlist` and of a failed video an error.
    pub warnings_are_errors: bool,
    /// True for the check of a plain `aula build`, which has no `next:` line.
    pub site: bool,
}

/// The end of a command.
#[derive(Clone, Debug, Serialize, TS)]
pub struct CheckEnd {
    /// The lines that it prints.
    pub lines: Vec<String>,
    /// Whether it found no error.
    pub ok: bool,
}

/// What a preview checked before its end.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewCheck {
    /// The id of the video.
    pub name: String,
    /// The findings of the video.
    #[ts(type = "Array<Diagnostic>")]
    pub video: Vec<Diagnostic>,
    /// Its checked chapters, in any order.
    pub chapters: Vec<PreviewChapter>,
}

/// One checked chapter of a preview.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewChapter {
    /// The index of the chapter: 0 is the title card.
    pub index: u32,
    /// The chapter.
    pub chapter: CheckedChapter,
}

/// The findings of the drawing of one chapter of a preview.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PreviewTiming {
    /// The index of the chapter: 0 is the title card.
    pub chapter: u32,
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub findings: Vec<Diagnostic>,
}

/// One checked video of a snapshot. Its bytes are a [`SnapshotBytes`].
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotVideo {
    /// Its model.
    pub checked: CheckedVideo,
    /// The text of its first paragraph.
    pub description: Option<String>,
    /// Its initial narrator.
    pub narrator: String,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// Its notice.
    pub notice: Option<String>,
    /// The captions of its theme.
    pub captions: SnapshotCaptions,
    /// Its music.
    pub music: Option<SnapshotMusic>,
    /// The narration script of its title card.
    pub title_script: Vec<Cue>,
    /// What each chapter of `checked` says and plays.
    pub chapters: Vec<SnapshotChapter>,
}

/// The captions of a theme (`theme.captions`).
#[derive(Clone, Debug, Deserialize, TS)]
pub struct SnapshotCaptions {
    /// Whether they are on.
    pub on: bool,
    /// Their size.
    pub size: CaptionSize,
    /// Their colours.
    pub colors: CaptionColors,
}

/// The music of a video.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct SnapshotMusic {
    /// The track of its bed.
    pub track: String,
    /// The seed that picks its takes.
    pub seed: String,
}

/// One chapter of a snapshot, besides its checked items.
#[derive(Clone, Debug, Default, Deserialize, TS)]
pub struct SnapshotChapter {
    /// Its narration script.
    pub script: Vec<Cue>,
    /// Its clips.
    pub clips: Vec<SnapshotClip>,
}

/// The place of a clip in its chapter.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct SnapshotClip {
    /// Its file, as written.
    pub path: String,
    /// The picture of a sound.
    #[ts(optional = nullable)]
    pub image: Option<String>,
    /// The sample of the chapter where it starts.
    pub at: u32,
    /// The samples that it covers.
    pub samples: u32,
}

/// The bytes of a video of a snapshot.
#[derive(Clone, Debug)]
pub struct SnapshotBytes {
    /// The scene of its title card.
    pub title_card: Vec<u8>,
    /// The scene of its thumbnail.
    pub thumbnail: Vec<u8>,
    /// The bytes of each chapter.
    pub chapters: Vec<ChapterBytes>,
}

/// The bytes of a chapter of a snapshot.
#[derive(Clone, Debug, Default)]
pub struct ChapterBytes {
    /// Its scene.
    pub scene: Vec<u8>,
    /// Each file that it shows: the pictures and the clips.
    pub files: Vec<Vec<u8>>,
}
