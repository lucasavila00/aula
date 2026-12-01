//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use aula_project::narration;
use aula_project::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, Narration, ParagraphFrames, ScriptCue, SpokenCue,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
use crate::err;

fn texts(t: Vec<ChapterText>) -> Vec<aula_engine::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

/// `# title`, then each chapter's script with its chapter lines.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>) -> String {
    let mut parts = vec![format!("# {title}\n")];
    parts.extend(texts(t).iter().map(|t| t.markdown()));
    parts.join("\n")
}

/// The engine form of a script cue.
fn line(c: ScriptCue) -> narration::Line {
    narration::Line {
        text: c.text,
        kind: match c.kind {
            CueKind::Title => narration::Kind::Title,
            CueKind::Heading => narration::Kind::Heading,
            CueKind::Paragraph => narration::Kind::Paragraph,
        },
        place: c.place,
        lead_in: c.lead_in,
        pause: c.pause,
        speed: c.speed,
    }
}

/// The narration script: for each chapter, its cues.
pub(crate) fn narration_script(title: String, t: Vec<ChapterText>) -> Vec<Vec<ScriptCue>> {
    narration::script(&title, &texts(t))
        .into_iter()
        .map(|chapter| {
            chapter
                .into_iter()
                .map(|line| ScriptCue {
                    text: line.text,
                    kind: match line.kind {
                        narration::Kind::Title => CueKind::Title,
                        narration::Kind::Heading => CueKind::Heading,
                        narration::Kind::Paragraph => CueKind::Paragraph,
                    },
                    place: line.place,
                    lead_in: line.lead_in,
                    pause: line.pause,
                    speed: line.speed,
                })
                .collect()
        })
        .collect()
}

/// The narration of a chapter from its script cues and the speech of its first cues.
pub(crate) fn chapter_narration(
    cues: Vec<ScriptCue>,
    spoken: Vec<SpokenCue>,
    sample_rate: f64,
) -> Result<Narration, Diagnostic> {
    if spoken.len() > cues.len() {
        return Err(err(format!("{} speeches for {} cues", spoken.len(), cues.len()), None));
    }
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let spoken: Vec<narration::Spoken> = spoken
        .into_iter()
        .map(|s| narration::Spoken {
            samples: s.samples.into(),
            words: s
                .words
                .into_iter()
                .map(|w| narration::SpokenWord {
                    text: w.text,
                    char: w.char as usize,
                    start: w.start,
                })
                .collect(),
        })
        .collect();
    Ok(narration_record(narration::narration(&lines, &spoken, sample_rate)))
}

pub(crate) fn check(t: ChapterText, n: Narration) -> Vec<Diagnostic> {
    let n = crate::convert::narration(n);
    storyboard::check(&chapter_text(t), &n, aula_lottie::FPS).iter().map(diagnostic).collect()
}

pub(crate) fn timeline(n: Narration, t: ChapterText) -> Vec<String> {
    storyboard::timeline(&crate::convert::narration(n), &chapter_text(t), aula_lottie::FPS)
}

pub(crate) fn move_frames(n: Narration, t: ChapterText) -> Vec<ParagraphFrames> {
    let n = crate::convert::narration(n);
    let frame = |f: i64| f.max(0) as u32;
    storyboard::move_frames(&n, &chapter_text(t), aula_lottie::FPS)
        .into_iter()
        .map(|p| ParagraphFrames {
            start: frame(p.start),
            moves: p.moves.into_iter().map(frame).collect(),
        })
        .collect()
}

pub(crate) fn estimate_narration(cues: Vec<ScriptCue>) -> Narration {
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    narration_record(narration::estimate(&lines))
}
