//! The text rules: the estimated narration of a chapter.

use aula_contract::NarrationLanguage;
use aula_script::narration;

use crate::bindings::aula::engine::types::ChapterText;
use crate::bindings::exports::aula::engine::engine::Narration;
use crate::convert::{chapter_text, narration_record};

fn texts(t: Vec<ChapterText>) -> Vec<aula_timing::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

/// The estimated narration of each chapter of a video, from the written texts `t` of its chapters, the intro first.
pub(crate) fn estimate_narration(
    t: Vec<ChapterText>,
    options: narration::ScriptOptions,
    language: NarrationLanguage,
) -> Vec<Narration> {
    let chapters = texts(t).iter().map(narration::Texts::written).collect();
    narration::script(chapters, options)
        .iter()
        .map(|lines| narration_record(narration::estimate(lines, language)))
        .collect()
}
