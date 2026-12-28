//! The effects on a picture that is drawn: [`Effects::blur`], [`Effects::soft_mask`] and
//! [`Effects::mix`], and [`Effects::lay`] puts the result over the picture. A light with no blur is only
//! [`Effects::soft_mask`] and [`Effects::light`]. The player does the same steps with Canvas 2D
//! (`packages/aula-player/src/render/effects.ts`): a change here is a change there.
//!
//! It is the blur of a game: a small copy of the picture gets smaller and larger again. A strong blur
//! has no detail, so its copy has about 480×270 pixels, at each size of the video. The pixels of that
//! copy show in a weak blur, for example at the start of a transition: its copy has about 960×540
//! pixels. A mask is always soft, and it has the small size. The large picture is read one time (8 pixels
//! for each pixel of the small copy), and written one time for all the effects together. The buffers
//! stay for the next picture.

use fearless_simd::{Level, Simd, dispatch};
use fearless_simd_macros::simd;
use vello_cpu::kurbo::{Affine, BezPath};
use vello_cpu::peniko::Fill;
use vello_cpu::{Pixmap, RenderContext, Resources};

/// The rows of a mask and of the small copy for a strong blur, about: the width and the height are a
/// multiple of 16, so a half has no part of a pixel. The copy for a weak blur is two times as large.
const ROWS: f64 = 270.0;
/// The variance of a small copy that is large again, in pixels of the small copy.
const OWN: f64 = 0.3;
/// The variance of the step to half the small size and back, and that of the two passes on it with `reach` 1.
const HALF: f64 = 2.6;
const PASSES: f64 = 8.0;

/// A small picture with `C` bytes for each pixel: 4 for a picture, 1 for a mask.
struct Small<const C: usize> {
    width: usize,
    height: usize,
    pixels: Vec<[u8; C]>,
}

impl<const C: usize> Default for Small<C> {
    fn default() -> Self {
        Small { width: 0, height: 0, pixels: Vec::new() }
    }
}

impl<const C: usize> Small<C> {
    fn size(&mut self, width: usize, height: usize) {
        (self.width, self.height) = (width, height);
        self.pixels.resize(width * height, [0; C]);
    }

    /// Row `y`, or the nearest one.
    fn row(&self, y: isize) -> &[[u8; C]] {
        &self.pixels[y.clamp(0, self.height as isize - 1) as usize * self.width..][..self.width]
    }
}

/// What [`Effects::mix`] puts over the picture.
pub(crate) enum What {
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

/// The buffers of the effects.
#[derive(Default)]
pub(crate) struct Effects {
    width: usize,
    height: usize,
    /// The small copy of the picture, its half, and a pass on the half.
    copy: Small<4>,
    smaller: Small<4>,
    passed: Small<4>,
    /// The mask, one area of it before its sum, and the smaller copies of the area.
    mask: Small<1>,
    levels: Vec<Small<1>>,
    /// All the effects together, their colours times their opacity.
    over: Small<4>,
    /// The context and the pixels that draw the shapes of a mask.
    shapes: Option<(RenderContext, Pixmap)>,
    /// The first column of the picture in each of the two blocks of a pixel of the small copy, and the
    /// column of the last smooth step for each pixel of the picture.
    columns: Vec<[usize; 2]>,
    back: Vec<usize>,
    rows: [Vec<[u8; 4]>; 3],
    /// Two rows of the mask at two times its size, for a weak blur and for a light with no blur.
    masks: [Vec<[u8; 1]>; 2],
}

/// `a` with `part` of 256 of `b`.
#[inline(always)]
fn lerp(a: u8, b: u8, part: u16) -> u8 {
    ((u16::from(a) * (256 - part) + u16::from(b) * part + 128) >> 8) as u8
}

/// `x` times `y` / 255.
#[inline(always)]
fn times(x: u8, y: u8) -> u8 {
    let t = u16::from(x) * u16::from(y) + 128;
    ((t + (t >> 8)) >> 8) as u8
}

/// `share` in 1/256.
fn part(share: f64) -> u16 {
    (share.clamp(0.0, 1.0) * 256.0).round() as u16
}

/// The pixels of a block of [`double`]. The compiler makes a loop over a block parallel, and not one
/// over pairs of pixels.
const BLOCK: usize = 32;

/// A row that is two times larger, from its two nearest rows: 3 : 1 on each axis.
fn double<const C: usize>(level: Level, near: &[[u8; C]], far: &[[u8; C]], to: &mut [[u8; C]]) {
    dispatch!(level, simd => double_(simd, near, far, to));
}
#[simd]
fn double_<S: Simd, const C: usize>(_: S, near: &[[u8; C]], far: &[[u8; C]], to: &mut [[u8; C]]) {
    let last = near.len() - 1;
    let sum = |x: usize| -> [u16; C] {
        let (near, far) = (near[x], far[x]);
        std::array::from_fn(|c| 3 * u16::from(near[c]) + u16::from(far[c]))
    };
    for (k, to) in to.chunks_mut(2 * BLOCK).enumerate() {
        let (at, length) = (k * BLOCK, to.len() / 2);
        // The sums of the block, with one pixel more at each end.
        let mut sums = [[0u16; C]; BLOCK + 2];
        let nears =
            near[at..at + length].as_flattened().iter().zip(far[at..at + length].as_flattened());
        for (to, (near, far)) in sums[1..].as_flattened_mut().iter_mut().zip(nears) {
            *to = 3 * u16::from(*near) + u16::from(*far);
        }
        sums[0] = sum(at.max(1) - 1);
        sums[length + 1] = sum((at + length).min(last));
        let (mut left, mut right) = ([[0u8; C]; BLOCK], [[0u8; C]; BLOCK]);
        let sides = [(&mut left, &sums[..BLOCK]), (&mut right, &sums[2..])];
        for (to, side) in sides {
            let middle = sums[1..=BLOCK].as_flattened();
            for ((to, side), middle) in
                to.as_flattened_mut().iter_mut().zip(side.as_flattened()).zip(middle)
            {
                *to = ((side + 3 * middle + 8) >> 4) as u8;
            }
        }
        for ((pair, left), right) in to.as_chunks_mut::<2>().0.iter_mut().zip(&left).zip(&right) {
            *pair = [*left, *right];
        }
    }
}

/// `to` with `part` of 256 of `from`.
fn lerp_row(level: Level, to: &mut [u8], from: &[u8], part: u16) {
    dispatch!(level, simd => lerp_row_(simd, to, from, part));
}
#[simd]
fn lerp_row_<S: Simd>(_: S, to: &mut [u8], from: &[u8], part: u16) {
    for (to, from) in to.iter_mut().zip(from) {
        *to = lerp(*to, *from, part);
    }
}

/// Makes `to` the mean of two copies of `from`: one moved by `reach` of a pixel to the top and to the left, and one to
/// the other side. With `turned`, one goes to the top and to the right.
fn pass(level: Level, from: &Small<4>, to: &mut Small<4>, reach: f64, turned: bool) {
    to.size(from.width, from.height);
    let (width, part) = (from.width, part(reach));
    for (y, to) in to.pixels.chunks_exact_mut(width).enumerate() {
        let y = y as isize;
        let (above, now, below) = (from.row(y - 1), from.row(y), from.row(y + 1));
        let (left, right) = if turned { (below, above) } else { (above, below) };
        dispatch!(level, simd => pass_row(simd, to, [left, now, right], part));
        for x in [0, width - 1] {
            let near = |row: &[[u8; 4]], x: usize, c: usize| lerp(now[x][c], row[x][c], part);
            let (before, after) = (x.max(1) - 1, (x + 1).min(width - 1));
            to[x] = std::array::from_fn(|c| {
                let a = lerp(near(left, x, c), near(left, before, c), part);
                let b = lerp(near(right, x, c), near(right, after, c), part);
                ((u16::from(a) + u16::from(b) + 1) >> 1) as u8
            });
        }
    }
}
/// The row `to` of [`pass`], without its first and last pixel.
#[simd]
fn pass_row<S: Simd>(_: S, to: &mut [[u8; 4]], [left, now, right]: [&[[u8; 4]]; 3], part: u16) {
    let to = to.as_flattened_mut();
    let inner = to.len() - 8;
    let to = &mut to[4..4 + inner];
    let (left, now, right) = (left.as_flattened(), now.as_flattened(), right.as_flattened());
    let (a, b) = (&left[4..4 + inner], &left[..inner]);
    let (c, d) = (&right[4..4 + inner], &right[8..8 + inner]);
    let (n, before, after) = (&now[4..4 + inner], &now[..inner], &now[8..8 + inner]);
    for i in 0..inner {
        let one = lerp(lerp(n[i], a[i], part), lerp(before[i], b[i], part), part);
        let two = lerp(lerp(n[i], c[i], part), lerp(after[i], d[i], part), part);
        to[i] = ((u16::from(one) + u16::from(two) + 1) >> 1) as u8;
    }
}

/// `to` with `part` of 256 of the mean of `a` and `b`.
fn mean_row(level: Level, to: &mut [u8], a: &[u8], b: &[u8], part: u16) {
    dispatch!(level, simd => mean_row_(simd, to, a, b, part));
}
#[simd]
fn mean_row_<S: Simd>(_: S, to: &mut [u8], a: &[u8], b: &[u8], part: u16) {
    for ((to, a), b) in to.iter_mut().zip(a).zip(b) {
        *to = lerp(*to, ((u16::from(*a) + u16::from(*b) + 1) >> 1) as u8, part);
    }
}

/// `to` with `strength` of 256 of `what`, less where `mask` is more.
fn mix_row(level: Level, to: &mut [[u8; 4]], what: &[[u8; 4]], mask: &[[u8; 1]], strength: u16) {
    dispatch!(level, simd => mix_row_(simd, to, what, mask, strength));
}
#[simd]
fn mix_row_<S: Simd>(_: S, to: &mut [[u8; 4]], what: &[[u8; 4]], mask: &[[u8; 1]], strength: u16) {
    let blocks = to.chunks_mut(BLOCK).zip(what.chunks(BLOCK)).zip(mask.chunks(BLOCK));
    for ((to, what), mask) in blocks {
        let mut shares = [[0u8; 4]; BLOCK];
        for (share, mask) in shares.iter_mut().zip(mask) {
            *share = [lerp(0, 255 - mask[0], strength); 4];
        }
        let bytes = to.as_flattened_mut().iter_mut().zip(what.as_flattened());
        for ((to, what), share) in bytes.zip(shares.as_flattened()) {
            *to = times(*to, 255 - *share) + times(*what, *share);
        }
    }
}

/// Row `y` of `from` made two times larger.
#[inline(always)]
fn doubled<const C: usize>(level: Level, from: &Small<C>, y: isize, to: &mut [[u8; C]]) {
    let near = y.div_euclid(2);
    let far = if y.rem_euclid(2) == 0 { near - 1 } else { near + 1 };
    double(level, from.row(near), from.row(far), to);
}

/// Makes `to` half of `from`: the mean of 2 × 2 pixels.
fn halve<const C: usize>(from: &Small<C>, to: &mut Small<C>) {
    to.size(from.width.div_ceil(2), from.height.div_ceil(2));
    for (y, to) in to.pixels.chunks_exact_mut(to.width).enumerate() {
        let (a, b) = (from.row(2 * y as isize), from.row(2 * y as isize + 1));
        for ((to, a), b) in to.iter_mut().zip(a.chunks(2)).zip(b.chunks(2)) {
            let sum = |c: usize| {
                [a[0][c], a[a.len() - 1][c], b[0][c], b[b.len() - 1][c]]
                    .map(u16::from)
                    .iter()
                    .sum::<u16>()
            };
            *to = std::array::from_fn(|c| ((sum(c) + 2) >> 2) as u8);
        }
    }
}

/// Makes the mask `copies[k]` soft by the variance `left`, in its pixels: it gets half the size, and
/// then its own size again. The next step does the same with the half. A part of the last step gives
/// each size between two steps.
fn soften(level: Level, copies: &mut Vec<Small<1>>, k: usize, left: f64, row: &mut Vec<[u8; 1]>) {
    if left <= 0.0 {
        return;
    }
    if copies.len() == k + 1 {
        copies.push(Small::default());
    }
    let (from, to) = copies.split_at_mut(k + 1);
    halve(&from[k], &mut to[0]);
    soften(level, copies, k + 1, (left - 1.0) / 4.0, row);
    let (to, from) = copies.split_at_mut(k + 1);
    let (to, part) = (&mut to[k], part(left));
    let width = to.width;
    row.resize(2 * from[0].width, [0]);
    for (y, line) in to.pixels.chunks_exact_mut(width).enumerate() {
        doubled(level, &from[0], y as isize, row);
        lerp_row(level, line.as_flattened_mut(), row.as_flattened(), part);
    }
}

/// The mean of 8 pixels, two blocks of 2 × 2: two pixels at each place of `at` in a row.
#[inline(always)]
fn mean(rows: [&[[u8; 4]]; 4], at: [usize; 4]) -> [u8; 4] {
    // Two channels in one number, each in 16 bits.
    const CHANNELS: u32 = 0x00ff_00ff;
    let (mut even, mut odd) = (0x0004_0004u32, 0x0004_0004u32);
    for (row, at) in rows.into_iter().zip(at) {
        for pixel in [row[at], row[at + 1]] {
            let pixel = u32::from_le_bytes(pixel);
            even += pixel & CHANNELS;
            odd += (pixel >> 8) & CHANNELS;
        }
    }
    (((even >> 3) & CHANNELS) | (((odd >> 3) & CHANNELS) << 8)).to_le_bytes()
}

/// Makes `to` as wide as the picture: pixel `x` is the pixel `columns[x]` of `from`. `keep` is what stays of the picture
/// below each one.
fn widen(
    level: Level,
    from: &[[u8; 4]],
    columns: &[usize],
    to: &mut [[u8; 4]],
    keep: &mut [[u8; 4]],
) {
    dispatch!(level, simd => widen_(simd, from, columns, to, keep));
}
#[simd]
fn widen_<S: Simd>(
    _: S,
    from: &[[u8; 4]],
    columns: &[usize],
    to: &mut [[u8; 4]],
    keep: &mut [[u8; 4]],
) {
    if to.len() == 2 * from.len() {
        for (pair, pixel) in to.as_chunks_mut::<2>().0.iter_mut().zip(from) {
            *pair = [*pixel; 2];
        }
    } else if to.len() == from.len() {
        to.copy_from_slice(from);
    } else {
        for (to, x) in to.iter_mut().zip(columns) {
            *to = from[*x];
        }
    }
    for (keep, to) in keep.iter_mut().zip(to) {
        *keep = ((!u32::from_le_bytes(*to) >> 24) * 0x0101_0101).to_le_bytes();
    }
}

/// Makes `to` the row `over`, whose colours are times their opacity, over itself. `keep` is what stays of `to`.
fn lay_row(level: Level, to: &mut [u8], over: &[u8], keep: &[u8]) {
    dispatch!(level, simd => lay_row_(simd, to, over, keep));
}
#[simd]
fn lay_row_<S: Simd>(_: S, to: &mut [u8], over: &[u8], keep: &[u8]) {
    for ((to, over), keep) in to.iter_mut().zip(over).zip(keep) {
        *to = over + times(*to, *keep);
    }
}

impl Effects {
    /// Starts the effects of a picture of `width` × `height` pixels, in which the frame of the video has
    /// `rows` rows: there is nothing over it. `blur` is the size of the [`Effects::blur`] that comes, 0 for none.
    pub(crate) fn start(&mut self, width: usize, height: usize, rows: f64, blur: f64) {
        let small = |size: usize| 16 * (size as f64 * ROWS / rows / 16.0).ceil() as usize;
        self.mask.size(small(width), small(height));
        // The large copy takes each blur that its two passes can make.
        let weak = blur > 0.0 && (blur * 2.0 * ROWS / rows).powi(2) <= OWN + HALF + PASSES;
        let times = if weak { 2 } else { 1 };
        let (w, h) = (times * self.mask.width, times * self.mask.height);
        if (self.width, self.height, self.over.width, self.over.height) != (width, height, w, h) {
            (self.width, self.height) = (width, height);
            let at = |x: usize, by: f64| {
                let middle = (x as f64 + 0.5) * width as f64 / w as f64 + by;
                (middle.round().max(1.0) as usize).min(width - 1)
            };
            self.columns.clear();
            self.columns.extend((0..w).map(|x| [at(x, -1.0) - 1, at(x, 1.0) - 1]));
            self.back.clear();
            self.back.extend((0..width).map(|x| (2 * x + 1) * w / width));
        }
        self.over.size(w, h);
        self.over.pixels.fill([0; 4]);
    }

    /// The variance of a blur of the standard deviation `size` in pixels of the picture, in pixels of
    /// the small copy.
    fn variance(&self, size: f64) -> f64 {
        (size * self.over.height as f64 / self.height as f64).powi(2)
    }

    /// How much of a blur of `size` shows: a size below that of the small copy shows only a part of it.
    pub(crate) fn blur_share(&self, size: f64) -> f64 {
        (self.variance(size) / OWN).min(1.0)
    }

    /// Makes a small copy of `picture` with a blur of the standard deviation `size`, in pixels of the
    /// picture.
    pub(crate) fn blur(&mut self, picture: &[[u8; 4]], size: f64) {
        let level = Level::new();
        let left = self.variance(size) - OWN;
        let (w, h) = (self.over.width, self.over.height);
        self.copy.size(w, h);
        for (y, to) in self.copy.pixels.chunks_exact_mut(w).enumerate() {
            let middle = (y as f64 + 0.5) * self.height as f64 / h as f64;
            let line = |by: f64, k: usize| {
                let y = ((middle + by).round().max(1.0) as usize).min(self.height - 1) - k;
                &picture[y * self.width..][..self.width]
            };
            let (a, b, c, d) = (line(-1.0, 1), line(-1.0, 0), line(1.0, 1), line(1.0, 0));
            for (to, &[i, j]) in to.iter_mut().zip(&self.columns) {
                *to = mean([a, b, c, d], [i, i, j, j]);
            }
        }
        // Each mean is across the other diagonal, so the blur is about as wide in each direction.
        self.smaller.size(w / 2, h / 2);
        for (y, to) in self.smaller.pixels.chunks_exact_mut(w / 2).enumerate() {
            let line = |by: isize| self.copy.row(2 * y as isize + by);
            let (a, b, c, d) = (line(-1), line(0), line(1), line(2));
            for (x, to) in to.iter_mut().enumerate() {
                let (left, right) = ((2 * x).max(1) - 1, (2 * x + 1).min(w - 2));
                *to = mean([a, b, c, d], [right, right, left, left]);
            }
        }
        // Two passes across the two diagonals make it soft in each direction. Their reach gives the size.
        let reach = ((left - HALF) / PASSES).clamp(0.0, 1.0);
        pass(level, &self.smaller, &mut self.passed, reach, false);
        pass(level, &self.passed, &mut self.smaller, reach, true);
        let [above, now, below] = &mut self.rows;
        // A mean again, across the other diagonal: a shape would show the pixels of the smaller copy at
        // its edge.
        let first = part(left / HALF);
        for row in [&mut *above, &mut *now, &mut *below] {
            row.resize(w, [0; 4]);
        }
        doubled(level, &self.smaller, -1, above);
        doubled(level, &self.smaller, 0, now);
        for (y, line) in self.copy.pixels.chunks_exact_mut(w).enumerate() {
            doubled(level, &self.smaller, y as isize + 1, below);
            // The columns at the two borders have no pixel on one side: the nearest one is there.
            for x in [0, w - 1] {
                let (a, b) = (above[x.max(1) - 1], below[(x + 1).min(w - 1)]);
                mean_row(level, &mut line[x], &a, &b, first);
            }
            let line = &mut line.as_flattened_mut()[4..4 * (w - 1)];
            let (a, b) = (&above.as_flattened()[..line.len()], &below.as_flattened()[8..]);
            mean_row(level, line, a, b, first);
            std::mem::swap(above, now);
            std::mem::swap(now, below);
        }
    }

    /// Makes the mask with the sum of `areas`, each with its soft edge.
    pub(crate) fn soft_mask(&mut self, areas: &[Area], resources: &mut Resources) {
        let (w, h) = (self.mask.width, self.mask.height);
        let scale =
            Affine::scale_non_uniform(w as f64 / self.width as f64, h as f64 / self.height as f64);
        self.mask.pixels.fill([0]);
        if self.levels.is_empty() {
            self.levels.push(Small::default());
        }
        let size = (w as u16, h as u16);
        if !self.shapes.as_ref().is_some_and(|(_, map)| (map.width(), map.height()) == size) {
            self.shapes = Some((RenderContext::new(size.0, size.1), Pixmap::new(size.0, size.1)));
        }
        let Some((context, pixmap)) = &mut self.shapes else { unreachable!("made above") };
        let level = Level::new();
        let mut row = Vec::new();
        for area in areas {
            context.reset();
            context.set_fill_rule(Fill::NonZero);
            context.set_transform(scale * area.transform);
            context.set_paint(vello_cpu::color::palette::css::WHITE);
            context.fill_path(&area.path);
            context.flush();
            context.render(&mut *pixmap, resources);
            self.levels[0].size(w, h);
            let pixels = pixmap.data_as_u8_slice().as_chunks::<4>().0;
            for (to, pixel) in self.levels[0].pixels.iter_mut().zip(pixels) {
                to[0] = pixel[3];
            }
            // The outline is in the middle of the edge, which is 4 standard deviations.
            let edge = area.soft_edge * h as f64 / self.height as f64;
            soften(level, &mut self.levels, 0, (edge / 4.0).powi(2), &mut row);
            let share = part(area.share);
            for (to, from) in self.mask.pixels.iter_mut().zip(&self.levels[0].pixels) {
                to[0] = to[0].saturating_add(lerp(0, from[0], share));
            }
        }
    }

    /// Puts `what` over the picture: `strength` of it where the last mask is 0, and none where it is 1.
    pub(crate) fn mix(&mut self, what: &What, strength: f64) {
        let (level, strength) = (Level::new(), part(strength));
        let color = match what {
            What::Color([r, g, b]) => vec![[*r, *g, *b, 255]; self.over.width],
            What::Blur => Vec::new(),
        };
        let large = self.over.width > self.mask.width;
        let [_, row] = &mut self.masks;
        row.resize(2 * self.mask.width, [0]);
        for (y, over) in self.over.pixels.chunks_exact_mut(self.over.width).enumerate() {
            let mask = if large {
                doubled(level, &self.mask, y as isize, row);
                &row[..]
            } else {
                self.mask.row(y as isize)
            };
            let what = if color.is_empty() { self.copy.row(y as isize) } else { &color };
            mix_row(level, over, what, mask, strength);
        }
    }

    /// Puts `strength` of `color` over `picture` where the last mask is 0, and none of it where the mask is
    /// 1. It is for a light with no blur, and needs no [`Effects::lay`]. The last step is as there.
    pub(crate) fn light(&mut self, picture: &mut [[u8; 4]], [r, g, b]: [u8; 3], strength: f64) {
        let level = Level::new();
        let ([_, over, keep], [now, next]) = (&mut self.rows, &mut self.masks);
        over.resize(self.width, [0; 4]);
        keep.resize(self.width, [0; 4]);
        // What each value of the mask gives.
        let pixels: [_; 256] = std::array::from_fn(|mask| {
            let share = (strength * (255 - mask) as f64).round() as u8;
            ([r, g, b, 255].map(|channel| times(channel, share)), [255 - share; 4])
        });
        // The light on a row is that on the row before it when the mask is the same: outside the areas.
        now.clear();
        next.resize(2 * self.mask.width, [0]);
        let mut last = usize::MAX;
        for (y, line) in picture.chunks_exact_mut(self.width).enumerate() {
            let row = (2 * y + 1) * self.mask.height / self.height;
            if row != last {
                last = row;
                doubled(level, &self.mask, row as isize, next);
                if next != now {
                    now.clone_from(next);
                    for ((over, keep), &column) in over.iter_mut().zip(&mut *keep).zip(&self.back) {
                        (*over, *keep) = pixels[usize::from(now[column][0])];
                    }
                }
            }
            lay_row(level, line.as_flattened_mut(), over.as_flattened(), keep.as_flattened());
        }
    }

    /// Lays all the effects over `picture`. The smooth step ends at two times the small size, and each
    /// pixel of it is then a square: nobody sees it in a soft picture.
    pub(crate) fn lay(&mut self, picture: &mut [[u8; 4]]) {
        let [middle, over, keep] = &mut self.rows;
        middle.resize(2 * self.over.width, [0; 4]);
        over.resize(self.width, [0; 4]);
        keep.resize(self.width, [0; 4]);
        let level = Level::new();
        let mut last = usize::MAX;
        for (y, line) in picture.chunks_exact_mut(self.width).enumerate() {
            let row = (2 * y + 1) * self.over.height / self.height;
            if row != last {
                last = row;
                doubled(level, &self.over, row as isize, middle);
                widen(level, middle, &self.back, over, keep);
            }
            lay_row(level, line.as_flattened_mut(), over.as_flattened(), keep.as_flattened());
        }
    }
}
