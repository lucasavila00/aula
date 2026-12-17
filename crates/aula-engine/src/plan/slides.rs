//! The layout of the paragraph slides of a video.

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{FaceStyle, SlideText};

/// The size and the lines of the paragraph slides (`slide-layout`).
pub(crate) fn slide_layout(
    paragraphs: Vec<String>,
    face: FaceStyle,
) -> Result<SlideText, Diagnostic> {
    let _ = (paragraphs, face);
    todo!("slide-layout")
}
