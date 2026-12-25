//! What `aula check --json` and `aula timeline --json` print. serde writes it. Each `From` takes all the
//! fields of its WIT record by name: a new field that the JSON does not have is an error of the compiler.

use aula_contract::ItemKind;
use aula_diagnostic::{Diagnostic, Location};
use serde::Serialize;

use crate::bindings::aula::engine::types::{Diagnostic as WitDiagnostic, Note};
use crate::bindings::exports::aula::engine::engine as wit;
use crate::convert::{from_wit, place};

/// `aula check --json`: the counts, and all the findings and the notes of a video.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CheckJson {
    pub name: String,
    pub errors: u32,
    pub warnings: u32,
    pub open_moves: u32,
    pub findings: Vec<Diagnostic>,
    pub notes: Vec<WordNote>,
}

/// `aula timeline --json`: the model of a video. `findings` and `notes` are those that no chapter owns.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TimelineJson {
    name: String,
    title: String,
    storyboard: String,
    voice: String,
    errors: u32,
    warnings: u32,
    open_moves: u32,
    findings: Vec<Diagnostic>,
    notes: Vec<WordNote>,
    chapters: Vec<Chapter>,
    /// The pace of the video.
    video: Option<Pace>,
    length: Option<Length>,
}

/// The length of a video in seconds, and that of its title card.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Length {
    seconds: f64,
    title_card: f64,
}

/// A chapter, with the findings and the notes that no item owns.
#[derive(Serialize)]
struct Chapter {
    name: String,
    heading: String,
    file: String,
    metaphor: String,
    camera: String,
    start: Option<f64>,
    seconds: Option<f64>,
    findings: Vec<Diagnostic>,
    notes: Vec<WordNote>,
    items: Vec<Item>,
    pace: Option<Pace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    line: Option<u32>,
}

/// An item of a chapter.
#[derive(Serialize)]
struct Item {
    kind: ItemKind,
    line: u32,
    col: u32,
    seconds: Option<f64>,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    timing: Option<String>,
    /// The notes of a paragraph: the key and the values of each.
    #[serde(skip_serializing_if = "Option::is_none")]
    notes: Option<Vec<(String, Vec<String>)>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    clip: Option<Clip>,
    #[serde(skip_serializing_if = "Option::is_none")]
    still: Option<String>,
    findings: Vec<Diagnostic>,
    unclear: Vec<WordNote>,
}

/// The clip of an `embed`.
#[derive(Serialize)]
struct Clip {
    path: String,
    length: String,
}

/// A word whose reading is not clear.
#[derive(Serialize)]
pub(super) struct WordNote {
    word: String,
    kind: NoteKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    reading: Option<String>,
    uses: u32,
    place: Option<String>,
}

/// Why the reading of a word is not clear.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
enum NoteKind {
    Ambiguous,
    Unknown,
    Unsure,
    Unread,
}

/// The pace of a chapter or of a video.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Pace {
    seconds: f64,
    words: u32,
    words_a_minute: f64,
    silence: f64,
    silence_share: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    longest_paragraph: Option<Paragraph>,
    #[serde(skip_serializing_if = "Option::is_none")]
    longest_silence: Option<Stretch>,
    #[serde(skip_serializing_if = "Option::is_none")]
    longest_still: Option<Stretch>,
    shots: u32,
    shot_seconds: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    mean_shot: Option<f64>,
    waits: u32,
    wait_seconds: f64,
}

/// The paragraph that speaks the most words.
#[derive(Serialize)]
struct Paragraph {
    words: u32,
    seconds: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    place: Option<Location>,
}

/// A stretch of a chapter.
#[derive(Serialize)]
struct Stretch {
    seconds: f64,
    at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    place: Option<Location>,
}

/// Each of `list`, as the JSON has it.
fn each<A, B: From<A>>(list: Vec<A>) -> Vec<B> {
    list.into_iter().map(B::from).collect()
}

/// The findings of `list`, as the JSON has them.
pub(super) fn findings(list: Vec<WitDiagnostic>) -> Vec<Diagnostic> {
    list.into_iter().map(from_wit).collect()
}

impl From<wit::CheckedVideo> for TimelineJson {
    fn from(video: wit::CheckedVideo) -> Self {
        let wit::CheckedVideo {
            name,
            title,
            storyboard,
            voice,
            errors,
            warnings,
            open_moves,
            findings: found,
            notes,
            chapters,
            video,
            length,
        } = video;
        Self {
            name,
            title,
            storyboard,
            voice,
            errors,
            warnings,
            open_moves,
            findings: findings(found),
            notes: each(notes),
            chapters: each(chapters),
            video: video.map(Pace::from),
            length: length
                .map(|wit::VideoLength { seconds, title_card }| Length { seconds, title_card }),
        }
    }
}

impl From<wit::ChapterCheck> for Chapter {
    fn from(chapter: wit::ChapterCheck) -> Self {
        let wit::ChapterCheck {
            name,
            heading,
            file,
            metaphor,
            camera,
            start,
            seconds,
            findings: found,
            notes,
            items,
            pace,
            line,
        } = chapter;
        Self {
            name,
            heading,
            file,
            metaphor,
            camera,
            start,
            seconds,
            findings: findings(found),
            notes: each(notes),
            items: each(items),
            pace: pace.map(Pace::from),
            line,
        }
    }
}

impl From<wit::CheckedItem> for Item {
    fn from(item: wit::CheckedItem) -> Self {
        let wit::CheckedItem {
            kind,
            line,
            col,
            seconds,
            text,
            timing,
            notes,
            clip,
            still,
            findings: found,
            unclear,
        } = item;
        let pair = |Note { key, values }: Note| (key, values);
        Self {
            kind: super::item_kind(kind),
            line,
            col,
            seconds,
            text,
            timing,
            notes: notes.map(|notes| notes.into_iter().map(pair).collect()),
            clip: clip.map(|wit::ItemClip { path, length }| Clip { path, length }),
            still,
            findings: findings(found),
            unclear: each(unclear),
        }
    }
}

impl From<wit::WordNote> for WordNote {
    fn from(note: wit::WordNote) -> Self {
        let wit::WordNote { word, kind, reading, uses, place } = note;
        let kind = match kind {
            wit::UnclearKind::Ambiguous => NoteKind::Ambiguous,
            wit::UnclearKind::Unknown => NoteKind::Unknown,
            wit::UnclearKind::Unsure => NoteKind::Unsure,
            wit::UnclearKind::Unread => NoteKind::Unread,
        };
        Self { word, kind, reading, uses, place }
    }
}

impl From<wit::Pace> for Pace {
    fn from(pace: wit::Pace) -> Self {
        let wit::Pace {
            seconds,
            words,
            words_a_minute,
            silence,
            silence_share,
            longest_paragraph,
            longest_silence,
            longest_still,
            shots,
            shot_seconds,
            mean_shot,
            waits,
            wait_seconds,
        } = pace;
        let paragraph = |wit::PaceParagraph { words, seconds, place: at }: wit::PaceParagraph| {
            Paragraph { words, seconds, place: at.as_ref().map(place) }
        };
        Self {
            seconds,
            words,
            words_a_minute,
            silence,
            silence_share,
            longest_paragraph: longest_paragraph.map(paragraph),
            longest_silence: longest_silence.map(Stretch::from),
            longest_still: longest_still.map(Stretch::from),
            shots,
            shot_seconds,
            mean_shot,
            waits,
            wait_seconds,
        }
    }
}

impl From<wit::PaceStretch> for Stretch {
    fn from(stretch: wit::PaceStretch) -> Self {
        let wit::PaceStretch { seconds, at, place: item } = stretch;
        Self { seconds, at, place: item.as_ref().map(place) }
    }
}
