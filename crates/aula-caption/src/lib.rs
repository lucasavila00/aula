//! The picture of a caption block: its box and its lines as the draw commands of a frame, in the
//! pixels of the scene (854×480). The engine's text and rounded rectangle, recorded and sampled as
//! a scene is. The player gets them from the sampler (`crates/aula-sampler`) and paints them with
//! Canvas 2D after the frame; the export draws them with vello_cpu.
//!
//! It is a separate crate because the sampler of the player and the engine both use it, and the
//! sampler must stay small: here is only the text of the lines, in the house font at the weight
//! 400. The engine puts the words in blocks and lines with the grammar of the language.
//!
//! The look: the house font at the normal weight (400), whatever the weight of the body text;
//! the size small 15, medium 18 or large 24 pixels of a picture 860 pixels high, so the medium
//! text of an export is about 2 % of the height; the line height 1.35; the lines centred; the box
//! black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels,
//! its bottom edge 8 % of the height above the bottom of the frame, inside the caption band
//! (`CAPTION_BAND`). White text or yellow text; with a mark, the other words are dimmer.
//!
//! The size on a screen: a player of any height shows the caption at the size of a player
//! `EXPORT_HEIGHT` (1080) CSS pixels high, which is the export's picture. So small is about
//! 18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When
//! a line is wider than 90 % of a small player, the words of the block break into more lines.

use std::collections::HashMap;

use aula_mobject::color::{BLACK, Color};
use aula_mobject::fonts::{Chosen, house_normal};
use aula_mobject::shapes::rounded_rectangle;
use aula_mobject::text::{EM_PER_SIZE, extent, text_line, text_width};
use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_scene::{Recording, Sampler};
use aula_voice_g2p::spoken::{CLAUSE, CLOSING};

/// The width in ems of the words `from..to` on one line, each line shaped once, and
/// the widest line in ems (`limit`).
pub struct Widths<'a> {
    /// The words.
    pub words: &'a [&'a str],
    face: Chosen,
    /// The widest line, in ems.
    pub limit: f64,
    known: HashMap<(usize, usize), f64>,
}

impl<'a> Widths<'a> {
    /// The words `words` in `face`, with lines of at most `limit` ems.
    pub fn new(words: &'a [&'a str], face: Chosen, limit: f64) -> Self {
        Widths { words, face, limit, known: HashMap::new() }
    }
    /// The width in ems of the words `from..to` on one line.
    pub fn width(&mut self, from: usize, to: usize) -> f64 {
        let (words, face) = (self.words, self.face);
        *self
            .known
            .entry((from, to))
            .or_insert_with(|| text_width(&words[from..to].join(" "), face))
    }
    /// True when the words `from..to` fit on one line.
    pub fn fits(&mut self, from: usize, to: usize) -> bool {
        self.width(from, to) <= self.limit
    }
    /// The end of the longest line that fits and starts at the word `from`, at most `to`: one word
    /// at least.
    pub fn longest(&mut self, from: usize, to: usize) -> usize {
        let mut at = from + 1;
        while at < to && self.fits(from, at + 1) {
            at += 1;
        }
        at
    }
}

/// `word` with no closing marks at its end.
pub fn unclosed(word: &str) -> &str {
    word.trim_end_matches(|c| CLOSING.contains(c))
}

/// True when `word` is a soft break for a length split: `,`, `;` or `:`, with closing marks.
pub fn soft_break(word: &str) -> bool {
    unclosed(word).ends_with(|c| CLAUSE.contains(c))
}

/// The words of `w` in lines of at most `w.limit` ems: the longest line that fits while the rest
/// does not fit on two, then two lines: the split is at the last soft break (`,`, `;`, `:`) where
/// both fit, else at the first place where both fit. A word wider than the line is a line alone.
pub fn fill_lines(w: &mut Widths) -> Vec<String> {
    let (words, to) = (w.words, w.words.len());
    let mut lines = Vec::new();
    let mut from = 0;
    while from < to {
        if w.fits(from, to) {
            lines.push(words[from..to].join(" "));
            break;
        }
        let at = split(w, from, to);
        lines.push(words[from..at].join(" "));
        from = at;
    }
    lines
}

/// The end of the first line of [`fill_lines`] for the words `from..to`, which do not fit on one
/// line.
fn split(w: &mut Widths, from: usize, to: usize) -> usize {
    let (mut soft, mut any) = (None, None);
    for i in from + 1..to {
        if !w.fits(from, i) || !w.fits(i, to) {
            continue;
        }
        if soft_break(w.words[i - 1]) {
            soft = Some(i);
        } else if any.is_none() {
            any = Some(i);
        }
    }
    soft.or(any).unwrap_or_else(|| w.longest(from, to))
}

/// The size of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Size {
    /// 15 pixels of a picture 860 pixels high.
    Small,
    /// 18 pixels.
    Medium,
    /// 24 pixels.
    Large,
}

/// The colours of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Colors {
    /// White text on the dark box.
    WhiteOnDark,
    /// Yellow text on the dark box.
    YellowOnDark,
}

/// The draw commands of a caption, and the outlines that they name (path id 0), as the
/// sampler's: `u32` words, a number as the bits of an `f32`.
#[derive(Debug, Default, PartialEq)]
pub struct Commands {
    /// The commands.
    pub commands: Vec<u32>,
    /// The outlines.
    pub geometry: Vec<u32>,
}

const LINE_HEIGHT: f64 = 1.35;
/// The height of the picture of a desktop player, in its pixels: the sizes, the padding and the
/// radius are in these pixels.
const PLAYER_HEIGHT: f64 = 860.0;
/// The padding of the box, across and up, in pixels of the player.
const PADDING: (f64, f64) = (12.0, 4.0);
/// The radius of the corners of the box, in pixels of the player.
const RADIUS: f64 = 6.0;
const BOX_OPACITY: f64 = 0xc7 as f64 / 255.0;
/// The pixels of the player in one unit of the frame.
const PIXELS: f64 = SCALE * PLAYER_HEIGHT / PIXEL_HEIGHT as f64;
/// The height in CSS pixels of the player that shows the caption as the export draws it (the
/// sizes of [`PLAYER_HEIGHT`] in the frame). A player of another height shows it at the same CSS
/// size.
pub const EXPORT_HEIGHT: f64 = 1080.0;
/// The widest box on a small player, as a share of the width of the frame.
const WIDEST: f64 = 0.9;

/// The text and the dim words of `colors`.
fn inks(colors: Colors) -> (Color, Color) {
    match colors {
        Colors::WhiteOnDark => (Color::hex("#ffffff"), Color::hex("#b8bcc4")),
        Colors::YellowOnDark => (Color::hex("#ffe14d"), Color::hex("#b8a64a")),
    }
}

/// The caption block of `lines` (as the engine breaks them) over the frame, in `size` and
/// `colors`, for a picture `height` CSS pixels high on the screen ([`EXPORT_HEIGHT`] for the
/// export). With `mark`, the word of that index (in the order of the words of the lines) is in
/// the colour of the text and the other words are dimmer.
pub fn picture(
    lines: &[&str],
    size: Size,
    colors: Colors,
    mark: Option<u32>,
    height: f64,
) -> Commands {
    let lines: Vec<&str> = lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    if lines.is_empty() {
        return Commands::default();
    }
    let px = match size {
        Size::Small => 15.0,
        Size::Medium => 18.0,
        Size::Large => 24.0,
    };
    // The pixels of the 860 picture per CSS pixel of the screen, as a factor of the sizes: 1 at
    // the export's height.
    let zoom = EXPORT_HEIGHT / height.max(1.0);
    // In units of the frame, y up.
    let em = px / PIXELS * zoom;
    let padding = (PADDING.0 / PIXELS * zoom, PADDING.1 / PIXELS * zoom);
    let face = house_normal();
    let mut shaped = lines.iter().map(|l| extent(l, face)).collect::<Vec<_>>();
    // On a small player, the words break into lines that fit the frame.
    let limit = (WIDEST * PIXEL_WIDTH as f64 / SCALE - 2.0 * padding.0) / em;
    let broken;
    let mut lines = lines;
    if shaped.iter().any(|s| s.width > limit) {
        let words: Vec<&str> = lines.iter().flat_map(|l| l.split_whitespace()).collect();
        broken = fill_lines(&mut Widths::new(&words, face, limit));
        lines = broken.iter().map(String::as_str).collect();
        shaped = lines.iter().map(|l| extent(l, face)).collect::<Vec<_>>();
    }
    let widest = shaped.iter().map(|s| s.width).fold(0.0, f64::max) * em;
    let (above, below) =
        shaped.iter().fold((0.0, 0.0), |(a, b): (f64, f64), s| (a.max(s.height), b.max(s.depth)));
    let line_height = LINE_HEIGHT * em;
    let (w, h) = (widest + 2.0 * padding.0, lines.len() as f64 * line_height + 2.0 * padding.1);
    let frame = f64::from(PIXEL_HEIGHT);
    let bottom = (0.08 - 0.5) * frame / SCALE;
    let backdrop = rounded_rectangle(w, h, RADIUS / PIXELS * zoom)
        .set_fill(BLACK, BOX_OPACITY)
        .set_stroke_parts(None, Some(0.0), Some(0.0))
        .move_to([0.0, bottom + h / 2.0]);
    let (ink, dim) = inks(colors);
    let mut mobs = vec![backdrop];
    let mut index = 0;
    for (row, (line, s)) in lines.iter().zip(&shaped).enumerate() {
        let words: Vec<(usize, &str)> = line
            .char_indices()
            .filter(|&(i, c)| !c.is_whitespace() && (i == 0 || line[..i].ends_with(' ')))
            .map(|(i, _)| (i, &line[i..]))
            .collect();
        let count = words.len() as u32;
        let marked = mark.and_then(|m| m.checked_sub(index)).filter(|&m| m < count);
        // The bytes of the marked word.
        let bright = marked.map_or(0..0, |m| {
            let (at, rest) = words[m as usize];
            at..at + rest.find(' ').unwrap_or(rest.len())
        });
        let base = if mark.is_some() { dim } else { ink };
        let color = |at: usize| if bright.contains(&at) { ink } else { base };
        let text = text_line(line, em / EM_PER_SIZE, face, color);
        // The ink of the lines is centred in each line, on one baseline for the lines.
        let centre = bottom + h - padding.1 - (row as f64 + 0.5) * line_height;
        let baseline = centre - (above - below) / 2.0 * em;
        mobs.push(text.move_to([0.0, baseline + (s.height - s.depth) / 2.0 * em]));
        index += count;
    }
    let mut recording = Recording::oracle();
    recording.frame(&mobs);
    let scene = recording.scene_bytes([0.0, 0.0, 0.0]);
    let frame = Sampler::new(scene).expect("a recorded scene").owned_text_frame(0);
    let (commands, geometry) = aula_scene::overlay(&frame);
    Commands { commands, geometry }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_scene::sample::op;

    /// The widest line of a caption block of the engine, in ems.
    const LINE_EMS: f64 = 21.0;

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &Commands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        let mut out = Vec::new();
        let mut i = 0;
        while i < c.commands.len() {
            let f = &c.commands[i..];
            assert_eq!(f[1], 0, "every outline is in the geometry of the overlay");
            if f[0] == op::FILL {
                let n = |k: usize| float(f[k]);
                out.push((
                    f[2] as usize,
                    [n(3), n(4), n(5), n(6), n(7), n(8)],
                    [n(9), n(10), n(11), n(12)],
                ));
            }
            i += if f[0] == op::FILL { 13 } else { 15 };
        }
        out
    }

    /// The x and y of the points of the outline at `at`, under the transform `m`.
    fn points(c: &Commands, at: usize, m: [f64; 6]) -> Vec<(f64, f64)> {
        let g = &c.geometry;
        let mut out = Vec::new();
        let mut i = at + 1;
        for _ in 0..g[at] {
            let n = g[i] as usize;
            out.extend((0..n).map(|k| {
                let (x, y) = (float(g[i + 2 + 2 * k]), float(g[i + 3 + 2 * k]));
                (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
            }));
            i += 2 + 2 * n;
        }
        out
    }

    /// The left, top, right and bottom of the points of the FILL `f`.
    fn bounds(c: &Commands, f: &(usize, [f64; 6], [f64; 4])) -> [f64; 4] {
        points(c, f.0, f.1)
            .iter()
            .fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |[l, t, r, b], &(x, y)| {
                [l.min(x), t.min(y), r.max(x), b.max(y)]
            })
    }

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.05
    }

    /// `px` pixels of the desktop player in pixels of the scene.
    fn player(px: f64) -> f64 {
        px * 480.0 / 860.0
    }

    #[test]
    fn one_rounded_box_centred_above_the_bottom_with_the_lines_in_it() {
        let c = picture(
            &["A square", "with sides of one."],
            Size::Medium,
            Colors::WhiteOnDark,
            None,
            EXPORT_HEIGHT,
        );
        let f = fills(&c);
        // The box, then a fill for each glyph.
        assert_eq!(f.len(), 1 + "Asquarewithsidesofone.".len());
        assert!(near(f[0].2[3], 0xc7 as f64 / 255.0) && f[0].2[..3] == [0.0; 3]);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        // Centred, its bottom 8 % of 480 above the bottom, two line boxes and the padding high.
        assert!(near(left + right, 854.0), "{left} {right}");
        assert!(near(bottom, 480.0 - 38.4), "{bottom}");
        assert!(near(bottom - top, player(2.0 * 1.35 * 18.0 + 8.0)), "{top} {bottom}");
        for glyph in &f[1..] {
            let [l, t, r, b] = bounds(&c, glyph);
            assert!(l > left && r < right && t > top && b < bottom);
            assert_eq!(glyph.2, [1.0, 1.0, 1.0, 1.0]);
        }
        // The two lines on two baselines, a line height apart: "A" and "w" sit on them.
        let (a, w) = (bounds(&c, &f[1]), bounds(&c, &f[8]));
        assert!(near(w[3] - a[3], player(1.35 * 18.0)), "{a:?} {w:?}");
    }

    #[test]
    fn the_size_the_colours_and_the_mark_of_the_spoken_word() {
        let height = |size| {
            let c = picture(&["One line."], size, Colors::WhiteOnDark, None, EXPORT_HEIGHT);
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            bottom - top
        };
        assert!(near(height(Size::Small), player(1.35 * 15.0 + 8.0)));
        assert!(near(height(Size::Large), player(1.35 * 24.0 + 8.0)));
        let c = picture(
            &["One two three."],
            Size::Medium,
            Colors::YellowOnDark,
            Some(1),
            EXPORT_HEIGHT,
        );
        let colors: Vec<[f64; 3]> =
            fills(&c)[1..].iter().map(|(_, _, c)| [c[0], c[1], c[2]]).collect();
        let is = |a: [f64; 3], b: Color| {
            a.iter().zip([b.r, b.g, b.b]).all(|(x, y)| (x - y).abs() < 1e-3)
        };
        let (ink, dim) = inks(Colors::YellowOnDark);
        // "One" dim, "two" in the ink, "three." dim.
        assert!(colors[..3].iter().all(|&c| is(c, dim)));
        assert!(colors[3..6].iter().all(|&c| is(c, ink)));
        assert!(colors[6..].iter().all(|&c| is(c, dim)));
        // No text, no commands.
        assert_eq!(
            picture(&[], Size::Medium, Colors::WhiteOnDark, None, EXPORT_HEIGHT),
            Commands::default()
        );
    }

    #[test]
    fn lines_with_no_grammar_break_at_the_first_fit() {
        let words = aula_stage::words("A square with sides of one unit has an area of one.");
        assert_eq!(
            fill_lines(&mut Widths::new(&words, house_normal(), LINE_EMS)),
            ["A square", "with sides of one unit has an area of one."]
        );
    }

    #[test]
    fn the_box_of_two_long_lines_at_the_large_size_is_in_the_caption_band_and_the_frame() {
        // Two lines as wide as a line can be: the large size scales them, and breaks nothing.
        let mut line: Vec<&str> = Vec::new();
        loop {
            line.push("mmmmmmmmmm");
            if extent(&line.join(" "), house_normal()).width > LINE_EMS {
                line.pop();
                break;
            }
        }
        let line = line.join(" ");
        let c = picture(&[&line, &line], Size::Large, Colors::WhiteOnDark, None, EXPORT_HEIGHT);
        let f = fills(&c);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        let band = 480.0 - aula_mobject::CAPTION_BAND * SCALE;
        assert!(top >= band && bottom <= 480.0, "{top} {bottom}");
        assert!(left >= 0.0 && right <= 854.0);
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert_eq!(baselines.len(), 2, "two lines, not more");
    }

    #[test]
    fn the_text_has_the_same_css_size_on_a_phone_and_in_full_screen() {
        // The height of a line in CSS pixels: the scene pixels of the box times the CSS pixels
        // of one scene pixel at that player height. At 1080 it is today's size of a 1080 player.
        let one = &["One line."];
        let css = |height: f64| {
            let c = picture(one, Size::Medium, Colors::WhiteOnDark, None, height);
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            (bottom - top) * height / 480.0
        };
        let reference = 1.35 * 18.0 * 1080.0 / 860.0 + 8.0 * 1080.0 / 860.0;
        for height in [300.0, 860.0, 1080.0, 2160.0] {
            assert!((css(height) - reference).abs() < 0.05, "{height}: {}", css(height));
        }
    }

    #[test]
    fn on_a_small_player_the_words_break_into_lines_that_fit_the_frame() {
        let long = &["The sun spreads through the quiet shade of the row", "and waits."];
        let c = picture(long, Size::Large, Colors::WhiteOnDark, None, 300.0);
        let f = fills(&c);
        let [left, _, right, _] = bounds(&c, &f[0]);
        assert!(left >= 0.05 * 854.0 - 0.5 && right <= 0.95 * 854.0 + 0.5, "{left} {right}");
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert!(baselines.len() > 2, "{baselines:?}");
    }
}
