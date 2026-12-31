//! Numbers as text (Manim `DecimalNumber` and `Integer`): the value is formatted as Python's
//! `"{:+,.Nf}"` and drawn with [`crate::text::text_styled`] in the face that the number asks the
//! resolver for (the body role unless it names another family or role). The node is a
//! [`Kind::Text`] that keeps its value and format, so [`Mob::set_value`] can redraw it.

use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Kind, Mob};

/// The value and format of a number node.
#[derive(Clone, Debug, PartialEq)]
pub struct Number {
    /// The value (Manim `number`).
    pub value: f64,
    /// Digits after the decimal point.
    pub num_decimal_places: usize,
    /// A `+` before positive numbers and zero.
    pub include_sign: bool,
    /// Commas between groups of three digits.
    pub group_with_commas: bool,
    /// Text after the number.
    pub unit: Option<String>,
    /// The edge that stays in place when the value changes (Manim `edge_to_fix`).
    pub edge_to_fix: P,
}

impl Default for Number {
    /// A whole number, as Manim's `Integer(0)`.
    fn default() -> Number {
        Number {
            value: 0.0,
            num_decimal_places: 0,
            include_sign: false,
            group_with_commas: true,
            unit: None,
            edge_to_fix: [-1.0, 0.0],
        }
    }
}

/// Manim's `_get_num_string`: Python's `"{:+,.Nf}".format(value)`, with no minus sign
/// before a number that rounds to zero.
pub(crate) fn format_number(n: &Number) -> String {
    let digits = format!("{:.*}", n.num_decimal_places, n.value.abs());
    let (int, frac) = match digits.split_once('.') {
        Some((i, f)) => (i.to_string(), Some(f.to_string())),
        None => (digits.clone(), None),
    };
    let int = if n.group_with_commas {
        let bytes: Vec<char> = int.chars().collect();
        let mut out = String::new();
        for (i, c) in bytes.iter().enumerate() {
            if i > 0 && (bytes.len() - i).is_multiple_of(3) {
                out.push(',');
            }
            out.push(*c);
        }
        out
    } else {
        int
    };
    let zero = digits.chars().all(|c| c == '0' || c == '.');
    let sign = if n.value < 0.0 && !zero {
        "-"
    } else if n.include_sign {
        "+"
    } else {
        ""
    };
    let mut s = format!("{sign}{int}");
    if let Some(f) = frac {
        s.push('.');
        s.push_str(&f);
    }
    s
}

/// The text of a number node: the number, then its unit.
fn content(n: &Number) -> String {
    format!("{}{}", format_number(n), n.unit.as_deref().unwrap_or(""))
}

/// Manim `DecimalNumber(value, ...)`: one glyph child per character, centred on the
/// origin.
pub fn decimal_number(
    n: Number,
    font_size: f64,
    color: Color,
    face: &crate::text::FaceStyle,
) -> Result<Mob, crate::text::FontError> {
    let style = crate::text::TextStyle::of(face.clone());
    let m =
        crate::text::text_styled(&content(&n), font_size, color, &style)?.named("DecimalNumber");
    if let Kind::Text(info) = &mut m.node_mut().kind {
        info.number = Some(Box::new(n));
    }
    Ok(m)
}

impl Mob {
    /// The value of a number node (Manim `get_value`), or None for another node.
    pub fn number_value(&self) -> Option<f64> {
        self.text_info().and_then(|t| t.number).map(|n| n.value)
    }

    /// Manim `DecimalNumber.set_value`: redraws the number with `value` at its font size
    /// now, with its edge `edge_to_fix` in place and the style of its glyphs. False for a
    /// node that is not a number; an error when the body family has no face for it.
    pub fn set_value(&self, value: f64) -> Result<bool, crate::text::FontError> {
        let Some(info) = self.text_info() else { return Ok(false) };
        let Some(number) = info.number else { return Ok(false) };
        let number = Number { value, ..*number };
        let size = self.font_size();
        let anchor = self.critical(number.edge_to_fix);
        let old = self.children();
        // The number keeps the face it was made with.
        let style = crate::text::TextStyle::of(info.face.clone());
        let fresh = crate::text::text_styled(&content(&number), size, self.style().fill, &style)?;
        let glyphs = fresh.children();
        for (i, g) in glyphs.iter().enumerate() {
            if let Some(o) = old.get(i).or(old.last()) {
                g.node_mut().style = o.style();
            }
        }
        let fresh_info = fresh.text_info();
        {
            self.set_children(glyphs);
            let mut n = self.node_mut();
            if let (Kind::Text(t), Some(f)) = (&mut n.kind, fresh_info) {
                *t = crate::mobject::TextInfo { number: Some(Box::new(number.clone())), ..f };
            }
        }
        let here = self.critical(number.edge_to_fix);
        self.shift(anchor.sub(here));
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    fn n(value: f64, places: usize, sign: bool) -> Number {
        Number {
            value,
            num_decimal_places: places,
            include_sign: sign,
            group_with_commas: true,
            unit: None,
            edge_to_fix: [-1.0, 0.0],
        }
    }

    #[test]
    fn formats_as_python() {
        assert_eq!(format_number(&n(1234567.891, 2, false)), "1,234,567.89");
        assert_eq!(format_number(&n(-0.001, 2, false)), "0.00");
        assert_eq!(format_number(&n(-0.001, 2, true)), "+0.00");
        assert_eq!(format_number(&n(-12.5, 0, false)), "-12");
        assert_eq!(format_number(&n(3.0, 1, true)), "+3.0");
        assert_eq!(format_number(&n(999.0, 0, false)), "999");
    }

    #[test]
    fn set_value_keeps_the_left_edge() {
        let d = decimal_number(n(1.0, 2, false), 48.0, WHITE, &Default::default())
            .expect("the house font")
            .shift([2.0, 1.0]);
        let left = d.left();
        assert!(d.set_value(1234.5).expect("the house font"));
        assert_eq!(d.text(), "1,234.50");
        assert!((d.left() - left).abs() < 1e-9);
        assert_eq!(d.number_value(), Some(1234.5));
        assert!((d.font_size() - 48.0).abs() < 1e-9);
    }
}
