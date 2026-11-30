//! The text rules: script, storyboard view, check, timeline and the narration estimate.

use lonim_project::narration::{self, Narration};
use lonim_project::storyboard;

use crate::bindings::exports::lonim::engine::engine::{CueKind, ScriptCue};
use crate::bindings::lonim::engine::types::{ChapterText, Diagnostic};
use crate::convert::{chapter_text, diagnostic};
use crate::err;

fn texts(t: Vec<ChapterText>) -> Vec<lonim_engine::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

fn narration(json: &str) -> Result<Narration, Diagnostic> {
    Narration::parse(json).map_err(|e| {
        err(
            "E-NARRATION-PARSE",
            format!("narration.meta.json: {e}"),
            Some("run `lonim narrate <project>` again"),
        )
    })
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
        })
        .collect()
}

pub(crate) fn storyboard_view(header: String, t: Vec<ChapterText>) -> String {
    storyboard::view(&header, &texts(t))
}

pub(crate) fn check(t: Vec<ChapterText>, json: String) -> Result<Vec<Diagnostic>, Diagnostic> {
    let n = narration(&json)?;
    Ok(storyboard::check(&texts(t), &n).iter().map(diagnostic).collect())
}

pub(crate) fn timeline(
    json: String,
    index: u32,
    t: ChapterText,
) -> Result<Vec<String>, Diagnostic> {
    let n = narration(&json)?;
    let index = index as usize;
    if index == 0 || index >= n.chapters.len() {
        return Err(err(
            "E-NARRATION-MISSING",
            format!(
                "the narration has chapters 1 to {}; there is no chapter {index}",
                n.chapters.len().saturating_sub(1)
            ),
            Some("run `lonim narrate <project>` again"),
        ));
    }
    Ok(storyboard::timeline(&n, index, &chapter_text(t)))
}

pub(crate) fn estimate_narration(title: String, t: Vec<ChapterText>) -> String {
    let n = Narration::estimate(&narration::script(&title, &texts(t)));
    serde_json::to_string(&n).expect("narration JSON")
}
