//! Text as glyph outlines in the vendored house font, Nunito Sans (SIL OFL, the same
//! files in `crates/aula-core/fonts/`), shaped with rustybuzz
//! (kerning on, ligatures off, as Manim's `Text` asks Pango). `m.Code` uses the same path
//! with the vendored monospace font, JetBrains Mono (SIL OFL).
//!
//! [`text`] makes a [`Kind::Text`] node whose children are one filled shape per glyph,
//! centred on the origin. Sizes match Manim's `Text(font_size=...)`: [`EM_PER_SIZE`] is
//! calibrated so that a capital H at size 21 is as tall as in Manim.

use std::sync::OnceLock;

use rustybuzz::ttf_parser::OutlineBuilder;
use rustybuzz::{Face, Feature, UnicodeBuffer};

use crate::color::Color;
use crate::geometry::P;
use crate::mobject::{Kind, Mob, Style, TextInfo};
use crate::path::{Path, Subpath, straight};

static REGULAR: &[u8] = include_bytes!("../fonts/NunitoSans-Regular.ttf");
static SEMIBOLD: &[u8] = include_bytes!("../fonts/NunitoSans-SemiBold.ttf");
static MONO: &[u8] = include_bytes!("../fonts/JetBrainsMono-Regular.ttf");

/// Frame units per em, per point of font size. Manim's `T("H", 21)` is 0.2057 units
/// tall; Nunito Sans caps are 705/1000 em.
pub(crate) const EM_PER_SIZE: f64 = 0.2057 / 21.0 / 0.705;

fn face(bold: bool) -> &'static Face<'static> {
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(REGULAR, 0).expect("Nunito Sans Regular"),
            Face::from_slice(SEMIBOLD, 0).expect("Nunito Sans SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The monospace face of `m.Code`.
pub(crate) fn mono() -> &'static Face<'static> {
    static FACE: OnceLock<Face<'static>> = OnceLock::new();
    FACE.get_or_init(|| Face::from_slice(MONO, 0).expect("JetBrains Mono Regular"))
}

/// The filled style of glyphs in `color`.
pub(crate) fn glyph_style(color: Color) -> Style {
    Style {
        fill: color,
        fill_opacity: 1.0,
        stroke: color,
        stroke_opacity: 1.0,
        stroke_width: 0.0,
        ..Style::default()
    }
}

/// One line shaped in `face` at `scale` (frame units per font unit), its pen starting at
/// `origin` on the baseline: for each glyph that is not whitespace, the byte index of its
/// character in `line` and its outline.
pub(crate) fn shape_line(face: &Face<'_>, line: &str, scale: f64, origin: P) -> Vec<(usize, Path)> {
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(line);
    // No ligatures; no contextual alternates either, which join `===` in a monospace font.
    let off = |tag: &[u8; 4]| Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(tag), 0, ..);
    let features = [off(b"liga"), off(b"calt")];
    let shaped = rustybuzz::shape(face, &features, buffer);
    let mut pen = 0.0f64;
    let mut glyphs = Vec::new();
    for (info, pos) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
        let at = info.cluster as usize;
        let character = line[at..].chars().next().unwrap_or(' ');
        if !character.is_whitespace() {
            let mut outline = Outline {
                scale,
                origin: [
                    origin[0] + (pen + pos.x_offset as f64) * scale,
                    origin[1] + pos.y_offset as f64 * scale,
                ],
                subpaths: vec![],
                current: None,
            };
            let id = rustybuzz::ttf_parser::GlyphId(info.glyph_id as u16);
            if face.outline_glyph(id, &mut outline).is_some() {
                if let Some(s) = outline.current.take() {
                    outline.subpaths.push(s);
                }
                glyphs.push((at, Path { subpaths: outline.subpaths }));
            }
        }
        pen += pos.x_advance as f64;
    }
    glyphs
}

struct Outline {
    scale: f64,
    origin: P,
    subpaths: Vec<Subpath>,
    current: Option<Subpath>,
}

impl Outline {
    fn at(&self, x: f32, y: f32) -> P {
        [self.origin[0] + x as f64 * self.scale, self.origin[1] + y as f64 * self.scale]
    }
    fn last(&self) -> P {
        self.current.as_ref().map_or([0.0, 0.0], |s| s.end())
    }
}

impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        if let Some(s) = self.current.take() {
            self.subpaths.push(s);
        }
        self.current = Some(Subpath { start: self.at(x, y), curves: vec![], closed: false });
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (a, b) = (self.last(), self.at(x, y));
        if let Some(s) = self.current.as_mut() {
            s.curves.push(straight(a, b));
        }
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let (a, c, b) = (self.last(), self.at(x1, y1), self.at(x, y));
        let h0 = [a[0] + 2.0 / 3.0 * (c[0] - a[0]), a[1] + 2.0 / 3.0 * (c[1] - a[1])];
        let h1 = [b[0] + 2.0 / 3.0 * (c[0] - b[0]), b[1] + 2.0 / 3.0 * (c[1] - b[1])];
        if let Some(s) = self.current.as_mut() {
            s.curves.push([h0, h1, b]);
        }
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let curve = [self.at(x1, y1), self.at(x2, y2), self.at(x, y)];
        if let Some(s) = self.current.as_mut() {
            s.curves.push(curve);
        }
    }
    fn close(&mut self) {
        if let Some(mut s) = self.current.take() {
            let (a, b) = (s.end(), s.start);
            if a != b {
                s.curves.push(straight(a, b));
            }
            s.closed = true;
            self.subpaths.push(s);
        }
    }
}

/// Text (Manim `Text`): glyph shapes in `color`, centred on the origin.
pub fn text(content: &str, size: f64, color: Color, bold: bool) -> Mob {
    text_colored(content, size, color, bold, &[])
}

/// The byte ranges of `content` that a Manim `t2c` key selects: each occurrence of the key,
/// or for `"[start:end]"` the characters from `start` to `end` (negative from the end,
/// either one may be left out), whitespace included (Manim's `_find_indexes`).
pub fn t2c_ranges(key: &str, content: &str) -> Vec<(usize, usize)> {
    let slice = key.strip_prefix('[').and_then(|k| k.strip_suffix(']')).and_then(|k| {
        let (a, b) = k.split_once(':')?;
        let index =
            |x: &str| x.is_empty().then_some(None).or_else(|| x.parse::<i64>().ok().map(Some));
        Some((index(a)?, index(b)?))
    });
    if let Some((a, b)) = slice {
        let starts: Vec<usize> =
            content.char_indices().map(|(i, _)| i).chain([content.len()]).collect();
        let n = starts.len() as i64 - 1;
        let at = |x: Option<i64>, default: i64| {
            let x = x.unwrap_or(default);
            starts[(if x < 0 { n + x } else { x }).clamp(0, n) as usize]
        };
        let (start, end) = (at(a, 0), at(b, n));
        return if start < end { vec![(start, end)] } else { vec![] };
    }
    if key.is_empty() {
        return vec![];
    }
    content.match_indices(key).map(|(i, k)| (i, i + k.len())).collect()
}

/// Text with Manim's `t2c`: the glyphs of the characters that a key selects (see
/// [`t2c_ranges`]) take its colour; a later key wins.
pub fn text_colored(
    content: &str,
    size: f64,
    color: Color,
    bold: bool,
    t2c: &[(String, Color)],
) -> Mob {
    let face = face(bold);
    let scale = EM_PER_SIZE * size / face.units_per_em() as f64;
    let line_height = (face.ascender() - face.descender() + face.line_gap()) as f64 * scale;
    let style = glyph_style(color);
    let ranges: Vec<(Vec<(usize, usize)>, Color)> =
        t2c.iter().map(|(key, c)| (t2c_ranges(key, content), *c)).collect();
    let colour_at = |at: usize| {
        ranges
            .iter()
            .rev()
            .find(|(rs, _)| rs.iter().any(|&(a, b)| (a..b).contains(&at)))
            .map_or(color, |(_, c)| *c)
    };
    let mut offset = 0;
    let glyphs: Vec<Mob> = content
        .split('\n')
        .enumerate()
        .flat_map(|(row, line)| {
            let start = offset;
            offset += line.len() + 1;
            shape_line(face, line, scale, [0.0, -(row as f64) * line_height])
                .into_iter()
                .map(move |(at, path)| (start + at, path))
        })
        .map(|(at, path)| {
            Mob::new(Kind::Shape, path, glyph_style(colour_at(at))).named("VMobjectFromSVGPath")
        })
        .collect();
    let info = TextInfo {
        text: content.chars().filter(|c| !c.is_whitespace()).collect(),
        content: content.to_string(),
        size,
        initial_height: 0.0,
        number: None,
    };
    let t = Mob::new(Kind::Text(info), Path::default(), style);
    t.node_mut().children = glyphs;
    t.move_to([0.0, 0.0]);
    let height = t.height();
    if let Kind::Text(info) = &mut t.node_mut().kind {
        info.initial_height = height;
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    // Manim measurements of `Text` (Nunito Sans, size 21).
    #[test]
    fn sizes_match_manim() {
        let h = text("H", 21.0, WHITE, false);
        assert!((h.height() - 0.2057).abs() < 0.005, "H height {}", h.height());
        let loans = text("loans", 21.0, WHITE, false);
        assert!((loans.width() - 0.6718).abs() < 0.005, "loans width {}", loans.width());
        assert!((loans.height() - 0.2082).abs() < 0.01, "loans height {}", loans.height());
        let title = text("A bank in two columns", 52.0, WHITE, true);
        assert!((title.width() - 7.4908).abs() < 0.01, "title width {}", title.width());
        assert_eq!(title.text(), "Abankintwocolumns");
        assert!((title.font_size() - 52.0).abs() < 1e-9);
        let eq = text("Hxg equity", 21.0, WHITE, false);
        assert!((eq.width() - 1.4003).abs() < 0.005, "width {}", eq.width());
        assert!((eq.height() - 0.2607).abs() < 0.01, "height {}", eq.height());
    }

    #[test]
    fn t2c_keys_as_manim() {
        assert_eq!(t2c_ranges("o", "Hello world"), vec![(4, 5), (7, 8)]);
        assert_eq!(t2c_ranges("[3:7]", "Hello World"), vec![(3, 7)]);
        assert_eq!(t2c_ranges("[:1]", "abc"), vec![(0, 1)]);
        assert_eq!(t2c_ranges("[-2:]", "日本へ"), vec![(3, 9)]);
        assert_eq!(t2c_ranges("[2:1]", "abc"), vec![]);
        let yellow = crate::color::YELLOW;
        let t = text_colored("a b\nb", 21.0, WHITE, false, &[("b".into(), yellow)]);
        let fills: Vec<bool> = t.children().iter().map(|g| g.fill_color() == yellow).collect();
        assert_eq!(fills, vec![false, true, true]);
    }
}
