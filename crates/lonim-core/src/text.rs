//! Text as glyph outlines in the vendored house font, Nunito Sans (SIL OFL, the same
//! files in `crates/lonim-core/fonts/`), shaped with rustybuzz
//! (kerning on, ligatures off, as `kit.T` asks Pango).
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

/// Frame units per em, per point of font size. Manim's `T("H", 21)` is 0.2057 units
/// tall; Nunito Sans caps are 705/1000 em.
pub const EM_PER_SIZE: f64 = 0.2057 / 21.0 / 0.705;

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

/// Raw text (Manim `Text`): glyph shapes in `color`, centred on the origin. Its
/// `source` is `None`, so the audit flags it; chapters use `kit::T`, which sets it.
pub fn text(content: &str, size: f64, color: Color, bold: bool) -> Mob {
    let face = face(bold);
    let scale = EM_PER_SIZE * size / face.units_per_em() as f64;
    let line_height = (face.ascender() - face.descender() + face.line_gap()) as f64 * scale;
    let glyph_style = Style {
        fill: color,
        fill_opacity: 1.0,
        stroke: color,
        stroke_opacity: 1.0,
        stroke_width: 0.0,
    };
    let mut glyphs = Vec::new();
    for (row, line) in content.split('\n').enumerate() {
        let mut buffer = UnicodeBuffer::new();
        buffer.push_str(line);
        let features = [Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(b"liga"), 0, ..)];
        let shaped = rustybuzz::shape(face, &features, buffer);
        let mut pen = 0.0f64;
        let baseline = -(row as f64) * line_height;
        for (info, pos) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
            let character = line[info.cluster as usize..].chars().next().unwrap_or(' ');
            if !character.is_whitespace() {
                let mut outline = Outline {
                    scale,
                    origin: [
                        (pen + pos.x_offset as f64) * scale,
                        baseline + pos.y_offset as f64 * scale,
                    ],
                    subpaths: vec![],
                    current: None,
                };
                let id = rustybuzz::ttf_parser::GlyphId(info.glyph_id as u16);
                if face.outline_glyph(id, &mut outline).is_some() {
                    if let Some(s) = outline.current.take() {
                        outline.subpaths.push(s);
                    }
                    glyphs.push(
                        Mob::new(Kind::Shape, Path { subpaths: outline.subpaths }, glyph_style)
                            .named("VMobjectFromSVGPath"),
                    );
                }
            }
            pen += pos.x_advance as f64;
        }
    }
    let info = TextInfo {
        text: content.chars().filter(|c| !c.is_whitespace()).collect(),
        source: None,
        size,
        initial_height: 0.0,
    };
    let t = Mob::new(Kind::Text(info), Path::default(), glyph_style);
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

    // Manim measurements of `kit.T` (Nunito Sans, size 21).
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
}
