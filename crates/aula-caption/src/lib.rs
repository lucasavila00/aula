//! # What it is
//!
//! The captions of a video: which words each one shows and when, and its picture. It is a caption library, as `libass` is,
//! but for the videos of aula: it makes the captions and draws them. It knows the words of a video (chapter, paragraph, word)
//! and of a caption (block, line, outline). A block has one or two lines.
//!
//! It is one crate because the lines of a block and its picture need the same widths of the words and the same outlines.
//!
//! **Captions are under our control.** aula decides where a line breaks, the spacing and the timing.
//!
//! **A caption has proper line breaks.** A person reads a line at once, so a line keeps the words that belong together:
//! "es siempre ciento ochenta grados", and not "ciento" at the end of a line and "ochenta" at the start of the next one. A
//! break by the width alone cannot do this. So `grammar` has a list of the small words of each language, such as "the" and
//! "of".
//!
//! # What it refuses
//!
//! - **A font or a text shaper in the picture.** `captioned` shapes the words and saves their outlines, and `picture` reads
//!   only these. A change of the text in `picture` looks right here, and it needs a font.
//! - **A caption file format.** `aula export` writes the `.srt` file from the blocks.
//!
//! Its API has no canvas and no pixel buffer: a picture is a list of draw commands.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `captioned`, with `CaptionedVideo` and `Block` | The blocks of a video, when it is built: their lines, their times, and the outline of each glyph one time |
//! | `picture`, with `CaptionCommands` | A block as the draw commands of a frame, in the pixels of the scene (854×480): the box, the size, the colours, the spoken word, and more lines on a small player |
//! | `REFERENCE_HEIGHT` | The height of the player whose captions the export has |
//! | `two_lines` | A text in one or two lines, with the line break of a caption block. The title on a chapter card breaks with it |
//! | `WordWidths` | A text in lines of a width, with the line break of a caption block. The text of a slide breaks with it |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find where a sentence ends | `aula-script`: the voice pauses there too |
//! | The marks of a text | `aula-text-to-words` |
//! | The time of each word | `aula-script` computes it, and `aula-timing` keeps it |
//! | The frames of an export that show a block | `aula-runtime`, from the times of the block |
//! | The font and its outlines | `aula-mobject` |
//! | Paint the commands | The player with Canvas 2D, and `aula-render` for an export |
//! | The sizes and the colours that a person can choose, as names | `aula-contract` |
//!
//! # The look
//!
//! | Part | Value |
//! | --- | --- |
//! | The font | The house font at the weight 400, whatever the weight of the body text |
//! | The size | Small 15, medium 18, large 24 pixels of a picture 860 pixels high. The medium text of an export is about 2 % of the height |
//! | The lines | Centred, with the line height 1.35 |
//! | The box | Black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels |
//! | The place | The bottom edge is 8 % of the height above the bottom of the frame, inside the caption band (`CAPTION_BAND`) |
//! | The colours | White text or yellow text. With a mark, the spoken word is bold and has the other colour. A line around its letters makes it bold, so no word moves |
//!
//! A player of any height shows the caption at the size of a player that is `REFERENCE_HEIGHT` (1080) CSS pixels high. So
//! small is about 18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When a line is
//! wider than 90 % of a small player, the words of the block break into more lines: the last two
//! break at the best place, and the lines before them are full.

use aula_contract::{CaptionColors, CaptionSize};
use aula_mobject::color::{BLACK, Color};
use aula_mobject::shapes::rounded_path;
use aula_mobject::{P, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_scene::sample::op;

mod captions;
mod grammar;
mod words;

pub use captions::{Block, CaptionedVideo, captioned, two_lines};
pub use words::WordWidths;

use words::{EM, Span, fill_lines, width};

/// The draw commands of a caption, and the outlines that they name (path id 0), as the
/// sampler's: `u32` words, a number as the bits of an `f32`.
#[derive(Debug, Default, PartialEq)]
pub struct CaptionCommands {
    /// The commands.
    pub commands: Vec<u32>,
    /// The outlines.
    pub geometry: Vec<u32>,
}

/// The height of a line, in ems.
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
/// The height of a player, in CSS pixels, at which a caption has the size of an export (the sizes
/// of `PLAYER_HEIGHT` in the frame), whatever the resolution of the export. A player of another
/// height shows it at the same CSS size.
pub const REFERENCE_HEIGHT: f64 = 1080.0;
/// The widest box on a small player, as a share of the width of the frame.
const WIDEST: f64 = 0.9;

/// The two colours of a caption: one for the text, the other for the spoken word.
const WHITE: &str = "#ffffff";
const YELLOW: &str = "#ffe14d";
/// The width of the line around the letters of the spoken word, which makes it bold, in ems.
const BOLD: f64 = 0.05;
/// A round cap and a round join of a `STROKE`: `cap | join << 8`.
const ROUND: u32 = 2 | 2 << 8;

/// The text and the spoken word of `colors`.
fn inks(colors: CaptionColors) -> (Color, Color) {
    let (text, spoken) = match colors {
        CaptionColors::WhiteOnDark => (WHITE, YELLOW),
        CaptionColors::YellowOnDark => (YELLOW, WHITE),
    };
    (Color::hex(text), Color::hex(spoken))
}

impl CaptionCommands {
    /// Fills the outline at word `at` of the geometry with `color`: its origin is at `origin` (units
    /// of the frame, y up, from the centre), and one of its units is `unit` units of the frame.
    fn fill(&mut self, at: u32, unit: f64, origin: P, color: Color, opacity: f64) {
        self.shape(op::FILL, at, unit, origin, color, opacity);
    }

    /// Strokes the outline as [`CaptionCommands::fill`] fills it, with a round line `width` units of the
    /// outline wide.
    fn stroke(&mut self, at: u32, unit: f64, origin: P, color: Color, width: f64) {
        self.shape(op::STROKE, at, unit, origin, color, 1.0);
        self.commands.extend([(width as f32).to_bits(), ROUND]);
    }

    /// The words that a `FILL` and a `STROKE` start with.
    fn shape(&mut self, op: u32, at: u32, unit: f64, origin: P, color: Color, opacity: f64) {
        let scale = unit * SCALE;
        let x = f64::from(PIXEL_WIDTH) / 2.0 + origin[0] * SCALE;
        let y = f64::from(PIXEL_HEIGHT) / 2.0 - origin[1] * SCALE;
        let numbers = [scale, 0.0, 0.0, -scale, x, y, color.r, color.g, color.b, opacity];
        self.commands.extend([op, 0, at]);
        self.commands.extend(numbers.map(|n| (n as f32).to_bits()));
    }

    /// Adds a closed path of `points` to the geometry.
    fn path(&mut self, points: impl ExactSizeIterator<Item = P>) {
        self.geometry.extend([points.len() as u32, 1]);
        self.geometry.extend(points.flatten().map(|n| (n as f32).to_bits()));
    }
}

/// The paths of the outline at `at` of `outlines`: the numbers of the points of each.
fn paths(outlines: &[i32], at: i32) -> impl Iterator<Item = &[[i32; 2]]> {
    let (count, mut rest) = outlines[at as usize..].split_first().expect("an outline");
    (0..*count).map(move |_| {
        let (points, left) = rest[2..].split_at(2 * rest[0] as usize);
        rest = left;
        points.as_chunks().0
    })
}

/// The lowest and the highest x and y of the ink of a line, in units: none for a line with no ink.
fn ink(outlines: &[i32], glyphs: &[[i32; 3]]) -> Option<[[i32; 2]; 2]> {
    let points = glyphs.iter().flat_map(|&[at, x, y]| {
        paths(outlines, at).flatten().map(move |&[px, py]| [x + px, y + py])
    });
    points.map(|p| [p, p]).reduce(|[lo, hi], [p, _]| {
        [[lo[0].min(p[0]), lo[1].min(p[1])], [hi[0].max(p[0]), hi[1].max(p[1])]]
    })
}

/// The caption block of the shape `shape` ([`Block::shape`]) with the outlines `outlines` of its
/// video ([`CaptionedVideo::outlines`]), over the frame, in `size` and `colors`, for a picture
/// `height` CSS pixels high on the screen ([`REFERENCE_HEIGHT`] for the export). The commands are in
/// the pixels of the scene (854×480). With `mark`, the word of that index (in the order of
/// the words of the lines) is bold and in the colour of the spoken word. The other words and the
/// place of each word are as with no mark.
pub fn picture(
    outlines: &[i32],
    shape: &[i32],
    size: CaptionSize,
    colors: CaptionColors,
    mark: Option<u32>,
    height: f64,
) -> CaptionCommands {
    let block = words::read(shape);
    let mut out = CaptionCommands::default();
    let px = match size {
        CaptionSize::Small => 15.0,
        CaptionSize::Medium => 18.0,
        CaptionSize::Large => 24.0,
    };
    // The pixels of the 860 picture per CSS pixel of the screen, as a factor of the sizes: 1 at
    // the export's height.
    let zoom = REFERENCE_HEIGHT / height.max(1.0);
    // In units of the frame, y up.
    let em = px / PIXELS * zoom;
    let padding = (PADDING.0 / PIXELS * zoom, PADDING.1 / PIXELS * zoom);
    let words: Vec<_> = block.iter().flatten().collect();
    let spans: Vec<Span> = words.iter().map(|w| w.span).collect();
    let mut from = 0;
    let mut lines: Vec<_> = block
        .iter()
        .map(|line| {
            from += line.len();
            from - line.len()..from
        })
        .collect();
    // On a small player, the words break into lines that fit the frame.
    let limit = (WIDEST * f64::from(PIXEL_WIDTH) / SCALE - 2.0 * padding.0) / em;
    if lines.iter().any(|line| width(&spans[line.clone()]) > limit) {
        lines = fill_lines(&spans, limit);
    }
    if words.is_empty() {
        return out;
    }
    // The glyphs of each line, from the start of the line, and its ink.
    let shaped: Vec<_> = lines
        .iter()
        .map(|line| {
            let mut pen = 0;
            let mut glyphs = Vec::new();
            for word in &words[line.clone()] {
                glyphs.extend(word.glyphs.iter().map(|&[at, x, y]| [at, pen + x, y]));
                pen += word.span.width + word.span.gap;
            }
            let ink = ink(outlines, &glyphs).unwrap_or_default();
            (glyphs, ink)
        })
        .collect();
    let widest = lines.iter().map(|l| width(&spans[l.clone()])).fold(0.0, f64::max) * em;
    let above = shaped.iter().map(|(_, ink)| ink[1][1]).fold(0, i32::max);
    let below = shaped.iter().map(|(_, ink)| -ink[0][1]).fold(0, i32::max);
    let line_height = LINE_HEIGHT * em;
    let (w, h) = (widest + 2.0 * padding.0, lines.len() as f64 * line_height + 2.0 * padding.1);
    let bottom = (0.08 - 0.5) * f64::from(PIXEL_HEIGHT) / SCALE;
    let backdrop = rounded_path(w, h, RADIUS / PIXELS * zoom);
    out.geometry.push(1);
    let points: Vec<P> = backdrop
        .subpaths
        .iter()
        .flat_map(|s| std::iter::once(s.start).chain(s.curves.iter().copied().flatten()))
        .collect();
    out.path(points.into_iter());
    out.fill(0, 1.0, [0.0, bottom + h / 2.0], BLACK, BOX_OPACITY);
    let (text, spoken) = inks(colors);
    let unit = em / EM;
    // Where each outline is in the geometry: a glyph that shows two times is there one time.
    let mut placed: Vec<(i32, u32)> = Vec::new();
    for (row, (line, (glyphs, ink))) in lines.iter().zip(&shaped).enumerate() {
        // The ink of a line is centred across. The lines are on one baseline each, the same place
        // in each line, so that the ink of the highest and the lowest letter is centred up.
        let centre = bottom + h - padding.1 - (row as f64 + 0.5) * line_height;
        let baseline = centre - f64::from(above - below) / 2.0 * unit;
        let left = -f64::from(ink[0][0] + ink[1][0]) / 2.0 * unit;
        let of_word = line.clone().flat_map(|i| words[i].glyphs.iter().map(move |_| i));
        for (&[at, x, y], word) in glyphs.iter().zip(of_word) {
            let known = placed.iter().find(|(outline, _)| *outline == at).map(|(_, word)| *word);
            let geometry = known.unwrap_or_else(|| {
                let start = out.geometry.len() as u32;
                out.geometry.push(outlines[at as usize] as u32);
                for points in paths(outlines, at) {
                    out.path(points.iter().map(|p| p.map(f64::from)));
                }
                placed.push((at, start));
                start
            });
            let origin = [left + f64::from(x) * unit, baseline + f64::from(y) * unit];
            if mark.is_some_and(|m| m as usize == word) {
                out.fill(geometry, unit, origin, spoken, 1.0);
                out.stroke(geometry, unit, origin, spoken, BOLD * EM);
            } else {
                out.fill(geometry, unit, origin, text, 1.0);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::words::{Outlines, shape};
    use aula_contract::NarrationLanguage;
    use aula_mobject::fonts::house_normal;

    /// The widest line of a caption block of the engine, in ems.
    const LINE_EMS: f64 = 21.0;

    /// The picture of the caption block of `lines`.
    fn picture(
        lines: &[&str],
        size: CaptionSize,
        colors: CaptionColors,
        mark: Option<u32>,
        height: f64,
    ) -> CaptionCommands {
        let words: Vec<&str> = lines.iter().flat_map(|l| l.split_whitespace()).collect();
        let shaped = shape(&words, &[0], NarrationLanguage::En, house_normal());
        let mut rest = &shaped[..];
        let lines = lines.iter().map(|l| {
            let (line, left) = rest.split_at(l.split_whitespace().count());
            rest = left;
            line
        });
        let mut outlines = Outlines::default();
        let block = outlines.block(&lines.collect::<Vec<_>>());
        super::picture(&outlines.into_numbers(), &block, size, colors, mark, height)
    }

    /// The widths of the words of `text`.
    fn spans(text: &str) -> Vec<Span> {
        let words: Vec<&str> = text.split_whitespace().collect();
        words::spans(&shape(&words, &[0], NarrationLanguage::En, house_normal()))
    }

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &CaptionCommands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        shapes(c, op::FILL)
    }

    /// The commands `wanted` (`FILL` or `STROKE`) of `c`, as [`fills`].
    fn shapes(c: &CaptionCommands, wanted: u32) -> Vec<(usize, [f64; 6], [f64; 4])> {
        let mut out = Vec::new();
        let mut i = 0;
        while i < c.commands.len() {
            let f = &c.commands[i..];
            assert_eq!(f[1], 0, "every outline is in the geometry of the overlay");
            if f[0] == wanted {
                let n = |k: usize| float(f[k]);
                out.push((
                    f[2] as usize,
                    [n(3), n(4), n(5), n(6), n(7), n(8)],
                    [n(9), n(10), n(11), n(12)],
                ));
            }
            i += if f[0] == op::FILL { op::FILL_WORDS } else { op::STROKE_WORDS } as usize;
        }
        out
    }

    /// The x and y of the points of the outline at `at`, under the transform `m`.
    fn points(c: &CaptionCommands, at: usize, m: [f64; 6]) -> Vec<(f64, f64)> {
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
    fn bounds(c: &CaptionCommands, f: &(usize, [f64; 6], [f64; 4])) -> [f64; 4] {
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
            CaptionSize::Medium,
            CaptionColors::WhiteOnDark,
            None,
            REFERENCE_HEIGHT,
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
    fn the_size_of_the_box() {
        let height = |size| {
            let c =
                picture(&["One line."], size, CaptionColors::WhiteOnDark, None, REFERENCE_HEIGHT);
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            bottom - top
        };
        assert!(near(height(CaptionSize::Small), player(1.35 * 15.0 + 8.0)));
        assert!(near(height(CaptionSize::Large), player(1.35 * 24.0 + 8.0)));
        // No text, no commands.
        assert_eq!(
            picture(&[], CaptionSize::Medium, CaptionColors::WhiteOnDark, None, REFERENCE_HEIGHT),
            CaptionCommands::default()
        );
    }

    #[test]
    fn the_spoken_word_is_bold_in_the_other_colour_and_no_word_moves() {
        let is = |c: [f64; 4], b: &str| {
            let b = Color::hex(b);
            c.iter().zip([b.r, b.g, b.b, 1.0]).all(|(x, y)| (x - y).abs() < 1e-3)
        };
        for (colors, text, spoken) in [
            (CaptionColors::WhiteOnDark, "#ffffff", "#ffe14d"),
            (CaptionColors::YellowOnDark, "#ffe14d", "#ffffff"),
        ] {
            let of = |mark| {
                picture(&["One two three."], CaptionSize::Medium, colors, mark, REFERENCE_HEIGHT)
            };
            let (plain, marked) = (of(None), of(Some(1)));
            // The same outlines at the same places, the box included.
            assert_eq!(marked.geometry, plain.geometry);
            let (before, after) = (fills(&plain), fills(&marked));
            let places = |f: &[(usize, [f64; 6], [f64; 4])]| {
                f.iter().map(|&(at, m, _)| (at, m)).collect::<Vec<_>>()
            };
            assert_eq!(places(&after), places(&before));
            // "two" has the other colour; "One" and "three." have the colour of the text.
            assert!(before[1..].iter().all(|f| is(f.2, text)));
            assert!(after[1..4].iter().chain(&after[7..]).all(|f| is(f.2, text)));
            assert!(after[4..7].iter().all(|f| is(f.2, spoken)));
            // A line around each letter of "two", and around no other letter.
            assert_eq!(shapes(&plain, op::STROKE), []);
            assert_eq!(shapes(&marked, op::STROKE), after[4..7]);
        }
    }

    #[test]
    fn a_small_player_breaks_a_line_at_the_best_grammatical_boundary() {
        for (one, two) in [
            ("A square with sides of one unit", "has an area of one."),
            ("The area grows very fast —", "the side grows slowly at first."),
        ] {
            let line = format!("{one} {two}");
            let c = picture(&[&line], CaptionSize::Medium, CaptionColors::WhiteOnDark, None, 300.0);
            let glyphs = &fills(&c)[1..];
            let first = glyphs.iter().filter(|g| near(g.1[5], glyphs[0].1[5])).count();
            let letters = |text: &str| text.chars().filter(|c| *c != ' ').count();
            assert_eq!((first, glyphs.len()), (letters(one), letters(&line)), "{line}");
        }
    }

    #[test]
    fn the_width_of_a_line_is_the_width_of_its_text_in_one_piece() {
        for text in
            ["To AV, Ty. “We” f(x) = 3–4", "Une vélocité: ângulo, ñandú", "sin α ≤ β ˈwɜːd ok"]
        {
            let whole = aula_mobject::text::text_width(text, house_normal());
            assert!((width(&spans(text)) - whole).abs() < 2e-3, "{text}");
        }
    }

    #[test]
    fn the_box_of_two_long_lines_at_the_large_size_is_in_the_caption_band_and_the_frame() {
        // Two lines as wide as a line can be: the large size scales them, and breaks nothing.
        let mut line: Vec<&str> = Vec::new();
        loop {
            line.push("mmmmmmmmmm");
            if width(&spans(&line.join(" "))) > LINE_EMS {
                line.pop();
                break;
            }
        }
        let line = line.join(" ");
        let c = picture(
            &[&line, &line],
            CaptionSize::Large,
            CaptionColors::WhiteOnDark,
            None,
            REFERENCE_HEIGHT,
        );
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
            let c = picture(one, CaptionSize::Medium, CaptionColors::WhiteOnDark, None, height);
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
        let c = picture(long, CaptionSize::Large, CaptionColors::WhiteOnDark, None, 300.0);
        let f = fills(&c);
        let [left, _, right, _] = bounds(&c, &f[0]);
        assert!(left >= 0.05 * 854.0 - 0.5 && right <= 0.95 * 854.0 + 0.5, "{left} {right}");
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert!(baselines.len() > 2, "{baselines:?}");
    }
}
