//! RGB colours. Opacity is kept separately in [`crate::Style`], as in Manim.

/// An sRGB colour with components in 0..=1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color {
    /// Red.
    pub r: f64,
    /// Green.
    pub g: f64,
    /// Blue.
    pub b: f64,
}

const fn nibble(c: u8) -> u8 {
    match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        b'A'..=b'F' => c - b'A' + 10,
        _ => panic!("not a hex digit"),
    }
}

const fn channel(b: &[u8], i: usize) -> f64 {
    (nibble(b[i]) * 16 + nibble(b[i + 1])) as f64 / 255.0
}

impl Color {
    /// `"#RRGGBB"`, usable in constants: `const ASSET: Color = Color::hex("#4FB39A");`.
    pub const fn hex(text: &str) -> Color {
        let b = text.as_bytes();
        assert!(b.len() == 7 && b[0] == b'#', "colours are #RRGGBB");
        Color { r: channel(b, 1), g: channel(b, 3), b: channel(b, 5) }
    }

    /// Linear interpolation in RGB (what Manim's `interpolate_color` does).
    pub(crate) fn lerp(self, other: Color, t: f64) -> Color {
        Color {
            r: self.r + (other.r - self.r) * t,
            g: self.g + (other.g - self.g) * t,
            b: self.b + (other.b - self.b) * t,
        }
    }
}

/// Manim's `WHITE`, the default stroke colour.
pub const WHITE: Color = Color::hex("#FFFFFF");
/// Manim's `BLACK`.
pub const BLACK: Color = Color::hex("#000000");
/// Manim's `PURE_YELLOW` (`#FFFF00`), the default colour of `Indicate`. Manim's `YELLOW` is `#F7D96F`.
pub const YELLOW: Color = Color::hex("#FFFF00");

thread_local! {
    static INK: std::cell::Cell<Color> = const { std::cell::Cell::new(WHITE) };
}

/// The colour of a text and a shape that gives none: the theme's `picture.ink` of the video
/// that runs ([`set_ink`]), else [`WHITE`] (Manim's default).
pub fn ink() -> Color {
    INK.with(std::cell::Cell::get)
}

/// Sets the ink of the video that runs: the host sets it before each run of a chapter, with
/// the fonts, and puts [`WHITE`] back after it.
pub fn set_ink(c: Color) {
    INK.with(|ink| ink.set(c));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hex() {
        let c = Color::hex("#FF8000");
        assert_eq!((c.r, c.b), (1.0, 0.0));
        assert!((c.g - 128.0 / 255.0).abs() < 1e-12);
    }
}
