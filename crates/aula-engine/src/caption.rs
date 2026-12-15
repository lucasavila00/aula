//! The caption of the player and of the export: one caption block as draw commands over the
//! frame, in the pixels of the scene (854×480), in the format of the sampler's commands. The
//! player paints them with Canvas 2D after the frame, and the export with vello_cpu, as each
//! paints a frame. Each is one FILL with path id 0: the rounded box, then one FILL for each word,
//! so a word can show in the colour of the spoken word.
//!
//! The look: the house font; the size small 15, medium 18 or large 24 pixels; the line height
//! 1.35; the lines centred; the box black at the opacity 0xc7 / 255, with the padding 4 by 12 and
//! the radius 6, its bottom edge 8 % of the height (16 pixels at least) above the bottom of the
//! frame. White text or yellow text; with a mark, the other words are dimmer.

use aula_mobject::text::{FaceStyle, FontError, HOUSE, line_metrics, shape_text};
use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH};

/// The size of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Size {
    Small,
    Medium,
    Large,
}

/// The colours of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Colors {
    WhiteOnDark,
    YellowOnDark,
}

/// The draw commands of a caption, and the outlines that they name (path id 0), as the
/// sampler's: `u32` words, a number as the bits of an `f32`.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Commands {
    pub(crate) commands: Vec<u32>,
    pub(crate) geometry: Vec<u32>,
}

const FILL: u32 = 1;
const LINE_HEIGHT: f64 = 1.35;
const PADDING: (f64, f64) = (12.0, 4.0);
const RADIUS: f64 = 6.0;
const BOX: [f64; 4] = [0.0, 0.0, 0.0, 0xc7 as f64 / 255.0];
/// The circle's handle of a quarter arc as a cubic.
const KAPPA: f64 = 0.552_284_749_830_793_6;

fn rgb(hex: u32) -> [f64; 3] {
    [hex >> 16, hex >> 8, hex].map(|c| f64::from(c & 0xff) / 255.0)
}

/// The text and the dim words of `colors`.
fn inks(colors: Colors) -> ([f64; 3], [f64; 3]) {
    match colors {
        Colors::WhiteOnDark => (rgb(0xffffff), rgb(0xb8bcc4)),
        Colors::YellowOnDark => (rgb(0xffe14d), rgb(0xb8a64a)),
    }
}

/// The outlines of an SVG path of `shape_text` (`M x y`, `C x y x y x y`, `Z`) as one outline of
/// the commands: the number of paths, then for each its number of points, 1 when closed, and
/// the points.
fn outline(glyphs: &[String], out: &mut Vec<u32>) {
    let mut paths: Vec<(bool, Vec<f32>)> = Vec::new();
    for glyph in glyphs {
        let mut numbers = String::new();
        let flush = |numbers: &mut String, paths: &mut Vec<(bool, Vec<f32>)>| {
            if let Some((_, points)) = paths.last_mut() {
                points.extend(numbers.split_whitespace().filter_map(|n| n.parse::<f32>().ok()));
            }
            numbers.clear();
        };
        for c in glyph.chars() {
            match c {
                'M' => {
                    flush(&mut numbers, &mut paths);
                    paths.push((false, Vec::new()));
                }
                'C' => {
                    flush(&mut numbers, &mut paths);
                    numbers.push(' ');
                }
                'Z' => {
                    flush(&mut numbers, &mut paths);
                    if let Some(last) = paths.last_mut() {
                        last.0 = true;
                    }
                }
                c => numbers.push(c),
            }
        }
        flush(&mut numbers, &mut paths);
    }
    out.push(paths.len() as u32);
    for (closed, points) in paths {
        out.push((points.len() / 2) as u32);
        out.push(u32::from(closed));
        out.extend(points.iter().map(|p| p.to_bits()));
    }
}

/// A rounded rectangle from (`x0`, `y0`) to (`x1`, `y1`) with corners of radius `r`, as one
/// outline (y down).
fn rounded(x0: f64, y0: f64, x1: f64, y1: f64, r: f64, out: &mut Vec<u32>) {
    let k = r * (1.0 - KAPPA);
    let points = [
        (x0 + r, y0),
        (x1 - r, y0),
        (x1 - r, y0),
        (x1 - r, y0),
        (x1 - k, y0),
        (x1, y0 + k),
        (x1, y0 + r),
        (x1, y1 - r),
        (x1, y1 - r),
        (x1, y1 - r),
        (x1, y1 - k),
        (x1 - k, y1),
        (x1 - r, y1),
        (x0 + r, y1),
        (x0 + r, y1),
        (x0 + r, y1),
        (x0 + k, y1),
        (x0, y1 - k),
        (x0, y1 - r),
        (x0, y0 + r),
        (x0, y0 + r),
        (x0, y0 + r),
        (x0, y0 + k),
        (x0 + k, y0),
        (x0 + r, y0),
    ];
    out.extend([1, points.len() as u32, 1]);
    for (x, y) in points {
        out.extend([(x as f32).to_bits(), (y as f32).to_bits()]);
    }
}

/// One FILL of the outline at `at` with the transform `m` in `color` at `opacity`.
fn fill(out: &mut Vec<u32>, at: usize, m: [f64; 6], color: [f64; 3], opacity: f64) {
    out.extend([FILL, 0, at as u32]);
    out.extend(m.iter().chain(&color).chain([&opacity]).map(|x| (*x as f32).to_bits()));
}

/// The caption `text` (lines joined with `\n`) in `size` and `colors`. With `mark`, the word
/// of that index (in the order of the words of the text) is in the colour of the text and the
/// other words are dimmer.
pub(crate) fn caption(
    text: &str,
    size: Size,
    colors: Colors,
    mark: Option<u32>,
) -> Result<Commands, FontError> {
    let mut out = Commands::default();
    if text.trim().is_empty() {
        return Ok(out);
    }
    let px = match size {
        Size::Small => 15.0,
        Size::Medium => 18.0,
        Size::Large => 24.0,
    };
    let (w, h) = (f64::from(PIXEL_WIDTH), f64::from(PIXEL_HEIGHT));
    let face = FaceStyle { font: Some(HOUSE.to_string()), ..Default::default() };
    let (ascent, descent) = line_metrics(&face)?;
    let line_height = LINE_HEIGHT * px;
    let lines: Vec<&str> = text.split('\n').collect();
    let widths = lines
        .iter()
        .map(|l| Ok(shape_text(l, &face)?.width * px))
        .collect::<Result<Vec<_>, _>>()?;
    let widest = widths.iter().copied().fold(0.0, f64::max);
    let (box_w, box_h) =
        (widest + 2.0 * PADDING.0, lines.len() as f64 * line_height + 2.0 * PADDING.1);
    let bottom = h - (0.08 * h).max(16.0);
    let (x0, y0) = ((w - box_w) / 2.0, bottom - box_h);
    rounded(x0, y0, x0 + box_w, bottom, RADIUS, &mut out.geometry);
    fill(&mut out.commands, 0, [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], [BOX[0], BOX[1], BOX[2]], BOX[3]);
    let (ink, dim) = inks(colors);
    // CSS centres the content box of the font (ascent + descent) in each line box.
    let lead = (line_height - (ascent + descent) * px) / 2.0;
    let mut index = 0;
    for (row, (line, width)) in lines.iter().zip(&widths).enumerate() {
        let left = (w - width) / 2.0;
        let baseline = y0 + PADDING.1 + row as f64 * line_height + lead + ascent * px;
        let mut start = 0;
        for word in line.split(' ') {
            if !word.is_empty() {
                let pen = shape_text(&line[..start], &face)?.width * px;
                let at = out.geometry.len();
                outline(&shape_text(word, &face)?.glyphs, &mut out.geometry);
                let color = if mark.is_none_or(|m| m == index) { ink } else { dim };
                fill(&mut out.commands, at, [px, 0.0, 0.0, -px, left + pen, baseline], color, 1.0);
                index += 1;
            }
            start += word.len() + 1;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &Commands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        c.commands
            .chunks(13)
            .map(|f| {
                assert_eq!((f[0], f[1]), (FILL, 0));
                let n = |k: usize| float(f[k]);
                (f[2] as usize, [n(3), n(4), n(5), n(6), n(7), n(8)], [n(9), n(10), n(11), n(12)])
            })
            .collect()
    }

    /// The x and y of the points of the outline at `at`.
    fn points(c: &Commands, at: usize) -> Vec<(f64, f64)> {
        let g = &c.geometry;
        let mut out = Vec::new();
        let mut i = at + 1;
        for _ in 0..g[at] {
            let n = g[i] as usize;
            out.extend((0..n).map(|k| (float(g[i + 2 + 2 * k]), float(g[i + 3 + 2 * k]))));
            i += 2 + 2 * n;
        }
        out
    }

    #[test]
    fn one_rounded_box_centred_above_the_bottom_with_a_fill_for_each_word() {
        let c = caption("A square\nwith sides of one.", Size::Medium, Colors::WhiteOnDark, None)
            .unwrap();
        let f = fills(&c);
        // The box, then the six words.
        assert_eq!(f.len(), 7);
        assert_eq!(f[0].2, [0.0, 0.0, 0.0, f64::from((0xc7 as f32) / 255.0)]);
        let corners = points(&c, 0);
        let (xs, ys): (Vec<f64>, Vec<f64>) = corners.iter().copied().unzip();
        let (left, right) =
            (xs.iter().copied().fold(f64::MAX, f64::min), xs.iter().copied().fold(0.0, f64::max));
        let (top, bottom) =
            (ys.iter().copied().fold(f64::MAX, f64::min), ys.iter().copied().fold(0.0, f64::max));
        // Centred, its bottom 8 % of 480 above the bottom, two line boxes and the padding high.
        assert!((left + right - 854.0).abs() < 1e-3);
        assert!((bottom - (480.0 - 38.4)).abs() < 1e-3);
        assert!((bottom - top - (2.0 * 1.35 * 18.0 + 8.0)).abs() < 1e-3);
        // The words: in the colour of the text, at the size, inside the box, on two baselines.
        let baselines: Vec<f64> = f[1..].iter().map(|(_, m, _)| m[5]).collect();
        assert_eq!(baselines[0], baselines[1]);
        assert!((baselines[2] - baselines[0] - 1.35 * 18.0).abs() < 1e-3);
        for (_, m, color) in &f[1..] {
            assert_eq!((m[0], m[3]), (18.0, -18.0));
            assert!(m[4] > left && m[5] < bottom && m[5] > top);
            assert_eq!(*color, [1.0, 1.0, 1.0, 1.0]);
        }
    }

    #[test]
    fn the_size_the_colours_and_the_mark_of_the_spoken_word() {
        let height = |size| {
            let c = caption("One line.", size, Colors::WhiteOnDark, None).unwrap();
            let ys: Vec<f64> = points(&c, 0).iter().map(|p| p.1).collect();
            ys.iter().copied().fold(0.0, f64::max) - ys.iter().copied().fold(f64::MAX, f64::min)
        };
        assert!((height(Size::Small) - (1.35 * 15.0 + 8.0)).abs() < 1e-3);
        assert!((height(Size::Large) - (1.35 * 24.0 + 8.0)).abs() < 1e-3);
        let c = caption("One two three.", Size::Medium, Colors::YellowOnDark, Some(1)).unwrap();
        let colors: Vec<[f64; 3]> =
            fills(&c)[1..].iter().map(|(_, _, c)| [c[0], c[1], c[2]]).collect();
        let near = |a: [f64; 3], b: [f64; 3]| a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-6);
        assert!(near(colors[1], rgb(0xffe14d)));
        assert!(near(colors[0], rgb(0xb8a64a)) && near(colors[2], rgb(0xb8a64a)));
        // No text, no commands.
        assert_eq!(
            caption("", Size::Medium, Colors::WhiteOnDark, None).unwrap(),
            Commands::default()
        );
    }
}
