//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use aula_narration::lexicon::FrontEnd;
use aula_script::narration;
use aula_script::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Note};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, ItemClip, ItemKind, Narration, ScriptCue, SpokenCue, TimelineEntry,
};
use crate::convert::{chapter_text, narration_record};

fn texts(t: Vec<ChapterText>) -> Vec<aula_stage::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

/// `# title`, then each chapter's script with its chapter lines.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>) -> String {
    aula_stage::markdown::script(&title, &texts(t))
}

/// The engine form of a script cue.
fn line(c: ScriptCue) -> narration::Line {
    narration::Line {
        text: c.text,
        words: c.words,
        kind: match c.kind {
            CueKind::Title => narration::Kind::Title,
            CueKind::Heading => narration::Kind::Heading,
            CueKind::Paragraph => narration::Kind::Paragraph,
        },
        place: c.place,
        pause: c.pause,
        sentences: c.sentences.into_iter().map(|i| i as usize).collect(),
        sentence_pause: c.sentence_pause,
    }
}

/// The narration of a chapter from its script cues and the speech of each cue.
pub(crate) fn chapter_narration(
    cues: Vec<ScriptCue>,
    spoken: Vec<SpokenCue>,
    sample_rate: f64,
) -> Result<Narration, Diagnostic> {
    if spoken.len() != cues.len() {
        return Err(crate::convert::err_code(
            format!("{} speeches for {} cues", spoken.len(), cues.len()),
            None,
            "narration-speech-mismatch",
        ));
    }
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let spoken: Vec<narration::Spoken> = spoken.into_iter().map(spoken_cue).collect();
    narration::narration(&lines, &spoken, sample_rate)
        .map(narration_record)
        .map_err(|message| crate::convert::err_code(message, None, "narration-error"))
}

pub(crate) fn timeline(
    n: Option<Narration>,
    t: ChapterText,
    starts: Vec<u32>,
) -> Vec<TimelineEntry> {
    let starts: Vec<i64> = starts.into_iter().map(i64::from).collect();
    let n = n.map(crate::convert::narration);
    storyboard::timeline(n.as_ref(), &chapter_text(t), &starts)
        .into_iter()
        .map(|r| TimelineEntry {
            kind: match r.kind {
                storyboard::ItemKind::Paragraph => ItemKind::Paragraph,
                storyboard::ItemKind::Say => ItemKind::Say,
                storyboard::ItemKind::Show => ItemKind::Show,
                storyboard::ItemKind::Open => ItemKind::Open,
                storyboard::ItemKind::Embed => ItemKind::Embed,
            },
            place: r.place.as_ref().map(crate::convert::location),
            seconds: r.seconds,
            text: r.text,
            timing: r.timing,
            notes: r.notes.into_iter().map(|(key, values)| Note { key, values }).collect(),
            clip: r.clip.map(|c| ItemClip { path: c.path, length: c.length }),
        })
        .collect()
}

pub(crate) fn paragraph_frames(n: Narration, t: ChapterText) -> Vec<u32> {
    let n = crate::convert::narration(n);
    storyboard::paragraph_frames(&n, &chapter_text(t))
        .into_iter()
        .map(|f| f.max(0) as u32)
        .collect()
}

/// The estimated narration of each chapter of a video, the title card first, from its written texts.
pub(crate) fn estimate_narration(
    title: &str,
    t: Vec<ChapterText>,
    pauses: narration::Pauses,
    front_end: FrontEnd,
) -> Vec<Narration> {
    let chapters = texts(t).iter().map(narration::Texts::written).collect();
    let estimate = |lines: &Vec<narration::Line>| match front_end.chars_per_second() {
        Some(chars_per_second) => narration::estimate_with(lines, chars_per_second),
        None => narration::estimate(lines),
    };
    narration::script(narration::Text::written(title), chapters, pauses)
        .iter()
        .map(|lines| narration_record(estimate(lines)))
        .collect()
}

/// Samples of a list from WIT.
fn samples(x: Vec<u32>) -> Vec<i64> {
    x.into_iter().map(i64::from).collect()
}

/// The engine's form of a spoken cue.
pub(crate) fn spoken_cue(s: SpokenCue) -> narration::Spoken {
    narration::Spoken {
        samples: s.samples.into(),
        words: s.words.map(samples),
        sentences: s.sentences.map(samples),
        spoken: s.spoken.map(|n| n as usize),
    }
}
