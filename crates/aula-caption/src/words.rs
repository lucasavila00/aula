//! The shaped words of the captions: their widths, their glyphs, and the line break by width.

use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_mobject::fonts::Chosen;
use aula_mobject::path::Path;
use aula_mobject::text::{glyphs, text_width};
use aula_text_to_words::{CLAUSE, without_closing};

/// The units of one em of the shaped data. The house font has 1000 units in an em, and the handles
/// of its curves are at thirds of them, so each of its numbers is whole.
pub const EM: f64 = 3000.0;

/// The width of a word, for the line break.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    /// The advance of the word, in units ([`EM`]).
    pub width: i32,
    /// From the end of the word to the start of the next word on the same line: the advance of the
    /// space and the kerning at both sides of it. 0 for the last word.
    pub gap: i32,
    /// True when the word ends with `,`, `;` or `:` (a closing mark can follow): a good place to end
    /// a line.
    pub soft: bool,
}

/// The width in ems of a line of the words `spans`.
pub fn width(spans: &[Span]) -> f64 {
    let Some((last, before)) = spans.split_last() else { return 0.0 };
    let units: i32 = before.iter().map(|s| s.width + s.gap).sum();
    f64::from(units + last.width) / EM
}

/// The number of words of the longest line of at most `limit` ems at the start of `spans`: one word
/// at least.
pub fn longest(spans: &[Span], limit: f64) -> usize {
    (1..spans.len()).take_while(|&n| width(&spans[..=n]) <= limit).count() + 1
}

/// The words `spans` in lines of at most `limit` ems: the longest line that fits while the rest
/// does not fit on two, then two lines: the split is at the last soft break (`,`, `;`, `:`) where
/// both fit, else at the first place where both fit. A word wider than the line is a line alone.
pub fn fill_lines(spans: &[Span], limit: f64) -> Vec<Range<usize>> {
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

/// A shaped word: its width, and its glyphs.
#[derive(Clone, Debug)]
pub struct Word {
    /// The width of the word.
    pub span: Span,
    /// The outline of each glyph from its own origin, and the place of that origin from the start
    /// of the word on the baseline (y up), in units.
    glyphs: Vec<(Rc<[i32]>, [i32; 2])>,
}

/// `ems` in units.
fn units(ems: f64) -> i32 {
    (ems * EM).round() as i32
}

/// The numbers of `path` as an outline of a scene: the number of its paths, then for each path the
/// number of its points, 1 (it is closed), and its points ([`Outlines`]).
fn outline(path: &Path) -> Rc<[i32]> {
    let mut out = vec![path.subpaths.len() as i32];
    for sub in &path.subpaths {
        out.extend([1 + 3 * sub.curves.len() as i32, 1]);
        let points = std::iter::once(&sub.start).chain(sub.curves.iter().flatten());
        out.extend(points.flatten().map(|&x| units(x)));
    }
    out.into()
}

/// The width of `word`, which is `width` ems wide in `face`, before the word `next` of its text.
fn span(word: &str, width: f64, next: Option<&&str>, face: Chosen) -> Span {
    let gap = next.map_or(0.0, |next| {
        text_width(&format!("{word} {next}"), face) - width - text_width(next, face)
    });
    let soft = without_closing(word).ends_with(|c| CLAUSE.contains(c));
    Span { width: units(width), gap: units(gap), soft }
}

/// The words `words` of a text in `face`, shaped.
pub fn shape(words: &[&str], face: Chosen) -> Vec<Word> {
    let word = |(i, word): (usize, &&str)| {
        let (glyphs, width) = glyphs(word, face);
        Word {
            span: span(word, width, words.get(i + 1), face),
            glyphs: glyphs.iter().map(|g| (outline(&g.outline), g.place.map(units))).collect(),
        }
    };
    words.iter().enumerate().map(word).collect()
}

/// The widths of the words `words` of a text in `face`.
pub fn spans(words: &[&str], face: Chosen) -> Vec<Span> {
    let span =
        |(i, word): (usize, &&str)| span(word, text_width(word, face), words.get(i + 1), face);
    words.iter().enumerate().map(span).collect()
}

/// The widths of the words of a text, for its line break at any size.
pub struct WordWidths {
    spans: Vec<Span>,
}

impl WordWidths {
    /// The widths of the words `words` of a text in `face`.
    #[must_use]
    pub fn of(words: &[&str], face: Chosen) -> Self {
        Self { spans: spans(words, face) }
    }

    /// The words of each line of at most `limit` ems: the longest line that fits while the rest does
    /// not fit on two, then two lines, with the split after a comma, a semicolon or a colon when both
    /// then fit. A word wider than the limit is a line alone.
    #[must_use]
    pub fn lines(&self, limit: f64) -> Vec<Range<usize>> {
        fill_lines(&self.spans, limit)
    }
}

/// The outlines of the glyphs of the captions of a video, each one time. [`Outlines::block`] gives the shape of a caption block,
/// which names them.
///
/// The two are lists of whole numbers. One em is 3,000 units ([`EM`]), and y goes up. An outline is the number of its paths, then
/// for each path the number of its points, 1 (it is closed), and x and y of each point from the origin of the glyph: the start,
/// then the two handles and the end of each curve.
///
/// For example, the shape of one line with the words "A B":
///
/// ```json
/// [1, 2, 2187, 771, 0, 1, 0, 0, 0, 2028, 0, 0, 1, 81, 0, 0]
/// ```
#[derive(Default)]
pub struct Outlines {
    numbers: Vec<i32>,
    at: HashMap<Rc<[i32]>, i32>,
}

impl Outlines {
    /// The shape of the caption block of `lines`: the number of its lines, then for each line the
    /// number of its words, then for each word the width, the gap, 1 for a soft break (else 0) and
    /// the number of its glyphs, then for each glyph the index of its outline in the outlines, and x
    /// and y of its place.
    pub fn block(&mut self, lines: &[&[Word]]) -> Vec<i32> {
        let mut out = vec![lines.len() as i32];
        for line in lines {
            out.push(line.len() as i32);
            for Word { span, glyphs } in *line {
                out.extend([span.width, span.gap, i32::from(span.soft), glyphs.len() as i32]);
                for (outline, [x, y]) in glyphs {
                    out.extend([self.add(outline), *x, *y]);
                }
            }
        }
        out
    }

    /// The index of `outline`, added when it is new.
    fn add(&mut self, outline: &Rc<[i32]>) -> i32 {
        if let Some(at) = self.at.get(outline) {
            return *at;
        }
        let at = self.numbers.len() as i32;
        self.numbers.extend_from_slice(outline);
        self.at.insert(outline.clone(), at);
        at
    }

    /// The numbers of the outlines, one after the other.
    pub fn into_numbers(self) -> Vec<i32> {
        self.numbers
    }
}

/// A word of the shape of a block, read in place.
pub(crate) struct Read<'a> {
    pub(crate) span: Span,
    /// The index of the outline, and x and y of each glyph.
    pub(crate) glyphs: &'a [[i32; 3]],
}

/// The words of each line of the block `shape` ([`Outlines::block`]).
pub(crate) fn read(shape: &[i32]) -> Vec<Vec<Read<'_>>> {
    let mut rest = shape;
    let mut next = |n: usize| {
        let (taken, left) = rest.split_at(n);
        rest = left;
        taken
    };
    let lines = next(1)[0];
    (0..lines)
        .map(|_| {
            let words = next(1)[0];
            (0..words)
                .map(|_| {
                    let head = next(4);
                    let span = Span { width: head[0], gap: head[1], soft: head[2] != 0 };
                    Read { span, glyphs: next(3 * head[3] as usize).as_chunks().0 }
                })
                .collect()
        })
        .collect()
}
