//! SVG path data as [`Path`]s, and formulas built from them (Manim's `MathTex` and `Tex`).
//!
//! [`svg_path`] reads the `d` attribute of an SVG `<path>`: the commands `M L H V C S Q T
//! Z`, absolute and relative. Quadratic curves become cubics. [`tex`] groups glyph paths
//! into parts, as Manim's `MathTex` does: the formula's children are the parts, and each
//! part's children are its glyphs.

use crate::color::Color;
use crate::geometry::{Affine, P, apply};
use crate::mobject::{Kind, Mob, Style};
use crate::path::{Path, Subpath, straight};

struct Reader<'a> {
    s: &'a [u8],
    i: usize,
}

impl Reader<'_> {
    fn skip(&mut self) {
        while self.i < self.s.len()
            && (self.s[self.i].is_ascii_whitespace() || self.s[self.i] == b',')
        {
            self.i += 1;
        }
    }

    /// The next command letter, if the next token is one.
    fn command(&mut self) -> Option<u8> {
        self.skip();
        let c = *self.s.get(self.i)?;
        if c.is_ascii_alphabetic() && c != b'e' && c != b'E' {
            self.i += 1;
            Some(c)
        } else {
            None
        }
    }

    /// True when a number follows.
    fn has_number(&mut self) -> bool {
        self.skip();
        self.s.get(self.i).is_some_and(|c| c.is_ascii_digit() || matches!(c, b'-' | b'+' | b'.'))
    }

    fn number(&mut self) -> Result<f64, String> {
        self.skip();
        let start = self.i;
        let s = self.s;
        let mut i = self.i;
        if i < s.len() && matches!(s[i], b'-' | b'+') {
            i += 1;
        }
        let mut dot = false;
        while i < s.len() && (s[i].is_ascii_digit() || (s[i] == b'.' && !dot)) {
            dot |= s[i] == b'.';
            i += 1;
        }
        if i < s.len() && matches!(s[i], b'e' | b'E') {
            let mut j = i + 1;
            if j < s.len() && matches!(s[j], b'-' | b'+') {
                j += 1;
            }
            if j < s.len() && s[j].is_ascii_digit() {
                i = j;
                while i < s.len() && s[i].is_ascii_digit() {
                    i += 1;
                }
            }
        }
        let text = std::str::from_utf8(&s[start..i]).unwrap_or("");
        let x: f64 = text.parse().map_err(|_| format!("expected a number at byte {start}"))?;
        if !x.is_finite() {
            return Err(format!("the number at byte {start} is not finite"));
        }
        self.i = i;
        Ok(x)
    }

    fn point(&mut self, relative: bool, from: P) -> Result<P, String> {
        let x = self.number()?;
        let y = self.number()?;
        Ok(if relative { [from[0] + x, from[1] + y] } else { [x, y] })
    }
}

/// The control points of SVG path data `d`, in its own coordinates: one list for each subpath,
/// four points for each curve. A command that is not one of `M L H V C S Q T Z` is an error.
pub fn svg_points(d: &str) -> Result<Vec<Vec<P>>, String> {
    let path = svg_path(d, &crate::geometry::IDENTITY)?;
    Ok(path.subpaths.iter().map(|s| s.tuples().flatten().collect()).collect())
}

/// The path of SVG path data `d`, each point mapped through `m`.
pub fn svg_path(d: &str, m: &Affine) -> Result<Path, String> {
    let mut r = Reader { s: d.as_bytes(), i: 0 };
    let mut subpaths: Vec<Subpath> = Vec::new();
    let mut current: Option<Subpath> = None;
    // In SVG coordinates (before `m`): the pen, the subpath start, and the last control
    // point of a cubic (S) or a quadratic (T).
    let mut pen: P = [0.0, 0.0];
    let mut first: P = [0.0, 0.0];
    let mut last_cubic: Option<P> = None;
    let mut last_quad: Option<P> = None;
    let mut command: Option<u8> = None;
    loop {
        let c = match r.command() {
            Some(c) => c,
            None if r.i >= r.s.len() => break,
            None => match command {
                // Repeated parameters repeat the command; after a move, they are lines.
                Some(b'M') => b'L',
                Some(b'm') => b'l',
                Some(c) if !matches!(c, b'Z' | b'z') && r.has_number() => c,
                _ => return Err(format!("expected a command at byte {}", r.i)),
            },
        };
        command = Some(c);
        let rel = c.is_ascii_lowercase();
        let curve = |current: &mut Option<Subpath>, pen: P, c: [P; 3]| {
            let s = current.get_or_insert_with(|| Subpath {
                start: apply(m, pen),
                curves: vec![],
                closed: false,
            });
            s.curves.push([apply(m, c[0]), apply(m, c[1]), apply(m, c[2])]);
        };
        let (cubic, quad) = match c.to_ascii_uppercase() {
            b'M' => {
                if let Some(s) = current.take() {
                    subpaths.push(s);
                }
                pen = r.point(rel, pen)?;
                first = pen;
                current = Some(Subpath { start: apply(m, pen), curves: vec![], closed: false });
                (None, None)
            }
            b'L' => {
                let to = r.point(rel, pen)?;
                curve(&mut current, pen, straight(pen, to));
                pen = to;
                (None, None)
            }
            b'H' => {
                let x = r.number()?;
                let to = [if rel { pen[0] + x } else { x }, pen[1]];
                curve(&mut current, pen, straight(pen, to));
                pen = to;
                (None, None)
            }
            b'V' => {
                let y = r.number()?;
                let to = [pen[0], if rel { pen[1] + y } else { y }];
                curve(&mut current, pen, straight(pen, to));
                pen = to;
                (None, None)
            }
            b'C' | b'S' => {
                let h1 = if c.eq_ignore_ascii_case(&b'C') {
                    r.point(rel, pen)?
                } else {
                    last_cubic.map_or(pen, |h| [2.0 * pen[0] - h[0], 2.0 * pen[1] - h[1]])
                };
                let h2 = r.point(rel, pen)?;
                let to = r.point(rel, pen)?;
                curve(&mut current, pen, [h1, h2, to]);
                pen = to;
                (Some(h2), None)
            }
            b'Q' | b'T' => {
                let q = if c.eq_ignore_ascii_case(&b'Q') {
                    r.point(rel, pen)?
                } else {
                    last_quad.map_or(pen, |h| [2.0 * pen[0] - h[0], 2.0 * pen[1] - h[1]])
                };
                let to = r.point(rel, pen)?;
                let h1 =
                    [pen[0] + 2.0 / 3.0 * (q[0] - pen[0]), pen[1] + 2.0 / 3.0 * (q[1] - pen[1])];
                let h2 = [to[0] + 2.0 / 3.0 * (q[0] - to[0]), to[1] + 2.0 / 3.0 * (q[1] - to[1])];
                curve(&mut current, pen, [h1, h2, to]);
                pen = to;
                (None, Some(q))
            }
            b'Z' => {
                if let Some(mut s) = current.take() {
                    let (a, b) = (s.end(), s.start);
                    if a != b {
                        s.curves.push(straight(a, b));
                    }
                    s.closed = true;
                    subpaths.push(s);
                }
                pen = first;
                (None, None)
            }
            _ => return Err(format!("the command {:?} is not supported", c as char)),
        };
        last_cubic = cubic;
        last_quad = quad;
    }
    if let Some(s) = current.take() {
        subpaths.push(s);
    }
    subpaths.retain(|s| !s.curves.is_empty());
    Ok(Path { subpaths })
}

/// The letter of a glyph of a formula ([`Mob::letter`]), from its path data `d` in the font: it is
/// the same at each size and place.
pub fn letter_of(d: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    d.hash(&mut h);
    h.finish()
}

/// A formula (Manim's `MathTex` or `Tex`, named `name`): one child per part, one filled
/// glyph per letter ([`letter_of`]) and path in `color`, centred on the origin.
pub fn tex(parts: Vec<Vec<(u64, Path)>>, color: Color, name: &'static str) -> Mob {
    let style = Style {
        fill: color,
        fill_opacity: 1.0,
        stroke: color,
        stroke_opacity: 1.0,
        stroke_width: 0.0,
        ..Style::default()
    };
    let parts: Vec<Mob> = parts
        .into_iter()
        .map(|glyphs| {
            let part = Mob::new(Kind::Group, Path::default(), style).named("SingleStringMathTex");
            *part.node_mut().children_mut() =
                glyphs.into_iter().map(|(letter, path)| Mob::glyph(letter, path, style)).collect();
            part
        })
        .collect();
    let formula = Mob::new(Kind::Group, Path::default(), style).named(name);
    formula.node_mut().set_children(parts);
    formula.move_to([0.0, 0.0]);
    formula
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    const ID: Affine = crate::geometry::IDENTITY;

    #[test]
    fn points_of_each_subpath() {
        // A leading `+`, a quadratic, its reflection (`T`), and a second subpath.
        let s = svg_points("M+1 0Q2 2 3 0T5 0M0 5l1 0").unwrap();
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].len(), 8);
        assert_eq!(s[0][0], [1.0, 0.0]);
        assert_eq!(s[0][7], [5.0, 0.0]);
        assert_eq!(s[1], [[0.0, 5.0], [1.0 / 3.0, 5.0], [2.0 / 3.0, 5.0], [1.0, 5.0]]);
        assert!(svg_points("M0 0X1 1").unwrap_err().contains("not supported"));
    }

    #[test]
    fn lines_and_closes() {
        let p = svg_path("M0 0H2V1h-2z", &ID).unwrap();
        assert_eq!(p.subpaths.len(), 1);
        let s = &p.subpaths[0];
        assert!(s.closed);
        assert_eq!(s.curves.len(), 4);
        assert_eq!(s.curves[1][2], [2.0, 1.0]);
        assert_eq!(s.end(), [0.0, 0.0]);
    }

    #[test]
    fn repeated_parameters_and_compact_numbers() {
        let p = svg_path("M1-1L2.5.5 3 3", &ID).unwrap();
        let s = &p.subpaths[0];
        assert_eq!(s.start, [1.0, -1.0]);
        assert_eq!(s.curves[0][2], [2.5, 0.5]);
        assert_eq!(s.curves[1][2], [3.0, 3.0]);
    }

    #[test]
    fn quadratics_become_cubics_and_t_reflects() {
        let p = svg_path("M0 0Q3 3 6 0T12 0", &ID).unwrap();
        let s = &p.subpaths[0];
        assert_eq!(s.curves[0], [[2.0, 2.0], [4.0, 2.0], [6.0, 0.0]]);
        assert_eq!(s.curves[1], [[8.0, -2.0], [10.0, -2.0], [12.0, 0.0]]);
    }

    #[test]
    fn the_map_applies_to_every_point() {
        let flip: Affine = [2.0, 0.0, 0.0, -2.0, 1.0, 0.0];
        let p = svg_path("M0 0L1 1", &flip).unwrap();
        assert_eq!(p.subpaths[0].start, [1.0, 0.0]);
        assert_eq!(p.subpaths[0].curves[0][2], [3.0, -2.0]);
    }

    #[test]
    fn arcs_and_bad_numbers_are_errors() {
        assert!(svg_path("M0 0A1 1 0 0 1 2 2", &ID).unwrap_err().contains("not supported"));
        assert!(svg_path("M0 x", &ID).is_err());
    }

    #[test]
    fn a_formula_has_parts_of_glyphs_centred() {
        let square = svg_path("M0 0H1V1H0Z", &ID).unwrap();
        let bar = svg_path("M2 0H4V1H2Z", &ID).unwrap();
        let f = tex(vec![vec![(1, square)], vec![], vec![(2, bar)]], WHITE, "MathTex");
        assert_eq!(f.class_name(), "MathTex");
        assert_eq!(f.children().len(), 3);
        assert_eq!(f.children()[2].children()[0].class_name(), "VMobjectFromSVGPath");
        assert!((f.width() - 4.0).abs() < 1e-9);
        assert!(f.get_center()[0].abs() < 1e-9);
    }
}
