//! The lines of the title on a chapter card, broken as a caption ([`aula_caption::two_lines`]).

use aula_contract::NarrationLanguage;
use aula_mobject::text::EM_PER_SIZE;

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine;

/// The one or two lines of `text` (`title-lines`). `width` is the widest line, in scene units for
/// each unit of the font size.
pub(crate) fn title_lines(
    text: &str,
    language: NarrationLanguage,
    face: engine::FaceStyle,
    width: f64,
) -> Result<Vec<String>, Diagnostic> {
    let face = crate::mobject::face_style("title", face)?
        .choose()
        .map_err(|e| crate::convert::err_code(format!("title: {e}"), Some(&e.hint()), e.code()))?;
    Ok(aula_caption::two_lines(text, language, face, width / EM_PER_SIZE))
}
