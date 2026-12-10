//! The rules of the keys of a layer: how a look is a
//! base path and a transform of it (`fit`), when two looks may interpolate (`Encoding::joins`),
//! where the keys of a property are in time (`Keying::place`), and which linear keys are left out
//! (`prune`).

use crate::record::{Bez, Look};

/// To 0.001: the points of a path. The player halves a curve until its handles are within
/// 0.1 px of the chord, as Cairo does, and some curves are near that limit: the handles of the
/// halves of Manim's `Arc` are 0.0965 px from their chords. Points rounded to 0.01 px move them
/// past 0.1, and the player draws more chords than Cairo (#470).
pub(crate) fn r3(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0 + 0.0
}
pub(crate) fn r2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0 + 0.0
}
pub(crate) fn r4(x: f64) -> f64 {
    (x * 10000.0).round() / 10000.0 + 0.0
}

/// How a layer writes one look: the path keyframe that it draws (`base`, the place of the
/// look in the layer's paths) and whether the layer transform is the identity.
#[derive(Clone, Copy)]
pub(crate) struct Encoding {
    pub(crate) base: usize,
    pub(crate) identity: bool,
}

/// Whether two looks have the same number of vertices and the same closed flags, path by path.
pub(crate) fn same_structure(a: &Look, b: &Look) -> bool {
    a.paths.len() == b.paths.len()
        && a.paths.iter().zip(&b.paths).all(|(p, q)| p.v.len() == q.v.len() && p.closed == q.closed)
}

impl Encoding {
    /// Whether the frames from `self` to `next` may interpolate. A player interpolates each
    /// property alone, so this holds only when the picture in between is also an interpolation
    /// of the two pictures: the paths keep their structure, and only the transform (one base)
    /// or only the path (identity transforms) changes. Else, for example from a scaled small
    /// path to a full path at scale 1 (#338), the player draws a picture that neither frame
    /// has. Every animated property of a layer obeys this one rule: each one holds where it
    /// does not.
    /// `look(b)` is a look with the structure of base `b`.
    pub(crate) fn joins<'a>(&self, next: &Encoding, look: impl Fn(usize) -> &'a Look) -> bool {
        same_structure(look(self.base), look(next.base))
            && (self.base == next.base || (self.identity && next.identity))
    }
}

/// One change of the look of a layer, as the layer writes it.
pub(crate) struct Row {
    /// The recorded frame.
    pub(crate) frame: usize,
    /// The recorded frame before it where the leaf was seen (none for the first).
    pub(crate) before: Option<usize>,
    /// Whether it joins the change before it (`Encoding::joins`).
    pub(crate) joined: bool,
    /// Scale and offset of the base path.
    pub(crate) moved: [f64; 4],
    pub(crate) fill: [f64; 4],
    pub(crate) stroke: [f64; 5],
}

/// Where the samples of one layer are in time.
pub(crate) struct Timing<'a> {
    /// The output time of each recorded frame, in frames.
    pub(crate) times: &'a [f64],
    /// The changes of the layer, by recorded frame.
    pub(crate) rows: &'a [Row],
    /// Whether a hold keyframe keeps the time of its recorded frame. Else it rounds up to the next
    /// whole frame when no keyframe follows it before that frame. The recording that keeps every
    /// look keeps the time, so a test sees where a move is compressed.
    pub(crate) exact: bool,
}

impl Timing<'_> {
    pub(crate) fn row(&self, frame: usize) -> Option<&Row> {
        self.rows.binary_search_by_key(&frame, |r| r.frame).ok().map(|k| &self.rows[k])
    }

    /// The recorded frame before the change at `frame` where the leaf was seen.
    pub(crate) fn before(&self, frame: usize) -> Option<usize> {
        self.row(frame)?.before
    }

    pub(crate) fn joins(&self, frame: usize) -> bool {
        self.row(frame).is_some_and(|r| r.joined)
    }
}

/// The buffers of [`prune`], kept from one property to the next.
#[derive(Default)]
pub(crate) struct Pruning {
    /// The numbers of every keyframe, one after another.
    pub(crate) numbers: Vec<f64>,
    /// Where the numbers of each keyframe start, and the end of the last.
    pub(crate) starts: Vec<usize>,
    pub(crate) keep: Vec<bool>,
}

/// The keyframes of one property, and the buffers that place them, kept from one property to
/// the next.
#[derive(Default)]
pub(crate) struct Keying {
    /// The keyframes before the thinning: the recorded frame, whether it holds, and its sample.
    pub(crate) keys: Vec<(usize, bool, usize)>,
    /// The keyframes as written: the time, whether it holds, and its sample.
    pub(crate) written: Vec<(f64, bool, usize)>,
    pub(crate) pruning: Pruning,
}

impl Keying {
    /// Places the keyframes of an animated property from `count` samples, sample `k` at
    /// recorded frame `frame(k)`: equal neighbours are already merged, and a sample interpolates
    /// linearly to the next one when `joins(next frame)`, else it holds until the frame before
    /// the next sample where the leaf was seen. Each keyframe is at the output time of its
    /// frame. A hold rounds up to the next whole frame when the next keyframe comes after that
    /// frame. A linear keyframe between two linear segments of its neighbouring frames, when the
    /// keyframe after it is in the same output frame (the interval `(n - 1, n]`), is left out (a
    /// compressed part of a move has many samples in each output frame): its two segments are
    /// joined, so the one segment in their place still changes only the path or only the
    /// transform (#340). So a run of linear samples has one keyframe for each output frame, the
    /// last one in it. A keyframe on a whole frame stays (the last sample of each part). The
    /// keyframes are in [`Keying::written`].
    pub(crate) fn place(&mut self, frame: impl Fn(usize) -> usize, count: usize, timing: &Timing) {
        self.keys.clear();
        for k in 0..count {
            let t = frame(k);
            if k + 1 == count {
                self.keys.push((t, true, k));
                continue;
            }
            let next = frame(k + 1);
            let last = timing.before(next).unwrap_or(t);
            if last != t {
                self.keys.push((t, true, k));
                if timing.joins(next) {
                    self.keys.push((last, false, k));
                }
            } else {
                self.keys.push((t, !timing.joins(next), k));
            }
        }
        let time = |f: usize| timing.times[f];
        self.written.clear();
        for i in 0..self.keys.len() {
            let (f, hold, sample) = self.keys[i];
            let t = time(f);
            let thin = !hold
                && t.fract() != 0.0
                && i > 0
                && !self.keys[i - 1].1
                && timing.before(f) == Some(self.keys[i - 1].0)
                && self
                    .keys
                    .get(i + 1)
                    .is_some_and(|k| timing.before(k.0) == Some(f) && time(k.0).ceil() == t.ceil());
            if thin {
                continue;
            }
            let t = if hold && !timing.exact {
                let up = t.ceil();
                if self.keys.get(i + 1).is_none_or(|k| time(k.0) > up) { up } else { t }
            } else {
                t
            };
            self.written.push((if t.fract() == 0.0 { t } else { r4(t) }, hold, sample));
        }
    }

    /// Leaves out the linear keyframes that lie within `error` of the line between their
    /// neighbours ([`prune`]; `error` is in the unit of the property). `numbers(k, out)` appends
    /// the numbers of sample `k`.
    pub(crate) fn prune(&mut self, numbers: impl Fn(usize, &mut Vec<f64>), error: f64) {
        prune(&mut self.written, numbers, error, &mut self.pruning);
    }
}

/// The error that [`prune`] allows, in the unit of each property. A path point, a position and a
/// stroke width are in pixels. A key keeps a number in pixels to 0.001 px ([`r3`]), as the
/// outlines: the error of a pruned key is measured from the rounded numbers, so a coarser
/// rounding would add to it (#1148).
pub(crate) const POINT_ERROR: f64 = 0.01;
/// A scale is in percent: 0.001 % of a 1280 px frame is 0.013 px.
pub(crate) const SCALE_ERROR: f64 = 0.001;
/// A colour channel is 0 to 1: a quarter of one level of an 8-bit channel.
pub(crate) const COLOR_ERROR: f64 = 0.001;
/// An opacity is in percent: 0.1 % is a quarter of one level of an 8-bit channel.
pub(crate) const OPACITY_ERROR: f64 = 0.1;

/// Marks in `keep` the keyframes of `lo..=hi` that stay, with `lo` and `hi` kept: the one
/// that is farthest from the line between the two (more than `error`), then each side.
pub(crate) fn simplify(
    times: &[f64],
    numbers: &Pruning,
    lo: usize,
    hi: usize,
    error: f64,
    keep: &mut [bool],
) {
    let at = |k: usize| &numbers.numbers[numbers.starts[k]..numbers.starts[k + 1]];
    let mut worst = (error, None);
    let span = times[hi] - times[lo];
    for i in lo + 1..hi {
        let w = (times[i] - times[lo]) / span;
        let (a, b, v) = (at(lo), at(hi), at(i));
        let miss =
            (0..v.len()).map(|c| (v[c] - (a[c] + w * (b[c] - a[c]))).abs()).fold(0.0, f64::max);
        if miss > worst.0 {
            worst = (miss, Some(i));
        }
    }
    if let Some(i) = worst.1 {
        keep[i] = true;
        simplify(times, numbers, lo, i, error, keep);
        simplify(times, numbers, i, hi, error, keep);
    }
}

/// Leaves out the linear keyframes of one property that a player interpolates to within
/// `error` of the full file: a player draws the line between the two keyframes around them.
/// Every keyframe where a linear stretch starts or ends stays: the first and the last
/// keyframe, a hold keyframe, and the keyframe after it, where the encoding changes. Only the
/// keyframes inside a stretch of linear keyframes go. Their values are the numbers that they
/// write, so a path, a colour and a scale all follow one rule: no number is farther than
/// `error` from its place on the line between the kept keyframes. The error never builds up
/// from one drop to the next: each drop is measured against the keyframes that stay.
pub(crate) fn prune(
    written: &mut Vec<(f64, bool, usize)>,
    numbers: impl Fn(usize, &mut Vec<f64>),
    error: f64,
    buffers: &mut Pruning,
) {
    buffers.numbers.clear();
    buffers.starts.clear();
    for &(_, _, sample) in written.iter() {
        buffers.starts.push(buffers.numbers.len());
        numbers(sample, &mut buffers.numbers);
    }
    buffers.starts.push(buffers.numbers.len());
    let count = written.len();
    let width = |k: usize| buffers.starts[k + 1] - buffers.starts[k];
    let mut keep = std::mem::take(&mut buffers.keep);
    keep.clear();
    keep.resize(count, true);
    let times: Vec<f64> = written.iter().map(|w| w.0).collect();
    let mut start = 0;
    while start < count {
        let mut stop = start;
        while stop + 1 < count && !written[stop].1 {
            stop += 1;
        }
        let same = (start..=stop).all(|k| width(k) == width(start));
        if stop > start + 1 && same && times[stop] > times[start] {
            keep[start + 1..stop].fill(false);
            simplify(&times, buffers, start, stop, error, &mut keep);
        }
        start = stop + 1;
    }
    let mut k = 0;
    written.retain(|_| {
        k += 1;
        keep[k - 1]
    });
    buffers.keep = keep;
}

/// Per-axis scale and offset that map path `a` onto `b`, if `b` is `a` moved and
/// scaled (positive scales).
/// A base path narrower than this (pixels) on an axis is not scaled on that axis.
pub(crate) const MIN_BASE: f64 = 4.0;
/// The smallest scale of a base path a later look may be written as.
pub(crate) const MIN_SCALE: f64 = 0.05;
/// The largest scale of a base path a later look may be written as.
pub(crate) const MAX_SCALE: f64 = 20.0;

pub(crate) fn fit(a: &[Bez], b: &[Bez]) -> Option<[f64; 4]> {
    if a.len() != b.len()
        || a.iter().zip(b).any(|(p, q)| p.v.len() != q.v.len() || p.closed != q.closed)
    {
        return None;
    }
    let bounds = |paths: &[Bez], axis: usize| {
        let values = paths.iter().flat_map(|p| p.v.iter().map(move |v| v[axis]));
        values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| (lo.min(x), hi.max(x)))
    };
    let mut m = [1.0, 1.0, 0.0, 0.0];
    for axis in 0..2 {
        let (a0, a1) = bounds(a, axis);
        let (b0, b1) = bounds(b, axis);
        // A base only a few pixels across (a shape growing from a point) is rounded in
        // the file; scaling it up would scale the rounding too and misplace the shape.
        let scale = if a1 - a0 > MIN_BASE { (b1 - b0) / (a1 - a0) } else { 1.0 };
        if !(MIN_SCALE..=MAX_SCALE).contains(&scale) {
            return None;
        }
        m[axis] = scale;
        m[2 + axis] = b0 - scale * a0;
    }
    let close = |x: f64, y: f64| (x - y).abs() < 0.01;
    for (p, q) in a.iter().zip(b) {
        for k in 0..p.v.len() {
            for axis in 0..2 {
                let (s, t) = (m[axis], m[2 + axis]);
                if !close(s * p.v[k][axis] + t, q.v[k][axis])
                    || !close(s * p.i[k][axis], q.i[k][axis])
                    || !close(s * p.o[k][axis], q.o[k][axis])
                {
                    return None;
                }
            }
        }
    }
    Some(m)
}

/// The layer transform that places a picture of `size` pixels on the corners of `paths`:
/// position (its top left corner), rotation (degrees, continuing from `after`), scale
/// (percent, negative for a flip) and opacity (`opacity`, the fill opacity of the look). A shear
/// is not drawn. `None` when the paths have no corners.
pub(crate) fn picture_place(
    paths: &[Bez],
    opacity: f64,
    size: [f64; 2],
    after: f64,
) -> Option<([f64; 2], f64, [f64; 2], f64)> {
    let v = &paths.first()?.v;
    let (top_right, top_left, bottom_left) = (*v.first()?, *v.get(1)?, *v.get(2)?);
    let across = [(top_right[0] - top_left[0]) / size[0], (top_right[1] - top_left[1]) / size[0]];
    let down = [(bottom_left[0] - top_left[0]) / size[1], (bottom_left[1] - top_left[1]) / size[1]];
    let turn = across[1].atan2(across[0]);
    let mut degrees = turn.to_degrees();
    // The turn that is nearest to the one before it: a full turn is not a spin the other way.
    degrees += ((after - degrees) / 360.0).round() * 360.0;
    let scale = [across[0].hypot(across[1]), -down[0] * turn.sin() + down[1] * turn.cos()];
    Some((top_left, degrees, scale, opacity))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The keyframes `(time, value, hold)` of a property of numbers, after [`prune`].
    fn pruned(keys: &[(f64, f64, bool)], error: f64) -> Vec<(f64, f64, bool)> {
        let mut written: Vec<(f64, bool, usize)> =
            keys.iter().enumerate().map(|(k, key)| (key.0, key.2, k)).collect();
        prune(&mut written, |k, out| out.push(keys[k].1), error, &mut Pruning::default());
        written.iter().map(|&(t, hold, k)| (t, keys[k].1, hold)).collect()
    }

    fn times_of(keys: &[(f64, f64, bool)]) -> Vec<f64> {
        keys.iter().map(|k| k.0).collect()
    }

    #[test]
    fn prune_leaves_out_the_keyframes_on_the_line() {
        let keys: Vec<_> = (0..10).map(|k| (f64::from(k), f64::from(k) * 3.0, k == 9)).collect();
        let out = pruned(&keys, 0.01);
        assert_eq!(times_of(&out), [0.0, 9.0]);
        assert!(out[1].2);
    }

    #[test]
    fn prune_follows_the_time_of_the_keyframes_not_their_count() {
        // Even steps in value at uneven times are not a line.
        let times = [0.0, 1.0, 2.0, 6.0, 7.0];
        let keys: Vec<_> = times.iter().enumerate().map(|(k, &t)| (t, k as f64, k == 4)).collect();
        // The keyframe at 1 is on the line of its neighbours at 0 and 2, but not of the end.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 6.0, 7.0]);
    }

    #[test]
    fn prune_keeps_a_curve_and_its_corner() {
        let xs = [0.0, 1.0, 4.0, 9.0, 16.0, 17.0, 18.0, 19.0, 20.0];
        let keys: Vec<_> = xs.iter().enumerate().map(|(k, &x)| (k as f64, x, k == 8)).collect();
        // The squares are a curve (no keyframe is on the line of its neighbours) and the
        // corner at 16 stays. The straight stretch after it goes.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 1.0, 2.0, 3.0, 4.0, 8.0]);
    }

    #[test]
    fn prune_keeps_every_hold_and_the_keyframe_after_it() {
        let keys = [
            (0.0, 0.0, false),
            (1.0, 1.0, false),
            (2.0, 2.0, true),
            (3.0, 2.0, false),
            (4.0, 2.0, false),
            (5.0, 2.0, true),
            (6.0, 7.0, true),
        ];
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 3.0, 5.0, 6.0]);
    }

    #[test]
    fn prune_does_not_add_the_error_of_each_drop() {
        // A slow ramp: each keyframe is 0.004 from the line of its neighbours, but the
        // keyframes of a long stretch drift 0.04 from the line of the ends.
        let before: Vec<_> =
            (0..21).map(|k| (f64::from(k), f64::from(k * k) * 0.0002, k == 20)).collect();
        let out = pruned(&before, 0.01);
        assert!(out.len() > 2);
        let at = |keys: &[(f64, f64, bool)], t: f64| {
            let k = keys.iter().rposition(|k| k.0 <= t).unwrap();
            let next = (k + 1).min(keys.len() - 1);
            let ((t0, x0, _), (t1, x1, _)) = (keys[k], keys[next]);
            if t1 > t0 { x0 + (x1 - x0) * (t - t0) / (t1 - t0) } else { x0 }
        };
        for k in &before {
            assert!((at(&out, k.0) - at(&before, k.0)).abs() <= 0.01 + 1e-9, "t={}", k.0);
        }
    }
}
