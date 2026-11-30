//! The text rules: script, storyboard view, check, timeline and the narration estimate.

use lonim_project::narration::{Narration, Spoken};
use lonim_project::storyboard;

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

/// `# title`, then each chapter's script.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>, places: bool) -> String {
    let mut parts = vec![format!("# {title}\n")];
    parts.extend(texts(t).iter().map(|t| t.markdown(places)));
    parts.join("\n")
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

pub(crate) fn estimate_narration(script: String) -> Result<String, Diagnostic> {
    let blocks = lonim_narrate::blocks(&script).map_err(|e| err("E-NARRATION-PARSE", e, None))?;
    let n = Narration::estimate(blocks.into_iter().map(|b| Spoken {
        text: b.text,
        heading: b.heading,
        heading_level: b.heading_level,
        kind: b.kind.to_string(),
    }));
    Ok(serde_json::to_string(&n).expect("narration JSON"))
}
