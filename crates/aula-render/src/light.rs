//! The light of the camera on a picture that is drawn: [`Light::mask`] makes its mask, and
//! [`Light::draw`] puts the colour of the light over the picture where the mask is 0. The player does the
//! same steps with Canvas 2D (`packages/aula-player/src/render/light.ts`): a change here is a change
//! there.
//!
//! A soft mask has no detail, so it is on a small picture of about 480×270 pixels, at each size of the
//! video. The buffers stay for the next picture.

use fearless_simd::{Level, Simd, dispatch};
use fearless_simd_macros::simd;
use vello_cpu::kurbo::{Affine, BezPath};
use vello_cpu::peniko::Fill;
use vello_cpu::{Pixmap, RenderContext, Resources};

/// The rows of a mask, about.
const ROWS: f64 = 270.0;
/// The width and the height of a mask are a multiple of this, so a half has no part of a pixel.
const BLOCK: f64 = 16.0;

/// One shape of a mask, in the pixels of the picture.
pub(crate) struct Area {
    pub(crate) path: BezPath,
    pub(crate) transform: Affine,
    /// The width of the soft edge.
    pub(crate) soft_edge: f64,
    /// How much of the mask it is.
    pub(crate) share: f64,
}

/// A small picture with one opacity for each pixel.
#[derive(Default)]
struct Small {
    width: usize,
    height: usize,
    pixels: Vec<u8>,
}

impl Small {
    fn size(&mut self, width: usize, height: usize) {
        (self.width, self.height) = (width, height);
        self.pixels.resize(width * height, 0);
    }

    /// Row `y`, or the nearest one.
    fn row(&self, y: isize) -> &[u8] {
        &self.pixels[y.clamp(0, self.height as isize - 1) as usize * self.width..][..self.width]
    }

    /// Row `y` of the picture two times larger: 3 : 1 of the nearest pixels on each axis.
    fn doubled(&self, y: isize, to: &mut Vec<u8>) {
        let near = y.div_euclid(2);
        let far = if y.rem_euclid(2) == 0 { near - 1 } else { near + 1 };
        let (near, far) = (self.row(near), self.row(far));
        let last = self.width - 1;
        let at = |x: usize| 3 * u16::from(near[x]) + u16::from(far[x]);
        to.resize(2 * self.width, 0);
        for (x, pair) in to.as_chunks_mut::<2>().0.iter_mut().enumerate() {
            let sum = 3 * at(x) + 8;
            *pair = [x.max(1) - 1, (x + 1).min(last)].map(|side| ((at(side) + sum) >> 4) as u8);
        }
    }

    /// Makes `to` half of it: the mean of 2 × 2 pixels.
    fn halve(&self, to: &mut Small) {
        to.size(self.width.div_ceil(2), self.height.div_ceil(2));
        for (y, to) in to.pixels.chunks_exact_mut(to.width).enumerate() {
            let (a, b) = (self.row(2 * y as isize), self.row(2 * y as isize + 1));
            for ((to, a), b) in to.iter_mut().zip(a.chunks(2)).zip(b.chunks(2)) {
                let sum: u16 =
                    [a[0], a[a.len() - 1], b[0], b[b.len() - 1]].map(u16::from).iter().sum();
                *to = ((sum + 2) >> 2) as u8;
            }
        }
    }
}

/// `a` with `part` of 256 of `b`.
#[inline(always)]
fn lerp(a: u8, b: u8, part: u16) -> u8 {
    ((u16::from(a) * (256 - part) + u16::from(b) * part + 128) >> 8) as u8
}

/// `share` in 1/256.
fn part(share: f64) -> u16 {
    (share.clamp(0.0, 1.0) * 256.0).round() as u16
}

/// Makes the mask `copies[k]` soft by the variance `left`, in its pixels: it gets half the size, and
/// then its own size again. The next step does the same with the half. A part of the last step gives
/// each size between two steps.
fn soften(copies: &mut Vec<Small>, k: usize, left: f64, row: &mut Vec<u8>) {
    if left <= 0.0 {
        return;
    }
    if copies.len() == k + 1 {
        copies.push(Small::default());
    }
    let (from, to) = copies.split_at_mut(k + 1);
    from[k].halve(&mut to[0]);
    soften(copies, k + 1, (left - 1.0) / 4.0, row);
    let (to, from) = copies.split_at_mut(k + 1);
    let (to, part) = (&mut to[k], part(left));
    let width = to.width;
    for (y, line) in to.pixels.chunks_exact_mut(width).enumerate() {
        from[0].doubled(y as isize, row);
        for (to, from) in line.iter_mut().zip(&*row) {
            *to = lerp(*to, *from, part);
        }
    }
}

/// `x` times `y` / 255.
#[inline(always)]
fn times(x: u8, y: u8) -> u8 {
    let t = u16::from(x) * u16::from(y) + 128;
    ((t + (t >> 8)) >> 8) as u8
}

/// Lays the row `over`, whose colours are times their opacity, over `to`. `keep` is what stays of `to`.
fn lay_row(level: Level, to: &mut [u8], over: &[u8], keep: &[u8]) {
    dispatch!(level, simd => lay_row_(simd, to, over, keep));
}
#[simd]
fn lay_row_<S: Simd>(_: S, to: &mut [u8], over: &[u8], keep: &[u8]) {
    for ((to, over), keep) in to.iter_mut().zip(over).zip(keep) {
        *to = over + times(*to, *keep);
    }
}

/// The mask of the light, and its buffers.
#[derive(Default)]
pub(crate) struct Light {
    mask: Small,
    /// One area of the mask before the sum, and its smaller copies.
    copies: Vec<Small>,
    /// The context and the pixels that draw the shapes of the mask.
    shapes: Option<(RenderContext, Pixmap)>,
    /// A row of the mask at two times its size, and the next one.
    row: Vec<u8>,
    next: Vec<u8>,
    /// For each pixel of a row of the picture, its place in `row`.
    columns: Vec<usize>,
    /// The light on a row of the picture, its colours times their opacity, and what stays of the picture below it.
    over: Vec<u8>,
    keep: Vec<u8>,
}

impl Light {
    /// Makes the mask with the sum of `areas`, each with its soft edge, for a picture of `width` × `height`
    /// pixels in which the frame of the video has `rows` rows.
    pub(crate) fn mask(
        &mut self,
        [width, height]: [usize; 2],
        rows: f64,
        areas: &[Area],
        resources: &mut Resources,
    ) {
        let small = |size: usize| (BLOCK * (size as f64 * ROWS / rows / BLOCK).ceil()) as usize;
        let (w, h) = (small(width), small(height));
        let down = h as f64 / height as f64;
        let scale = Affine::scale_non_uniform(w as f64 / width as f64, down);
        self.mask.size(w, h);
        self.mask.pixels.fill(0);
        if self.copies.is_empty() {
            self.copies.push(Small::default());
        }
        let size = (w as u16, h as u16);
        if !self.shapes.as_ref().is_some_and(|(_, map)| (map.width(), map.height()) == size) {
            self.shapes = Some((RenderContext::new(size.0, size.1), Pixmap::new(size.0, size.1)));
        }
        let Some((context, pixmap)) = &mut self.shapes else { unreachable!("made above") };
        for area in areas {
            context.reset();
            context.set_fill_rule(Fill::NonZero);
            context.set_transform(scale * area.transform);
            context.set_paint(vello_cpu::color::palette::css::WHITE);
            context.fill_path(&area.path);
            context.flush();
            context.render(&mut *pixmap, resources);
            self.copies[0].size(w, h);
            let pixels = pixmap.data_as_u8_slice().as_chunks::<4>().0;
            for (to, pixel) in self.copies[0].pixels.iter_mut().zip(pixels) {
                *to = pixel[3];
            }
            // The outline is in the middle of the edge, which is 4 standard deviations.
            soften(&mut self.copies, 0, (area.soft_edge * down / 4.0).powi(2), &mut self.row);
            let share = part(area.share);
            for (to, from) in self.mask.pixels.iter_mut().zip(&self.copies[0].pixels) {
                *to = to.saturating_add(lerp(0, *from, share));
            }
        }
    }

    /// Puts `strength` of `color` over `picture`, `width` pixels wide, where the last mask is 0, and
    /// none of it where the mask is 1. The smooth step ends at two times the size of the mask, and each
    /// pixel of it is then a square: nobody sees it in a soft edge.
    pub(crate) fn draw(
        &mut self,
        picture: &mut [u8],
        width: usize,
        [r, g, b]: [u8; 3],
        strength: f64,
    ) {
        let level = Level::new();
        let height = picture.len() / 4 / width;
        self.over.resize(4 * width, 0);
        self.keep.resize(4 * width, 0);
        // What each value of the mask gives.
        let pixels: [_; 256] = std::array::from_fn(|mask| {
            let share = (strength * (255 - mask) as f64).round() as u8;
            ([r, g, b, 255].map(|channel| times(channel, share)), [255 - share; 4])
        });
        let columns = |x: usize| (2 * x + 1) * self.mask.width / width;
        self.columns.clear();
        self.columns.extend((0..width).map(columns));
        // The light on a row is that on the row before it when the mask is the same: outside the areas.
        self.row.clear();
        let mut last = usize::MAX;
        for (y, line) in picture.chunks_exact_mut(4 * width).enumerate() {
            let row = (2 * y + 1) * self.mask.height / height;
            if row != last {
                last = row;
                self.mask.doubled(row as isize, &mut self.next);
                if self.next != self.row {
                    std::mem::swap(&mut self.next, &mut self.row);
                    let over = self.over.as_chunks_mut::<4>().0.iter_mut();
                    let keep = self.keep.as_chunks_mut::<4>().0.iter_mut();
                    for ((over, keep), &column) in over.zip(keep).zip(&self.columns) {
                        (*over, *keep) = pixels[usize::from(self.row[column])];
                    }
                }
            }
            lay_row(level, line, &self.over, &self.keep);
        }
    }
}
