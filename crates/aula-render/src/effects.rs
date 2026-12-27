//! The effects on a picture that is drawn: [`Effects::blur`], [`Effects::soft_mask`] and
//! [`Effects::mix`]. The player does the same steps with Canvas 2D
//! (`packages/aula-player/src/render/effects.ts`), so the two have the same picture: a change here is a
//! change there.
//!
//! A blur and a mask are small: a pixel of them covers `1 << halvings` pixels of the picture on each
//! axis. The blur runs on the small picture, in passes that are cheap in both painters: a pass is the
//! mean of the picture moved a little to one side and to the other side. [`Effects::mix`] then makes
//! the small picture large again, row by row, with a straight line between two pixels.
//! The three functions keep their buffers: a picture allocates nothing after the first one.

use vello_cpu::kurbo::{Affine, BezPath};
use vello_cpu::peniko::Fill;
use vello_cpu::{Pixmap, RenderContext, Resources};

/// The channels of a pixel of a picture.
const RGBA: usize = 4;
/// The most halvings.
const HALVINGS: u32 = 5;
/// The value of a small picture is that of a byte times this.
const UNIT: u32 = 1 << 7;
/// The value of a byte of 255 in a small picture.
const MOST: u32 = 255 * UNIT;
/// The pixels of a small mask around the picture: an area goes on outside the picture, and its soft edge too.
const MARGIN: usize = 16;
/// The part of the variance of a blur that each pass has, on each axis.
const PASSES: [f64; 3] = [0.125, 0.25, 0.625];

/// A small picture, or a small mask (one channel).
#[derive(Default)]
struct Small {
    width: usize,
    height: usize,
    halvings: u32,
    data: Vec<u16>,
}

impl Small {
    fn size(&mut self, width: usize, height: usize, halvings: u32, channels: usize) {
        (self.width, self.height, self.halvings) = (width, height, halvings);
        self.data.resize(width * height * channels, 0);
    }
}

/// What [`Effects::mix`] mixes over the picture.
pub(crate) enum Over {
    /// One colour, each channel 0 to 255.
    Color([u8; 3]),
    /// The last [`Effects::blur`].
    Blur,
}

/// One shape of a mask, in the pixels of the picture.
pub(crate) struct Area {
    pub(crate) path: BezPath,
    pub(crate) transform: Affine,
    /// The width of the soft edge.
    pub(crate) soft_edge: f64,
    /// How much of the mask it is.
    pub(crate) share: f64,
}

/// The buffers of a blur.
#[derive(Default)]
struct Passes {
    from: Vec<u16>,
    row: Vec<u16>,
}

/// The buffers of the effects.
#[derive(Default)]
pub(crate) struct Effects {
    blurred: Small,
    mask: Small,
    /// The mask of one area, before its sum.
    area: Small,
    /// The context and the pixels that draw the shapes of a mask.
    shapes: Option<(RenderContext, Pixmap)>,
    passes: Passes,
    sums: Vec<u32>,
    row: Vec<u16>,
    large: Vec<u16>,
}

/// The halvings before a blur of `size`: it is then 1.5 to 3 pixels of the small picture.
fn halvings_of(size: f64) -> u32 {
    ((size / 1.5).log2().floor() as u32).clamp(1, HALVINGS)
}

/// The variance that `halvings` and the way back give, in the pixels of the picture.
fn own_variance(halvings: u32) -> f64 {
    let area = f64::from(1u32 << (2 * halvings));
    (area - 1.0) / 12.0 + area / 6.0
}

/// How much of a blur of `size` shows: a size below the least one shows only a part of it.
pub(crate) fn blur_share(size: f64) -> f64 {
    (size * size / own_variance(1)).min(1.0)
}

/// The moves of the passes that make a blur of `size` after `halvings`: how many small pixels to each
/// side, and the rest in 1/256 pixel. A pass that moves by `n + rest` has the variance
/// `n² + (2 n + 1) rest`, because a part of a pixel is a mix of two pixels.
fn moves(size: f64, halvings: u32) -> [(usize, u32); PASSES.len()] {
    let area = f64::from(1u32 << (2 * halvings));
    let variance = ((size * size - own_variance(halvings)) / area).max(0.0);
    PASSES.map(|part| {
        let whole = (part * variance).sqrt().floor();
        let rest = (part * variance - whole * whole) / (2.0 * whole + 1.0);
        (whole as usize, (rest * 256.0).round() as u32)
    })
}

/// The mean of four rows: `near` with 256 − `rest` and `far` with `rest`.
fn mean(to: &mut [u16], near: [&[u16]; 2], far: [&[u16]; 2], rest: u32) {
    let length = to.len();
    let ([a, b], [c, d]) = (near.map(|x| &x[..length]), far.map(|x| &x[..length]));
    for k in 0..length {
        let near = u32::from(a[k]) + u32::from(b[k]);
        let far = u32::from(c[k]) + u32::from(d[k]);
        to[k] = ((near * (256 - rest) + far * rest + 256) >> 9) as u16;
    }
}

/// Blurs `small` with the passes `moves`: each sideways, then each up and down.
fn passes(small: &mut Small, channels: usize, moves: &[(usize, u32)], kept: &mut Passes) {
    let length = small.width * channels;
    let Passes { from, row } = kept;
    for &(whole, rest) in moves.iter().filter(|(whole, rest)| whole + *rest as usize > 0) {
        let edge = (whole + 1) * channels;
        row.resize(length + 2 * edge, 0);
        for to in small.data.chunks_exact_mut(length) {
            // The row, with its first and its last pixel again at the ends.
            row[edge..edge + length].copy_from_slice(to);
            for k in 0..=whole {
                row[k * channels..(k + 1) * channels].copy_from_slice(&to[..channels]);
                let at = edge + length + k * channels;
                row[at..at + channels].copy_from_slice(&to[length - channels..]);
            }
            let by = whole * channels;
            let near = [&row[edge - by..], &row[edge + by..]];
            let far = [&row[edge - by - channels..], &row[edge + by + channels..]];
            mean(to, near, far, rest);
        }
    }
    let last = small.height - 1;
    for &(whole, rest) in moves.iter().filter(|(whole, rest)| whole + *rest as usize > 0) {
        from.resize(small.data.len(), 0);
        std::mem::swap(from, &mut small.data);
        let line = |y: usize| &from[y * length..][..length];
        for (y, to) in small.data.chunks_exact_mut(length).enumerate() {
            let near = [line(y.saturating_sub(whole)), line((y + whole).min(last))];
            let far = [line(y.saturating_sub(whole + 1)), line((y + whole + 1).min(last))];
            mean(to, near, far, rest);
        }
    }
}

/// Mixes row `y` of `small` made large, in `to`: its pixels are from half a small pixel before the first
/// one.
fn enlarge(small: &Small, y: usize, row: &mut Vec<u16>, to: &mut Vec<u16>) {
    let scale = 1usize << small.halvings;
    let shift = small.halvings + 1;
    let length = small.width * RGBA;
    // Pixel `y` is between the middles of two small pixels, `part` of 2 × `scale` from the first.
    let at = 2 * y + 1 + scale;
    let (k, part) = (at / (2 * scale), (at % (2 * scale)) as u32);
    let line = |k: usize| &small.data[k * length..][..length];
    let (a, b) = (line(k.max(1) - 1), line(k.min(small.height - 1)));
    let whole = 2 * scale as u32;
    row.resize(length, 0);
    for ((x, a), b) in row.iter_mut().zip(a).zip(b) {
        *x = ((u32::from(*a) * (whole - part) + u32::from(*b) * part) >> shift) as u16;
    }
    to.resize((small.width + 1) * scale * RGBA, 0);
    let pixels = row.as_chunks::<RGBA>().0;
    for (k, block) in to.chunks_exact_mut(scale * RGBA).enumerate() {
        let (a, b) = (&pixels[k.max(1) - 1], &pixels[k.min(small.width - 1)]);
        for (n, pixel) in block.as_chunks_mut::<RGBA>().0.iter_mut().enumerate() {
            let part = 2 * n as u32 + 1;
            for c in 0..RGBA {
                pixel[c] =
                    ((u32::from(a[c]) * (whole - part) + u32::from(b[c]) * part) >> shift) as u16;
            }
        }
    }
}

impl Effects {
    /// Makes a small copy of `picture`, `width` pixels wide, with a blur of the standard deviation
    /// `size` in pixels.
    pub(crate) fn blur(&mut self, picture: &[u8], width: usize, size: f64) {
        let height = picture.len() / (RGBA * width);
        let halvings = halvings_of(size);
        let scale = 1usize << halvings;
        self.blurred.size(width.div_ceil(scale), height.div_ceil(scale), halvings, RGBA);
        let length = self.blurred.width * RGBA;
        self.sums.resize(length, 0);
        let shift = 2 * halvings;
        for (y, to) in self.blurred.data.chunks_exact_mut(length).enumerate() {
            self.sums.fill(0);
            for k in 0..scale {
                let y = (y * scale + k).min(height - 1);
                let line = &picture[y * width * RGBA..][..width * RGBA];
                let sums = self.sums.as_chunks_mut::<RGBA>().0;
                for (sum, block) in sums.iter_mut().zip(line.chunks(scale * RGBA)) {
                    let pixels = block.as_chunks::<RGBA>().0;
                    for pixel in pixels {
                        for c in 0..RGBA {
                            sum[c] += u32::from(pixel[c]);
                        }
                    }
                    // The last pixel again, when the last block is not full.
                    let missing = (scale - pixels.len()) as u32;
                    for c in 0..RGBA {
                        sum[c] += missing * u32::from(pixels[pixels.len() - 1][c]);
                    }
                }
            }
            for (x, sum) in to.iter_mut().zip(&self.sums) {
                *x = ((sum * UNIT) >> shift) as u16;
            }
        }
        passes(&mut self.blurred, RGBA, &moves(size, halvings), &mut self.passes);
    }

    /// Makes the mask of a picture of `width` × `height`: the sum of `areas`, each with its soft edge.
    pub(crate) fn soft_mask(
        &mut self,
        areas: &[Area],
        (width, height): (usize, usize),
        resources: &mut Resources,
    ) {
        // The outline is in the middle of the edge, which is 4 standard deviations.
        let size = |area: &Area| area.soft_edge / 4.0;
        let least = areas.iter().map(size).fold(f64::INFINITY, f64::min);
        let halvings = halvings_of(least);
        let small = |x: usize| x.div_ceil(1 << halvings) + 2 * MARGIN;
        self.mask.size(small(width), small(height), halvings, 1);
        self.mask.data.fill(0);
        self.area.size(small(width), small(height), halvings, 1);
        let (w, h) = (self.area.width as u16, self.area.height as u16);
        let fits =
            |shapes: &(RenderContext, Pixmap)| (shapes.1.width(), shapes.1.height()) == (w, h);
        if !self.shapes.as_ref().is_some_and(fits) {
            self.shapes = Some((RenderContext::new(w, h), Pixmap::new(w, h)));
        }
        let Some((context, pixmap)) = &mut self.shapes else { unreachable!("made above") };
        let down = Affine::translate((MARGIN as f64, MARGIN as f64))
            * Affine::scale(1.0 / f64::from(1u32 << halvings));
        for area in areas {
            context.reset();
            context.set_fill_rule(Fill::NonZero);
            context.set_transform(down * area.transform);
            context.set_paint(vello_cpu::color::palette::css::WHITE);
            context.fill_path(&area.path);
            context.flush();
            context.render(&mut *pixmap, resources);
            let pixels = pixmap.data_as_u8_slice().as_chunks::<RGBA>().0;
            for (x, pixel) in self.area.data.iter_mut().zip(pixels) {
                *x = u16::from(pixel[3]) * UNIT as u16;
            }
            passes(&mut self.area, 1, &moves(size(area), halvings), &mut self.passes);
            let share = (area.share * 65536.0).round() as u32;
            for (sum, x) in self.mask.data.iter_mut().zip(&self.area.data) {
                *sum = (u32::from(*sum) + ((u32::from(*x) * share) >> 16)).min(MOST) as u16;
            }
        }
    }

    /// Mixes `over` over `picture`, `width` pixels wide: `strength` of it where the last mask is 0, and
    /// none where it is 1.
    pub(crate) fn mix(&mut self, picture: &mut [u8], width: usize, over: &Over, strength: f64) {
        self.cut(picture.len() / (RGBA * width), width, over);
        let strength = (strength * 256.0).round() as u32;
        let half = (1usize << self.blurred.halvings) / 2;
        for (y, line) in picture.chunks_exact_mut(width * RGBA).enumerate() {
            enlarge(&self.blurred, y, &mut self.row, &mut self.large);
            let over = self.large[half * RGBA..].as_chunks::<RGBA>().0;
            for (p, over) in line.as_chunks_mut::<RGBA>().0.iter_mut().zip(over) {
                let stays = MOST * 256 - u32::from(over[3]) * strength;
                for c in 0..RGBA {
                    // 255 × 128 × 256 for all of a pixel.
                    let sum =
                        u32::from(p[c]) * (stays >> 8) + u32::from(over[c]) * strength / 256 * 255;
                    p[c] = ((sum + MOST / 2) / MOST) as u8;
                }
            }
        }
    }

    /// Takes the mask away from `over`: `blurred` is then a small picture with an opacity, its colours
    /// times its opacity.
    fn cut(&mut self, height: usize, width: usize, over: &Over) {
        let halvings = match over {
            Over::Color(_) => self.mask.halvings,
            Over::Blur => self.blurred.halvings,
        };
        if let Over::Color([r, g, b]) = over {
            let scale = 1usize << halvings;
            self.blurred.size(width.div_ceil(scale), height.div_ceil(scale), halvings, RGBA);
            let color = [*r, *g, *b, 255].map(|x| u16::from(x) * UNIT as u16);
            self.blurred.data.as_chunks_mut::<RGBA>().0.fill(color);
        }
        let mask = &self.mask;
        let at = |x: usize, y: usize| {
            let (x, y) = ((x + MARGIN).min(mask.width - 1), (y + MARGIN).min(mask.height - 1));
            u32::from(mask.data[y * mask.width + x])
        };
        let value = |x: usize, y: usize| {
            if halvings >= mask.halvings {
                // The mean of the pixels of the mask in this pixel.
                let more = halvings - mask.halvings;
                let step = 1usize << more;
                let in_row = |v: usize| (0..step).map(move |u| (u, v));
                let sum: u32 = (0..step)
                    .flat_map(in_row)
                    .map(|(u, v)| at((x << more) + u, (y << more) + v))
                    .sum();
                return sum >> (2 * more);
            }
            // The place of this pixel between the middles of four pixels of the mask.
            let whole = 2u32 << (mask.halvings - halvings);
            let place = |x: usize| {
                let x = 2 * x as u32 + 1 + whole / 2;
                ((x / whole) as usize, x % whole)
            };
            let ((x, u), (y, v)) = (place(x), place(y));
            // One pixel of the margin is before the first one of the picture.
            let line = |y: usize| {
                let before = mask.data[(y + MARGIN - 1) * mask.width + x + MARGIN - 1];
                let next = mask.data[(y + MARGIN - 1) * mask.width + x + MARGIN];
                (u32::from(before) * (whole - u) + u32::from(next) * u) / whole
            };
            (line(y) * (whole - v) + line(y + 1) * v) / whole
        };
        let length = self.blurred.width * RGBA;
        for (y, line) in self.blurred.data.chunks_exact_mut(length).enumerate() {
            for (x, pixel) in line.as_chunks_mut::<RGBA>().0.iter_mut().enumerate() {
                let stays = MOST - value(x, y);
                for c in pixel {
                    *c = (u32::from(*c) * stays / MOST) as u16;
                }
            }
        }
    }
}
