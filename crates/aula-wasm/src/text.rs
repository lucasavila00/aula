//! The text rules: script, check, timeline and the narration estimate.

use aula_project::narration;
use aula_project::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, Narration, ParagraphFrames, ScriptCue,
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

/// The narration script: the title, then each chapter's heading and paragraphs.
pub(crate) fn narration_script(title: String, t: Vec<ChapterText>) -> Vec<ScriptCue> {
    narration::script(&title, &texts(t))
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
        })
        .collect()
}

pub(crate) fn check(t: Vec<ChapterText>, n: Narration) -> Vec<Diagnostic> {
    let n = crate::convert::narration(n);
    storyboard::check(&texts(t), &n, aula_lottie::FPS).iter().map(diagnostic).collect()
}

/// The narration and chapter `index` of it: an error when the narration has no such chapter.
fn narrated(n: Narration, index: u32) -> Result<(aula_engine::Narration, usize), Diagnostic> {
    let n = crate::convert::narration(n);
    let index = index as usize;
    if index == 0 || index >= n.chapters.len() {
        return Err(err(
            format!(
                "the narration is older than the text: it has chapters 1 to {}, and there is no chapter {index}",
                n.chapters.len().saturating_sub(1)
            ),
            Some("narrate the current text: run the command again"),
        ));
    }
    Ok((n, index))
}

pub(crate) fn timeline(
    n: Narration,
    index: u32,
    t: ChapterText,
) -> Result<Vec<String>, Diagnostic> {
    let (n, index) = narrated(n, index)?;
    Ok(storyboard::timeline(&n, index, &chapter_text(t), aula_lottie::FPS))
}

pub(crate) fn move_frames(
    n: Narration,
    index: u32,
    t: ChapterText,
) -> Result<Vec<ParagraphFrames>, Diagnostic> {
    let (n, index) = narrated(n, index)?;
    let frame = |f: i64| f.max(0) as u32;
    let frames = storyboard::move_frames(&n, index, &chapter_text(t), aula_lottie::FPS);
    Ok(frames
        .into_iter()
        .map(|p| ParagraphFrames {
            start: frame(p.start),
            moves: p.moves.into_iter().map(frame).collect(),
        })
        .collect())
}

pub(crate) fn estimate_narration(title: String, t: Vec<ChapterText>) -> Narration {
    narration_record(narration::estimate(&narration::script(&title, &texts(t))))
}
