//! The text rules: the estimated narration of a chapter.

use aula_narration::lexicon::FrontEnd;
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
    pauses: narration::Pauses,
    front_end: FrontEnd,
) -> Vec<Narration> {
    let chapters = texts(t).iter().map(narration::Texts::written).collect();
    let rate = front_end.chars_per_second();
    narration::script(narration::Text::written(title), chapters, pauses)
        .iter()
        .map(|lines| narration_record(narration::estimate_with(lines, rate)))
        .collect()
}
