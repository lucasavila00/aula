//! The layout of the paragraph slides of a video: one size for all its paragraph slides, the
//! largest at which every paragraph fits the inner box of the slide band, the lines broken by
//! measure with the line break of the captions ([`WordWidths`]). A short paragraph is shorter
//! text, not larger text.

use aula_caption::WordWidths;
use aula_contract::NarrationLanguage;
use aula_mobject::FRAME_HEIGHT;
use aula_mobject::color::BLACK;
use aula_mobject::text::{EM_PER_SIZE, FaceStyle, FontError, TextStyle, text_styled};
use aula_scene::sample::SLIDE_BAND_SHARE;

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{self, SlideParagraph, SlideText};

/// The largest size of a slide's text.
const MAX_SIZE: f64 = 28.0;

/// The widest line, in scene units. The text rides the ambient motion of the chapter at the depth 3, so a
/// zoom grows it by up to 6 %: a full line is then 10.8 × 1.06 = 11.4 units wide, and keeps
/// at least 1 unit at each side of the 14.22-unit frame.
const TEXT_WIDTH: f64 = 10.8;

/// The space above and below the text in the slide band, in scene units.
const MARGIN: f64 = 0.7 / 3.0;

/// The highest text: the slide band less its margins, 2.2 units.
fn text_height() -> f64 {
    FRAME_HEIGHT * SLIDE_BAND_SHARE - 2.0 * MARGIN
}

/// The size and the lines of the paragraph slides (`slide-layout`).
pub(crate) fn slide_layout(
    paragraphs: Vec<SlideParagraph>,
    language: NarrationLanguage,
    face: engine::FaceStyle,
) -> Result<SlideText, Diagnostic> {
    let face = crate::mobject::face_style("slide", face)?;
    layout(&paragraphs, language, &face)
        .map_err(|e| crate::convert::err_code(format!("slide: {e}"), Some(&e.hint()), e.code()))
}

/// The largest whole size, from [`MAX_SIZE`] down, at which the tallest paragraph, its lines
/// broken to [`TEXT_WIDTH`] at that size, fits [`text_height`]; then scaled once so that the
/// widest (a word wider than a line) and the tallest fit. The box is measured as the text is
/// drawn: the lines of a paragraph as one text of `face`. `language` is the language of the paragraphs.
fn layout(
    paragraphs: &[SlideParagraph],
    language: NarrationLanguage,
    face: &FaceStyle,
) -> Result<SlideText, FontError> {
    let words: Vec<Vec<&str>> = paragraphs.iter().map(|p| aula_timing::words(&p.text)).collect();
    let chosen = face.choose()?;
    let widths = |(words, paragraph): (&Vec<&str>, &SlideParagraph)| {
        let starts: Vec<usize> = paragraph.sentences.iter().map(|&word| word as usize).collect();
        WordWidths::of(words, &starts, language, chosen)
    };
    let widths: Vec<WordWidths> = words.iter().zip(paragraphs).map(widths).collect();
    let style = TextStyle::of(face.clone());
    let height = text_height();
    let mut size = MAX_SIZE;
    loop {
        let mut lines = Vec::new();
        let (mut widest, mut tallest) = (0.0f64, 0.0f64);
        for (words, widths) in words.iter().zip(&widths) {
            let lines_of = widths.lines(TEXT_WIDTH / (EM_PER_SIZE * size));
            let paragraph: Vec<String> = lines_of.into_iter().map(|l| words[l].join(" ")).collect();
            let text = text_styled(&paragraph.join("\n"), size, BLACK, &style)?;
            widest = widest.max(text.width());
            tallest = tallest.max(text.height());
            lines.push(paragraph);
        }
        if size > 1.0 && tallest > height {
            size -= 1.0;
            continue;
        }
        let scale = (TEXT_WIDTH / widest.max(0.01)).min(height / tallest.max(0.01)).min(1.0);
        return Ok(SlideText { size: size * scale, lines });
    }
}

#[cfg(test)]
mod tests {
    use aula_mobject::text::TextRole;

    use super::*;

    fn body() -> FaceStyle {
        FaceStyle::of_role(TextRole::Body)
    }

    fn drawn(text: &str, size: f64) -> aula_mobject::Mob {
        text_styled(text, size, BLACK, &TextStyle::of(body())).unwrap()
    }

    fn laid(paragraphs: &[&str]) -> SlideText {
        let paragraph = |p: &&str| SlideParagraph { text: p.to_string(), sentences: vec![0] };
        let paragraphs: Vec<SlideParagraph> = paragraphs.iter().map(paragraph).collect();
        layout(&paragraphs, NarrationLanguage::En, &body()).unwrap()
    }

    /// Every line of `slide` fits the width at its size, as it is drawn.
    fn fits(slide: &SlideText) {
        for line in slide.lines.iter().flatten() {
            let width = drawn(line, slide.size).width();
            assert!(width <= TEXT_WIDTH + 1e-9, "{line:?} is {width} units wide");
        }
    }

    #[test]
    fn the_height_is_the_band_less_its_margins() {
        assert!((text_height() - 2.2).abs() < 1e-9);
    }

    #[test]
    fn a_short_paragraph_is_one_line_at_the_largest_size() {
        let slide = laid(&["A red dot appears."]);
        assert_eq!(slide.size, MAX_SIZE);
        assert_eq!(slide.lines, vec![vec!["A red dot appears.".to_string()]]);
    }

    #[test]
    fn a_line_ends_at_the_end_of_a_sentence() {
        let (one, two) = (
            "One painter draws the small pictures that the agent looks at.",
            "It draws many of them at the same time.",
        );
        let sentences = vec![0, one.split(' ').count() as u32];
        let paragraph = SlideParagraph { text: format!("{one} {two}"), sentences };
        let slide = layout(&[paragraph], NarrationLanguage::En, &body()).unwrap();
        assert_eq!(slide.lines, [[one, two]]);
    }

    #[test]
    fn a_long_paragraph_sets_the_one_size_of_the_video_and_every_line_fits() {
        let long = "The camera pushes in on the graph while the narrator explains why the \
            curve bends, how the slope changes from one point to the next, what the area \
            under it means, and why the same idea returns later in the chapter about rates \
            of change, where it will matter again for the final example of the video.";
        let slide = laid(&["A red dot appears.", long]);
        assert!(slide.size < MAX_SIZE);
        assert_eq!(slide.lines[0], vec!["A red dot appears.".to_string()]);
        assert!(slide.lines[1].len() > 2);
        assert_eq!(slide.lines[1].join(" "), long.split_whitespace().collect::<Vec<_>>().join(" "));
        fits(&slide);
        assert!(drawn(&slide.lines[1].join("\n"), slide.size).height() <= text_height() + 1e-9);
    }

    #[test]
    fn wide_letters_break_into_more_lines_than_narrow_letters() {
        let wide = vec!["WWWWWW"; 14].join(" ");
        let narrow = vec!["iiiiii"; 14].join(" ");
        let (w, n) = (laid(&[&wide]), laid(&[&narrow]));
        assert_eq!(n.lines[0].len(), 1);
        assert!(w.lines[0].len() > 1);
        fits(&w);
        fits(&n);
    }

    #[test]
    fn a_word_wider_than_the_line_scales_the_size() {
        let slide = laid(&[&"W".repeat(40)]);
        assert!(slide.size < MAX_SIZE);
        fits(&slide);
    }
}
