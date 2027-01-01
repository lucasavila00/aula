//! One level of a texture, and the filter that makes a smaller level: a box filter (each pixel
//! of the result is the mean of the area of the source that it covers) in linear light.

use std::sync::OnceLock;

/// The pixels of one level: RGBA, 8 bits a channel, sRGB, with premultiplied alpha, row by row
/// from the top left corner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Level {
    /// The width in pixels.
    pub width: u32,
    /// The height in pixels.
    pub height: u32,
    /// `width × height × 4` bytes.
    pub pixels: Vec<u8>,
}

/// The entries of the tables of the transfer functions, which the conversion interpolates.
const TABLE: usize = 4096;

/// The sRGB transfer function and its inverse, as tables of `TABLE + 1` values from 0 to 1.
struct Tables {
    to_linear: Vec<f32>,
    to_srgb: Vec<f32>,
    /// The linear value of each 8-bit sRGB value.
    byte_linear: [f32; 256],
}

fn tables() -> &'static Tables {
    static TABLES: OnceLock<Tables> = OnceLock::new();
    TABLES.get_or_init(|| {
        let linear = aula_mobject::color::srgb_to_linear;
        let srgb = |l: f64| {
            if l <= 0.003_130_8 { l * 12.92 } else { 1.055 * l.powf(1.0 / 2.4) - 0.055 }
        };
        let at = |k: usize| k as f64 / TABLE as f64;
        Tables {
            to_linear: (0..=TABLE).map(|k| linear(at(k)) as f32).collect(),
            to_srgb: (0..=TABLE).map(|k| srgb(at(k)) as f32).collect(),
            byte_linear: std::array::from_fn(|k| linear(k as f64 / 255.0) as f32),
        }
    })
}

/// `table` at `x` (0 to 1), between its entries on a line.
fn lookup(table: &[f32], x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0) * TABLE as f32;
    let k = (x as usize).min(TABLE - 1);
    let w = x - k as f32;
    table[k] + w * (table[k + 1] - table[k])
}

/// A premultiplied sRGB pixel as premultiplied linear light.
fn to_linear(t: &Tables, p: &[u8; 4]) -> [f32; 4] {
    let a = p[3];
    if a == 0 {
        return [0.0; 4];
    }
    if a == 255 {
        return [
            t.byte_linear[p[0] as usize],
            t.byte_linear[p[1] as usize],
            t.byte_linear[p[2] as usize],
            1.0,
        ];
    }
    let alpha = f32::from(a) / 255.0;
    let straight = |c: u8| lookup(&t.to_linear, f32::from(c) / f32::from(a)) * alpha;
    [straight(p[0]), straight(p[1]), straight(p[2]), alpha]
}

/// Premultiplied linear light as a premultiplied sRGB pixel.
fn to_srgb(t: &Tables, p: [f32; 4]) -> [u8; 4] {
    let a = (p[3].clamp(0.0, 1.0) * 255.0).round();
    if a <= 0.0 {
        return [0; 4];
    }
    let alpha = a / 255.0;
    let channel = |c: f32| {
        let s = lookup(&t.to_srgb, c / p[3]);
        (s * alpha * 255.0).round().min(a) as u8
    };
    [channel(p[0]), channel(p[1]), channel(p[2]), a as u8]
}

/// Divides the colours of `pixels` (RGBA, 8 bits a channel) by their alpha: premultiplied alpha becomes straight alpha.
pub fn straight_alpha(pixels: &mut [u8]) {
    for pixel in pixels.as_chunks_mut::<4>().0 {
        let alpha = u32::from(pixel[3]);
        if alpha != 0 && alpha != 255 {
            for color in &mut pixel[..3] {
                *color = ((u32::from(*color) * 255 + alpha / 2) / alpha).min(255) as u8;
            }
        }
    }
}

/// The source pixels that each pixel of a side of `to` pixels covers, from a side of `from`
/// pixels (`from` ≥ `to`): for each source pixel, the pixels of the result and the share of
/// each, which add up to 1 for each pixel of the result.
fn shares(from: u32, to: u32) -> Vec<Vec<(usize, f32)>> {
    let step = f64::from(from) / f64::from(to);
    let mut out = vec![Vec::new(); from as usize];
    for d in 0..to as usize {
        let (start, end) = (d as f64 * step, (d + 1) as f64 * step);
        let first = start.floor() as usize;
        let last = (end.ceil() as usize).min(from as usize);
        for (s, pixel) in out.iter_mut().enumerate().take(last).skip(first) {
            let covered = (end.min(s as f64 + 1.0) - start.max(s as f64)).max(0.0);
            if covered > 0.0 {
                pixel.push((d, (covered / step) as f32));
            }
        }
    }
    out
}

impl Level {
    /// A level of `width`×`height` pixels from its premultiplied RGBA bytes.
    pub fn new(width: u32, height: u32, pixels: Vec<u8>) -> Level {
        debug_assert_eq!(pixels.len(), width as usize * height as usize * 4);
        Level { width, height, pixels }
    }

    /// This level at `width`×`height` pixels, each side at most as large as this one's: a box
    /// filter in linear light. The same size gives the same pixels.
    pub fn resample(&self, width: u32, height: u32) -> Level {
        let (width, height) = (width.clamp(1, self.width), height.clamp(1, self.height));
        if (width, height) == (self.width, self.height) {
            return self.clone();
        }
        let t = tables();
        let (sw, dw) = (self.width as usize, width as usize);
        let across = shares(self.width, width);
        let down = shares(self.height, height);
        let mut sum = vec![0f32; dw * height as usize * 4];
        let mut row = vec![0f32; dw * 4];
        let pixels = self.pixels.as_chunks::<4>().0;
        for (y, targets) in down.iter().enumerate() {
            row.fill(0.0);
            for (x, p) in pixels[y * sw..(y + 1) * sw].iter().enumerate() {
                if p[3] == 0 {
                    continue;
                }
                let linear = to_linear(t, p);
                for &(d, share) in &across[x] {
                    for k in 0..4 {
                        row[d * 4 + k] += linear[k] * share;
                    }
                }
            }
            for &(d, share) in targets {
                let line = &mut sum[d * dw * 4..(d + 1) * dw * 4];
                for (to, from) in line.iter_mut().zip(&row) {
                    *to += from * share;
                }
            }
        }
        let pixels = sum.as_chunks::<4>().0.iter().flat_map(|p| to_srgb(t, *p)).collect();
        Level { width, height, pixels }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn level(width: u32, height: u32, pixel: impl Fn(u32, u32) -> [u8; 4]) -> Level {
        let pixel = &pixel;
        let pixels = (0..height).flat_map(|y| (0..width).flat_map(move |x| pixel(x, y))).collect();
        Level::new(width, height, pixels)
    }

    #[test]
    fn the_mean_of_black_and_white_is_the_grey_of_half_the_light() {
        // Thin black and white lines: their mean in linear light is 0.5, which is sRGB 188, not
        // 128 (the mean of the sRGB values, which makes thin lines darker).
        let lines = level(4, 4, |x, _| if x % 2 == 0 { [0, 0, 0, 255] } else { [255; 4] });
        let half = lines.resample(2, 2);
        assert!(
            half.pixels.as_chunks::<4>().0.iter().all(|p| *p == [188, 188, 188, 255]),
            "{half:?}"
        );
    }

    #[test]
    fn a_transparent_neighbour_does_not_darken_an_edge() {
        // Red next to a transparent pixel whose colour is black: with premultiplied alpha, the
        // mean is red at half the opacity, not a dark red.
        let edge = level(2, 1, |x, _| if x == 0 { [255, 0, 0, 255] } else { [0, 0, 0, 0] });
        let one = edge.resample(1, 1);
        assert_eq!(one.pixels, vec![128, 0, 0, 128]);
    }

    #[test]
    fn a_reduction_by_a_share_that_is_not_whole_keeps_a_flat_colour() {
        let flat = level(7, 5, |_, _| [40, 120, 200, 255]);
        let small = flat.resample(3, 2);
        assert!(small.pixels.as_chunks::<4>().0.iter().all(|p| *p == [40, 120, 200, 255]));
    }

    #[test]
    fn the_conversions_give_each_byte_back() {
        let t = tables();
        for c in 0..=255u8 {
            for a in [255u8, 200, 64] {
                let c = c.min(a);
                let back = to_srgb(t, to_linear(t, &[c, c, c, a]));
                assert!(back[0].abs_diff(c) <= 1 && back[3] == a, "{c} {a}: {back:?}");
            }
        }
    }
}
