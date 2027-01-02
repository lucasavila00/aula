//! The shaped words of the captions: their widths, their glyphs, and the line break.

use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_contract::NarrationLanguage;
use aula_mobject::fonts::Chosen;
use aula_mobject::path::Path;
use aula_mobject::text::{glyphs, text_width};

use crate::grammar::{Break, Rank};

/// The units of one em of the shaped data. The house font has 1000 units in an em, and the handles
/// of its curves are at thirds of them, so each of its numbers is whole.
pub const EM: f64 = 3000.0;

/// What the line break needs of a word.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    /// The advance of the word, in units ([`EM`]).
    pub width: i32,
    /// From the end of the word to the start of the next word on the same line: the advance of the
    /// space and the kerning at both sides of it. 0 for the last word.
    pub gap: i32,
    /// The end of a line after the word.
    pub line_end: Break,
    /// The number of its glyphs.
    pub glyphs: i32,
}

/// The width in ems of a line of the words `spans`.
pub fn width(spans: &[Span]) -> f64 {
    let Some((last, before)) = spans.split_last() else { return 0.0 };
    let units: i32 = before.iter().map(|s| s.width + s.gap).sum();
    f64::from(units + last.width) / EM
}

/// The number of characters of a line of the words `spans`, with one for each space.
fn characters(spans: &[Span]) -> i32 {
    spans.iter().map(|s| s.glyphs + 1).sum::<i32>() - 1
}

/// The number of words of the longest line of at most `limit` ems at the start of `spans`: one word
/// at least.
pub fn longest(spans: &[Span], limit: f64) -> usize {
    (1..spans.len()).take_while(|&n| width(&spans[..=n]) <= limit).count() + 1
}

/// True when the words `spans` fit on one line of `limit` ems.
pub fn fits(spans: &[Span], limit: f64) -> bool {
    width(spans) <= limit
}

/// The words `spans` in lines of at most `limit` ems: the longest line that fits while the rest
/// does not fit on two, then two lines ([`first_line`]). A word wider than the line is a line alone.
pub fn fill_lines(spans: &[Span], limit: f64) -> Vec<Range<usize>> {
    let mut lines = Vec::new();
    let mut from = 0;
    while from < spans.len() {
        let end = from + first_line(&spans[from..], limit);
        lines.push(from..end);
        from = end;
    }
    lines
}

/// The number of words of the first line of `spans`: all of them when they fit on one line of `limit`
/// ems, else those before the best split where both lines fit, else as many as fit. It breaks the lines
/// of a caption block, of a chapter card and of a slide. The place where a caption block ends is another rule (`captions`).
///
/// The best split is the one with the best [`Break`], then with the smallest difference of the widths of the lines, then with
/// the shorter first line. A split before a verb or a link whose shorter line has less than half of the characters
/// of the longer is as any other.
pub fn first_line(spans: &[Span], limit: f64) -> usize {
    if fits(spans, limit) {
        return spans.len();
    }
    let split = |i: usize| {
        let (one, two) = spans.split_at(i);
        if !fits(one, limit) || !fits(two, limit) {
            return None;
        }
        let Break { held, rank } = spans[i - 1].line_end;
        // Characters, and not widths: narrow letters do not make a line short.
        let (a, b) = (characters(one), characters(two));
        let short = 2 * a.min(b) < a.max(b);
        let (one, two) = (width(one), width(two));
        let rank = if short && rank != Rank::MARK { Rank::OTHER } else { rank };
        Some((Break { held, rank }, (one - two).abs(), one, i))
    };
    let best = (1..spans.len())
        .filter_map(split)
        .min_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)).then(a.2.total_cmp(&b.2)));
    best.map_or_else(|| longest(spans, limit), |(.., i)| i)
}

/// A shaped word: its width, and its glyphs.
#[derive(Clone, Debug)]
pub struct Word {
    /// What the line break needs of the word.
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

/// The words `words` of a text in `language` and `face`, shaped. `starts` has the first word of each sentence.
pub fn shape(
    words: &[&str],
    starts: &[usize],
    language: NarrationLanguage,
    face: Chosen,
) -> Vec<Word> {
    let shaped = |(i, word): (usize, &&str)| {
        let (glyphs, width) = glyphs(word, face);
        let gap = words.get(i + 1).map_or(0.0, |next| {
            text_width(&format!("{word} {next}"), face) - width - text_width(next, face)
        });
        let span = Span {
            width: units(width),
            gap: units(gap),
            line_end: Break::after(words, i, starts, language),
            glyphs: glyphs.len() as i32,
        };
        let glyphs = glyphs.iter().map(|g| (outline(&g.outline), g.place.map(units)));
        Word { span, glyphs: glyphs.collect() }
    };
    words.iter().enumerate().map(shaped).collect()
}

/// What the line break needs of each word of `words`.
pub fn spans(words: &[Word]) -> Vec<Span> {
    words.iter().map(|word| word.span).collect()
}

/// The words of a text, for its line break at any size.
pub struct WordWidths {
    spans: Vec<Span>,
}

impl WordWidths {
    /// The words `words` of a text in `language` and `face`, with the first word of each sentence in `starts`.
    #[must_use]
    pub fn of(words: &[&str], starts: &[usize], language: NarrationLanguage, face: Chosen) -> Self {
        Self { spans: spans(&shape(words, starts, language, face)) }
    }

    /// The words of each line of at most `limit` ems: the longest line that fits while the rest does
    /// not fit on two, then two lines, with the line break of a caption block. A word wider than the limit is a line alone.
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
/// [1, 2, 2187, 771, -4, 1, 0, 0, 0, 2028, 0, 4, 1, 81, 0, 0]
/// ```
#[derive(Default)]
pub struct Outlines {
    numbers: Vec<i32>,
    at: HashMap<Rc<[i32]>, i32>,
}

impl Outlines {
    /// The shape of the caption block of `lines`: the number of its lines, then for each line the
    /// number of its words, then for each word the width, the gap, the end of a line after it
    /// ([`Break::number`]) and the number of its glyphs, then for each glyph the index of its outline in the outlines, and x
    /// and y of its place.
    pub fn block(&mut self, lines: &[&[Word]]) -> Vec<i32> {
        let mut out = vec![lines.len() as i32];
        for line in lines {
            out.push(line.len() as i32);
            for Word { span, glyphs } in *line {
                out.extend([span.width, span.gap, span.line_end.number(), span.glyphs]);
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
                    let line_end = Break::of_number(head[2]);
                    let span = Span { width: head[0], gap: head[1], line_end, glyphs: head[3] };
                    Read { span, glyphs: next(3 * head[3] as usize).as_chunks().0 }
                })
                .collect()
        })
        .collect()
}
