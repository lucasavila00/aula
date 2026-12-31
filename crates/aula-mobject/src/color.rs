//! RGB colours and their maths, as Manim's `manim.utils.color`: the hex forms, the mix, the
//! gradient, HSV and HSL, and the WCAG 2.2 contrast. Opacity is kept separately in
//! [`crate::Style`], as in Manim.

use crate::limits::Count;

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

    /// A colour in one of Manim's hex forms ([`channels`]); its alpha is dropped.
    pub fn parse(text: &str) -> Result<Color, String> {
        let [r, g, b, _] = channels(text, 1.0)?;
        Ok(Color { r, g, b })
    }

    /// Linear interpolation in RGB (what Manim's `interpolate_color` does).
    pub fn lerp(self, other: Color, t: f64) -> Color {
        Color {
            r: self.r + (other.r - self.r) * t,
            g: self.g + (other.g - self.g) * t,
            b: self.b + (other.b - self.b) * t,
        }
    }

    /// `"#RRGGBB"`, each channel truncated as Manim's `to_hex` does.
    pub fn to_hex(self) -> String {
        hex_of([self.r, self.g, self.b, 1.0], false)
    }

    /// The relative luminance (WCAG 2.2).
    pub fn luminance(self) -> f64 {
        0.2126 * srgb_to_linear(self.r)
            + 0.7152 * srgb_to_linear(self.g)
            + 0.0722 * srgb_to_linear(self.b)
    }
}

/// The channels from 0 to 1 of a colour in one of Manim's hex forms: `#` or `0x` and 3, 4, 6
/// or 8 hex digits (`#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`). `alpha` is the alpha of a form
/// with no alpha digits. Any other text is an error.
pub fn channels(text: &str, alpha: f64) -> Result<[f64; 4], String> {
    let digits = text
        .strip_prefix('#')
        .or_else(|| text.strip_prefix("0x"))
        .or_else(|| text.strip_prefix("0X"))
        .filter(|d| matches!(d.len(), 3 | 4 | 6 | 8) && d.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(|| {
            format!("{text:?} is not a hex colour: give # or 0x and 3, 4, 6 or 8 hex digits")
        })?;
    let b = digits.as_bytes();
    let short = b.len() <= 4;
    let at = |i: usize| {
        if short { f64::from(nibble(b[i]) * 17) / 255.0 } else { channel(b, 2 * i) }
    };
    let has_alpha = matches!(b.len(), 4 | 8);
    Ok([at(0), at(1), at(2), if has_alpha { at(3) } else { alpha }])
}

/// `"#RRGGBB"` of channels from 0 to 1, or `"#RRGGBBAA"` with `with_alpha`: each channel
/// truncated, as Manim's `to_hex` does (`int(x * 255)`), and kept in 0..=255.
pub fn hex_of(c: [f64; 4], with_alpha: bool) -> String {
    let byte = |x: f64| (x * 255.0).trunc().clamp(0.0, 255.0) as u8;
    let rgb = format!("#{:02X}{:02X}{:02X}", byte(c[0]), byte(c[1]), byte(c[2]));
    if with_alpha { format!("{rgb}{:02X}", byte(c[3])) } else { rgb }
}

/// `n` colours spread evenly over `colors`, the first and the last at the ends (Manim's
/// `color_gradient`). One colour repeats; no colour is an error when `n` is not 0.
pub fn gradient(colors: &[Color], n: Count) -> Result<Vec<Color>, String> {
    let n = n.get();
    if n == 0 {
        return Ok(vec![]);
    }
    let Some(last) = colors.len().checked_sub(1) else {
        return Err("give one or more colours".into());
    };
    if n == 1 {
        return Ok(vec![colors[last]]);
    }
    Ok((0..n).map(|k| color_at(colors, last as f64 * k as f64 / (n - 1) as f64)).collect())
}

/// The colour at the place `x` of `colors`: 0 is the first colour, and 1.5 is the middle of the
/// second and the third.
pub(crate) fn color_at(colors: &[Color], x: f64) -> Color {
    let i = x as usize;
    colors[i].lerp(colors[(i + 1).min(colors.len() - 1)], x.fract())
}

/// The sRGB transfer function to linear light (IEC 61966-2-1), for a channel from 0 to 1.
pub fn srgb_to_linear(v: f64) -> f64 {
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}

/// The contrast ratio of two colours (WCAG 2.2), from 1 to 21.
pub fn contrast(a: Color, b: Color) -> f64 {
    let (x, y) = (a.luminance(), b.luminance());
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

/// Hue, saturation and value of red, green and blue, each from 0 to 1 (Python's
/// `colorsys.rgb_to_hsv`).
pub fn rgb_to_hsv([r, g, b]: [f64; 3]) -> [f64; 3] {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    if max == min {
        return [0.0, 0.0, max];
    }
    [hue([r, g, b], max, min), (max - min) / max, max]
}

/// Python's `colorsys` hue of a colour that is not grey.
fn hue([r, g, b]: [f64; 3], max: f64, min: f64) -> f64 {
    let d = max - min;
    let (rc, gc, bc) = ((max - r) / d, (max - g) / d, (max - b) / d);
    let h = if r == max {
        bc - gc
    } else if g == max {
        2.0 + rc - bc
    } else {
        4.0 + gc - rc
    };
    (h / 6.0).rem_euclid(1.0)
}

/// Red, green and blue of hue, saturation and value (Python's `colorsys.hsv_to_rgb`).
pub fn hsv_to_rgb([h, s, v]: [f64; 3]) -> [f64; 3] {
    if s == 0.0 {
        return [v, v, v];
    }
    let i = (h * 6.0).floor();
    let f = h * 6.0 - i;
    let (p, q, t) = (v * (1.0 - s), v * (1.0 - s * f), v * (1.0 - s * (1.0 - f)));
    match (i as i64).rem_euclid(6) {
        0 => [v, t, p],
        1 => [q, v, p],
        2 => [p, v, t],
        3 => [p, q, v],
        4 => [t, p, v],
        _ => [v, p, q],
    }
}

/// Hue, saturation and lightness, in Manim's HSL order (Python's `colorsys.rgb_to_hls`).
pub fn rgb_to_hsl([r, g, b]: [f64; 3]) -> [f64; 3] {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (min + max) / 2.0;
    if max == min {
        return [0.0, 0.0, l];
    }
    let s = if l <= 0.5 { (max - min) / (max + min) } else { (max - min) / (2.0 - max - min) };
    [hue([r, g, b], max, min), s, l]
}

/// Red, green and blue of hue, saturation and lightness (Python's `colorsys.hls_to_rgb`).
pub fn hsl_to_rgb([h, s, l]: [f64; 3]) -> [f64; 3] {
    if s == 0.0 {
        return [l, l, l];
    }
    let m2 = if l <= 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let m1 = 2.0 * l - m2;
    let v = |hue: f64| {
        let x = hue.rem_euclid(1.0);
        if x < 1.0 / 6.0 {
            m1 + (m2 - m1) * x * 6.0
        } else if x < 0.5 {
            m2
        } else if x < 2.0 / 3.0 {
            m1 + (m2 - m1) * (2.0 / 3.0 - x) * 6.0
        } else {
            m1
        }
    };
    [v(h + 1.0 / 3.0), v(h), v(h - 1.0 / 3.0)]
}

/// Manim's `WHITE`, the default stroke colour.
pub const WHITE: Color = Color::hex("#FFFFFF");
/// Manim's `BLACK`.
pub const BLACK: Color = Color::hex("#000000");
/// Manim's `PURE_YELLOW` (`#FFFF00`), the default colour of `Indicate`. Manim's `YELLOW` is `#F7D96F`.
pub const PURE_YELLOW: Color = Color::hex("#FFFF00");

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
    fn hex_forms() {
        assert_eq!(channels("#FF8000", 0.5).unwrap(), [1.0, 128.0 / 255.0, 0.0, 0.5]);
        assert_eq!(channels("0xff800080", 1.0).unwrap()[3], 128.0 / 255.0);
        assert_eq!(channels("#F80", 1.0).unwrap(), channels("#FF8800", 1.0).unwrap());
        assert_eq!(channels("#F808", 1.0).unwrap()[3], 136.0 / 255.0);
        for bad in ["FF8000", "#FF800", "#GG8000", "#FF8000FF00", "blue", ""] {
            assert!(channels(bad, 1.0).is_err(), "{bad}");
        }
    }

    #[test]
    fn hex_truncates_as_manim() {
        // Black to white at 0.5 is 127.5 a channel: Manim's `int` makes it 7F.
        assert_eq!(BLACK.lerp(WHITE, 0.5).to_hex(), "#7F7F7F");
        assert_eq!(hex_of([1.0, 0.0, 0.5, 0.25], true), "#FF007F3F");
        // Every byte comes back from its hex form.
        for n in 0..=255u8 {
            let s = format!("#{n:02X}{n:02X}{n:02X}");
            assert_eq!(Color::parse(&s).unwrap().to_hex(), s);
        }
    }

    #[test]
    fn gradient_ends_on_the_last_colour() {
        let g = gradient(&[BLACK, WHITE], Count::fixed::<3>()).unwrap();
        assert_eq!(
            g.iter().map(|c| c.to_hex()).collect::<Vec<_>>(),
            ["#000000", "#7F7F7F", "#FFFFFF"]
        );
        // One colour of several is the last one, as Manim's `color_gradient`.
        assert_eq!(gradient(&[BLACK, WHITE], Count::fixed::<1>()).unwrap(), [WHITE]);
        assert_eq!(
            gradient(&[PURE_YELLOW], Count::fixed::<2>()).unwrap(),
            [PURE_YELLOW, PURE_YELLOW]
        );
        assert!(gradient(&[], Count::fixed::<0>()).unwrap().is_empty());
        assert!(gradient(&[], Count::fixed::<2>()).is_err());
    }

    #[test]
    fn contrast_is_wcag() {
        assert!((contrast(BLACK, WHITE) - 21.0).abs() < 1e-12);
        assert!((contrast(WHITE, WHITE) - 1.0).abs() < 1e-12);
        // #767676 on white is the least grey with 4.5:1.
        assert!((contrast(Color::hex("#767676"), WHITE) - 4.54).abs() < 0.01);
    }

    #[test]
    fn hsv_and_hsl_as_colorsys() {
        let c = [0.2, 0.4, 0.6];
        let hsv = rgb_to_hsv(c);
        assert!((hsv[0] - 7.0 / 12.0).abs() < 1e-12 && (hsv[1] - 2.0 / 3.0).abs() < 1e-12);
        let hsl = rgb_to_hsl(c);
        assert!((hsl[1] - 0.5).abs() < 1e-12 && (hsl[2] - 0.4).abs() < 1e-12);
        for (a, b) in hsv_to_rgb(hsv).iter().chain(&hsl_to_rgb(hsl)).zip(c.iter().chain(&c)) {
            assert!((a - b).abs() < 1e-12);
        }
        assert_eq!(rgb_to_hsv([0.5; 3]), [0.0, 0.0, 0.5]);
    }

    #[test]
    fn parses_hex() {
        let c = Color::hex("#FF8000");
        assert_eq!((c.r, c.b), (1.0, 0.0));
        assert!((c.g - 128.0 / 255.0).abs() < 1e-12);
    }
}
