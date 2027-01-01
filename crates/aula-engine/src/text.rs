//! The text rules: the estimated narration of a chapter.

use aula_contract::NarrationLanguage;
use aula_script::narration;

use crate::bindings::aula::engine::types::ChapterText;
use crate::bindings::exports::aula::engine::engine::Narration;
use crate::convert::{chapter_text, narration_record};

fn texts(t: Vec<ChapterText>) -> Vec<aula_timing::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

/// The estimated narration of each chapter of a video, the title card first, from its written texts.
pub(crate) fn estimate_narration(
    title: &str,
    t: Vec<ChapterText>,
    options: narration::Options,
    language: NarrationLanguage,
) -> Vec<Narration> {
    let chapters = texts(t).iter().map(narration::Texts::written).collect();
    narration::script(narration::Text::written(title), chapters, options)
        .iter()
        .map(|lines| narration_record(narration::estimate(lines, language)))
        .collect()
}
