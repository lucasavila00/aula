//! The layout of the paragraph slides of a video: one size for all its paragraph slides, the
//! largest at which every paragraph fits the inner box of the slide band, the lines broken by
//! measure. A short paragraph is shorter text, not larger text.

use std::ops::Range;

use aula_mobject::FRAME_HEIGHT;
use aula_mobject::color::BLACK;
use aula_mobject::fonts::Chosen;
use aula_mobject::text::{EM_PER_SIZE, FaceStyle, FontError, TextStyle, text_styled, text_width};
use aula_scene::sample::SLIDE_BAND_SHARE;
use aula_text_to_words::{CLAUSE, without_closing};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{self, SlideText};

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
    paragraphs: Vec<String>,
    face: engine::FaceStyle,
) -> Result<SlideText, Diagnostic> {
    let face = crate::mobject::face_style("slide", face)?;
    layout(&paragraphs, &face)
        .map_err(|e| crate::convert::err_code(format!("slide: {e}"), Some(&e.hint()), e.code()))
}

/// The units of one em of the shaped data. The house font has 1000 units in an em, and the
/// handles of its curves are at thirds of them, so each of its numbers is whole.
const EM: f64 = 3000.0;

/// The width of a word, for the line break.
#[derive(Clone, Copy)]
struct Span {
    /// The advance of the word, in units ([`EM`]).
    width: i32,
    /// From the end of the word to the start of the next word on the same line.
    gap: i32,
    /// True when the word ends with `,`, `;` or `:`, after a closing mark too.
    soft: bool,
}

/// The width in ems of a line of the words `spans`.
fn width(spans: &[Span]) -> f64 {
    let Some((last, before)) = spans.split_last() else { return 0.0 };
    let units: i32 = before.iter().map(|s| s.width + s.gap).sum();
    f64::from(units + last.width) / EM
}

/// The number of words of the longest line of at most `limit` ems at the start of `spans`: one word
/// at least.
fn longest(spans: &[Span], limit: f64) -> usize {
    (1..spans.len()).take_while(|&n| width(&spans[..=n]) <= limit).count() + 1
}

/// The words `spans` in lines of at most `limit` ems: the longest line that fits while the rest
/// does not fit on two, then two lines: the split is at the last soft break (`,`, `;`, `:`) where
/// both fit, else at the first place where both fit. A word wider than the line is a line alone.
fn fill_lines(spans: &[Span], limit: f64) -> Vec<Range<usize>> {
    let mut lines = Vec::new();
    let mut from = 0;
    while from < spans.len() {
        let rest = &spans[from..];
        let end = if width(rest) <= limit { rest.len() } else { split(rest, limit) };
        lines.push(from..from + end);
        from += end;
    }
    lines
}

/// The number of words of the first line of `spans`, which do not fit on one line.
fn split(spans: &[Span], limit: f64) -> usize {
    let fits = |i: &usize| width(&spans[..*i]) <= limit && width(&spans[*i..]) <= limit;
    let soft = (1..spans.len()).rev().find(|i| spans[i - 1].soft && fits(i));
    soft.or_else(|| (1..spans.len()).find(fits)).unwrap_or_else(|| longest(spans, limit))
}

/// `ems` in units.
fn units(ems: f64) -> i32 {
    (ems * EM).round() as i32
}

/// The width of `word`, which is `width` ems wide in `face`, before the word `next` of its text.
fn span(word: &str, width: f64, next: Option<&&str>, face: Chosen) -> Span {
    let gap = next.map_or(0.0, |next| {
        text_width(&format!("{word} {next}"), face) - width - text_width(next, face)
    });
    let soft = without_closing(word).ends_with(|c| CLAUSE.contains(c));
    Span { width: units(width), gap: units(gap), soft }
}

/// The widths of the words of a paragraph, for its line break at any size.
struct WordWidths {
    spans: Vec<Span>,
}

impl WordWidths {
    /// The widths of the words `words` of a text in `face`.
    fn of(words: &[&str], face: Chosen) -> Self {
        let span =
            |(i, word): (usize, &&str)| span(word, text_width(word, face), words.get(i + 1), face);
        Self { spans: words.iter().enumerate().map(span).collect() }
    }

    /// The words of each line of at most `limit` ems.
    fn lines(&self, limit: f64) -> Vec<Range<usize>> {
        fill_lines(&self.spans, limit)
    }
}

/// The largest whole size, from [`MAX_SIZE`] down, at which the tallest paragraph, its lines
/// broken to [`TEXT_WIDTH`] at that size, fits [`text_height`]; then scaled once so that the
/// widest (a word wider than a line) and the tallest fit. The box is measured as the text is
/// drawn: the lines of a paragraph as one text of `face`.
fn layout(paragraphs: &[String], face: &FaceStyle) -> Result<SlideText, FontError> {
    let words: Vec<Vec<&str>> = paragraphs.iter().map(|p| aula_timing::words(p)).collect();
    let chosen = face.choose()?;
    let widths: Vec<WordWidths> = words.iter().map(|w| WordWidths::of(w, chosen)).collect();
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
    use aula_mobject::text::Role;

    use super::*;

    fn body() -> FaceStyle {
        FaceStyle::of_role(Role::Body)
    }

    fn drawn(text: &str, size: f64) -> aula_mobject::Mob {
        text_styled(text, size, BLACK, &TextStyle::of(body())).unwrap()
    }

    fn laid(paragraphs: &[&str]) -> SlideText {
        let paragraphs: Vec<String> = paragraphs.iter().map(|p| p.to_string()).collect();
        layout(&paragraphs, &body()).unwrap()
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
