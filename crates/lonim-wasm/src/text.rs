//! The text rules: script, storyboard view, check, timeline and the narration estimate.

use lonim_project::narration::{Narration, Spoken};
use lonim_project::storyboard;

use crate::bindings::lonim::engine::types::{Diagnostic, SectionText};
use crate::convert::{diagnostic, section_text};
use crate::err;

fn texts(t: Vec<SectionText>) -> Vec<lonim_engine::SectionText> {
    t.into_iter().map(section_text).collect()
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

/// `# title`, then each section's script.
pub(crate) fn script_markdown(title: String, t: Vec<SectionText>, places: bool) -> String {
    let mut parts = vec![format!("# {title}\n")];
    parts.extend(texts(t).iter().map(|t| t.markdown(places)));
    parts.join("\n")
}

pub(crate) fn storyboard_view(header: String, t: Vec<SectionText>) -> String {
    storyboard::view(&header, &texts(t))
}

pub(crate) fn check(t: Vec<SectionText>, json: String) -> Result<Vec<Diagnostic>, Diagnostic> {
    let n = narration(&json)?;
    Ok(storyboard::check(&texts(t), &n).iter().map(diagnostic).collect())
}

pub(crate) fn timeline(
    json: String,
    index: u32,
    t: SectionText,
) -> Result<Vec<String>, Diagnostic> {
    let n = narration(&json)?;
    let index = index as usize;
    if index == 0 || index >= n.sections.len() {
        return Err(err(
            "E-NARRATION-MISSING",
            format!(
                "the narration has sections 1 to {}; there is no section {index}",
                n.sections.len().saturating_sub(1)
            ),
            Some("run `lonim narrate <project>` again"),
        ));
    }
    Ok(storyboard::timeline(&n, index, &section_text(t)))
}

pub(crate) fn estimate_narration(
    script: String,
    readings: Option<String>,
) -> Result<String, Diagnostic> {
    let readings = match readings {
        Some(text) => lonim_narrate::readings(&text)
            .map_err(|e| err("E-READINGS", format!("readings: {e}"), None))?,
        None => lonim_narrate::Readings::new(),
    };
    let blocks = lonim_narrate::blocks(&script, &readings).map_err(|e| {
        err("E-READINGS", e, Some("add the reading to the readings of defineProject"))
    })?;
    let n = Narration::estimate(blocks.into_iter().map(|b| Spoken {
        text: b.text,
        heading: b.heading,
        heading_level: b.heading_level,
        kind: b.kind.to_string(),
    }));
    Ok(serde_json::to_string(&n).expect("narration JSON"))
}
