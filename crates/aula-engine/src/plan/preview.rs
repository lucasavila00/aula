//! The contact sheets of `aula preview`.

use crate::bindings::exports::aula::engine::engine::{DrawnTimeline, Sheet};

/// The sheets of a chapter or of one of its paragraphs (`preview-plan`).
pub(crate) fn preview_plan(timeline: DrawnTimeline, paragraph: Option<u32>) -> Vec<Sheet> {
    let _ = (timeline, paragraph);
    todo!("preview-plan")
}
