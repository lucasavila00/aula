//! The time warp of two sounds of one text (#934): the word times of a voice with no durations.
//!
//! aula-voice speaks the text too, and its word starts are known. `warp` aligns the two sounds
//! with dynamic time warping (DTW) and gives, for each mark (a sample of the reference), its
//! sample in the target. Anchors are pairs of samples that are known to match (the starts of the
//! chunks of a cue): the path goes through each one, and each piece between two anchors is
//! aligned alone, so an error of the path cannot go past its piece.
//!
//! - Features: 40 log-mel bands from 80 Hz to 7,600 Hz, a Hann window of 600 samples, an FFT of
//!   1,024, a hop of 240 samples (10 ms), ln(power + 1e-10), and each band set to mean 0 and
//!   variance 1 over each piece (this removes most of the difference between two speakers, and a
//!   long silence in another piece does not move it).
//! - The cost of two frames is 1 minus their cosine.
//! - The path goes from the first frames to the last frames of each piece with the steps (1, 1),
//!   (1, 0) and (0, 1), in a band of 20% of the longer piece around its diagonal (wider only when
//!   a piece is so short that the band has no path).
//! - A mark at reference frame f gets the first target frame of the path at f.
//!
//! It is plain arithmetic in `f32` with musl's math (`libm`), so it gives the same result on each
//! target. It runs once for each cue: it allocates its buffers for each call (ADR 01, rule 5).

use crate::fft::Plan;

/// Samples a second of both sounds.
pub const WARP_RATE: u32 = 24_000;
/// The window, the FFT size and the hop of the features, in samples.
const WINDOW: usize = 600;
const FFT: usize = 1024;
/// The hop of the features, in samples (10 ms).
pub const WARP_HOP: usize = 240;
/// The mel bands and their edges, in Hz.
const BANDS: usize = 40;
const LOW: f32 = 80.0;
const HIGH: f32 = 7_600.0;

/// An error of the inputs of `warp`.
#[derive(Debug, PartialEq, Eq)]
pub struct WarpError(pub String);

/// The log-mel features of `sound`: one row of `BANDS` numbers for each frame, and the number of
/// frames. [`normalized`] makes them ready for the cost.
fn features(
    sound: &[f32],
    plan: &Plan,
    filters: &[[f32; FFT / 2 + 1]],
    hann: &[f32],
) -> (Vec<f32>, usize) {
    let frames = if sound.len() <= WINDOW { 1 } else { (sound.len() - WINDOW) / WARP_HOP + 1 };
    let mut out = vec![0.0f32; frames * BANDS];
    let mut frame = vec![0.0f32; FFT];
    let mut spectrum = vec![0.0f32; FFT + 2];
    let mut work = vec![0.0f32; plan.work_size()];
    let mut power = vec![0.0f32; FFT / 2 + 1];
    for f in 0..frames {
        frame.fill(0.0);
        let start = f * WARP_HOP;
        for (i, w) in hann.iter().enumerate() {
            frame[i] = sound.get(start + i).copied().unwrap_or(0.0) * w;
        }
        plan.rfft(&frame, &mut spectrum, &mut work);
        for (k, p) in power.iter_mut().enumerate() {
            let (re, im) = (spectrum[2 * k], spectrum[2 * k + 1]);
            *p = re * re + im * im;
        }
        for (b, filter) in filters.iter().enumerate() {
            let energy: f32 = filter.iter().zip(&power).map(|(a, p)| a * p).sum();
            out[f * BANDS + b] = libm::logf(energy + 1e-10);
        }
    }
    (out, frames)
}

/// The rows `range` of the log-mel `rows`, ready for the cost: each band set to mean 0 and
/// variance 1 over these rows (one piece: the level of a long silence elsewhere does not move
/// it), then each row to unit length, so a dot product is the cosine.
fn normalized(rows: &[f32], range: core::ops::Range<usize>) -> Vec<f32> {
    let mut out = rows[range.start * BANDS..range.end * BANDS].to_vec();
    let frames = range.len();
    for b in 0..BANDS {
        let mean = (0..frames).map(|f| out[f * BANDS + b]).sum::<f32>() / frames as f32;
        let variance =
            (0..frames).map(|f| (out[f * BANDS + b] - mean).powi(2)).sum::<f32>() / frames as f32;
        let scale = 1.0 / (libm::sqrtf(variance) + 1e-8);
        for f in 0..frames {
            out[f * BANDS + b] = (out[f * BANDS + b] - mean) * scale;
        }
    }
    for row in out.as_chunks_mut::<BANDS>().0 {
        let norm = libm::sqrtf(row.iter().map(|x| x * x).sum::<f32>()) + 1e-12;
        for x in row {
            *x /= norm;
        }
    }
    out
}

/// The triangular mel filters (HTK's mel scale) over the bins of the FFT.
fn mel_filters() -> Vec<[f32; FFT / 2 + 1]> {
    let to_mel = |hz: f64| 2595.0 * libm::log10(1.0 + hz / 700.0);
    let to_hz = |mel: f64| 700.0 * (libm::pow(10.0, mel / 2595.0) - 1.0);
    let (low, high) = (to_mel(f64::from(LOW)), to_mel(f64::from(HIGH)));
    let edges: Vec<f64> =
        (0..BANDS + 2).map(|i| to_hz(low + (high - low) * i as f64 / (BANDS + 1) as f64)).collect();
    (0..BANDS)
        .map(|b| {
            let (lo, mid, hi) = (edges[b], edges[b + 1], edges[b + 2]);
            let mut filter = [0.0f32; FFT / 2 + 1];
            for (k, value) in filter.iter_mut().enumerate() {
                let hz = k as f64 * f64::from(WARP_RATE) / FFT as f64;
                let rise = (hz - lo) / (mid - lo);
                let fall = (hi - hz) / (hi - mid);
                *value = rise.min(fall).max(0.0) as f32;
            }
            filter
        })
        .collect()
}

/// The Hann window of `WINDOW` samples (symmetric, as NumPy's `hanning`).
fn hann() -> Vec<f32> {
    (0..WINDOW)
        .map(|i| {
            let angle = 2.0 * core::f64::consts::PI * i as f64 / (WINDOW - 1) as f64;
            (0.5 - 0.5 * libm::cos(angle)) as f32
        })
        .collect()
}

/// The path of one piece: for each reference frame of `rows` (a range of the reference's
/// frames), the first frame of `cols` (a range of the target's frames) on the best path from the
/// first frames to the last frames. `a` and `b` are the normalized rows of the piece
/// ([`normalized`]): row 0 is the first frame of `rows` and of `cols`.
fn piece(
    a: &[f32],
    b: &[f32],
    rows: core::ops::Range<usize>,
    cols: core::ops::Range<usize>,
) -> Vec<usize> {
    let (r, t) = (rows.len(), cols.len());
    if t == 1 || r == 1 {
        // One frame on a side: each row goes to the first column (one row takes them all).
        return vec![0; r];
    }
    let slope = (t - 1) as f32 / (r - 1) as f32;
    // 20% of the longer piece, and never so narrow that two rows do not touch.
    let band = (0.2 * r.max(t) as f32).max(slope + 1.0);
    let window = |i: usize| -> (usize, usize) {
        let diagonal = i as f32 * slope;
        let lo = libm::ceilf(diagonal - band).max(0.0) as usize;
        let hi = (libm::floorf(diagonal + band) as usize).min(t - 1);
        (lo, hi)
    };
    let cost = |i: usize, j: usize| -> f32 {
        let x = &a[i * BANDS..][..BANDS];
        let y = &b[j * BANDS..][..BANDS];
        1.0 - x.iter().zip(y).map(|(p, q)| p * q).sum::<f32>()
    };
    // The moves of each row, from its window's low end: 0 diagonal, 1 from (i - 1, j), 2 from
    // (i, j - 1). Two rows of totals.
    let mut moves: Vec<(usize, Vec<u8>)> = Vec::with_capacity(r);
    let mut previous: (usize, Vec<f32>) = (0, Vec::new());
    for i in 0..r {
        let (lo, hi) = window(i);
        let mut totals = vec![f32::INFINITY; hi + 1 - lo];
        let mut row_moves = vec![0u8; hi + 1 - lo];
        let above = |j: usize| -> f32 {
            let (start, ref row) = previous;
            if i == 0 || j < start || j - start >= row.len() {
                f32::INFINITY
            } else {
                row[j - start]
            }
        };
        for j in lo..=hi {
            let c = cost(i, j);
            if i == 0 && j == 0 {
                totals[0] = c;
                continue;
            }
            let mut best = f32::INFINITY;
            let mut step = 0u8;
            if j > 0 && above(j - 1) < best {
                best = above(j - 1);
                step = 0;
            }
            if above(j) < best {
                best = above(j);
                step = 1;
            }
            if j > lo && totals[j - 1 - lo] < best {
                best = totals[j - 1 - lo];
                step = 2;
            }
            totals[j - lo] = best + c;
            row_moves[j - lo] = step;
        }
        moves.push((lo, row_moves));
        previous = (lo, totals);
    }
    // Back from the last frames: the last write of a row is its first target frame.
    let mut first = vec![0usize; r];
    let (mut i, mut j) = (r - 1, t - 1);
    loop {
        first[i] = j;
        if i == 0 && j == 0 {
            break;
        }
        let (lo, ref row_moves) = moves[i];
        match row_moves[j - lo] {
            0 => {
                i -= 1;
                j -= 1;
            }
            1 => i -= 1,
            _ => j -= 1,
        }
    }
    first
}

/// For each mark (a sample of `reference`), its sample in `target`, on the DTW path of the two
/// sounds. The path goes through each anchor (a reference sample and its target sample, in
/// order): a mark at an anchor gets its target sample. An error when a mark or an anchor is past
/// the end of its sound, or when the anchors are not in order.
pub fn warp(
    reference: &[f32],
    target: &[f32],
    marks: &[u32],
    anchors: &[(u32, u32)],
) -> Result<Vec<u32>, WarpError> {
    let (rlen, tlen) = (reference.len(), target.len());
    if rlen == 0 || tlen == 0 {
        return Err(WarpError("the warp needs two sounds that are not empty".into()));
    }
    if let Some(mark) = marks.iter().find(|&&m| m as usize > rlen) {
        return Err(WarpError(format!(
            "the mark {mark} is past the end of the reference ({rlen} samples)"
        )));
    }
    let mut last = (0u32, 0u32);
    for &(r, t) in anchors {
        if r as usize > rlen || t as usize > tlen {
            return Err(WarpError(format!(
                "the anchor ({r}, {t}) is past the end of a sound ({rlen} and {tlen} samples)"
            )));
        }
        if r < last.0 || t < last.1 {
            return Err(WarpError(format!(
                "the anchor ({r}, {t}) comes before the anchor ({}, {})",
                last.0, last.1
            )));
        }
        last = (r, t);
    }
    let plan = Plan::new(FFT);
    let (filters, window) = (mel_filters(), hann());
    let (a, rframes) = features(reference, &plan, &filters, &window);
    let (b, tframes) = features(target, &plan, &filters, &window);
    let frame = |sample: u32, frames: usize| (sample as usize / WARP_HOP).min(frames);
    // The pieces: from (0, 0), through each anchor, to the ends.
    let mut edges = vec![(0u32, 0u32)];
    edges.extend(anchors.iter().copied().filter(|&(r, t)| (r, t) != (0, 0)));
    let mut out = vec![0u32; marks.len()];
    for (k, &(r0, t0)) in edges.iter().enumerate() {
        let next = edges.get(k + 1).copied();
        let (r1, t1) = next.unwrap_or((rlen as u32, tlen as u32));
        let in_piece: Vec<usize> = (0..marks.len())
            .filter(|&m| marks[m] >= r0 && (marks[m] < r1 || (next.is_none() && marks[m] <= r1)))
            .collect();
        if in_piece.is_empty() {
            continue;
        }
        let rows = frame(r0, rframes)..frame(r1, rframes).max(frame(r0, rframes) + 1).min(rframes);
        let cols = frame(t0, tframes)..frame(t1, tframes).max(frame(t0, tframes) + 1).min(tframes);
        let path = if rows.is_empty() || cols.is_empty() {
            Vec::new()
        } else {
            piece(
                &normalized(&a, rows.clone()),
                &normalized(&b, cols.clone()),
                rows.clone(),
                cols.clone(),
            )
        };
        for m in in_piece {
            let mark = marks[m];
            out[m] = if mark == r0 {
                t0
            } else {
                let row = (frame(mark, rframes).max(rows.start) - rows.start)
                    .min(path.len().saturating_sub(1));
                let sample = (cols.start + path.get(row).copied().unwrap_or(0)) * WARP_HOP;
                (sample as u32).clamp(t0, t1)
            };
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::{WARP_HOP, warp};

    /// A sound whose pitch always moves (two slow sweeps), with a second tone and a little seeded
    /// noise: each frame has its own spectrum, and none is near silence.
    fn sound(seconds: f32, seed: u32) -> Vec<f32> {
        let n = (seconds * 24_000.0) as usize;
        let offset = seed as f32;
        let mut state = seed.wrapping_mul(2_654_435_761).wrapping_add(1);
        let (mut phase, mut second) = (0.0f32, 0.0f32);
        (0..n)
            .map(|i| {
                let t = i as f32 / 24_000.0;
                let pitch = 700.0
                    + 450.0 * libm::sinf(2.0 * core::f32::consts::PI * 0.7 * t + offset)
                    + 250.0 * libm::sinf(2.0 * core::f32::consts::PI * 2.3 * t + 2.0 * offset);
                phase += 2.0 * core::f32::consts::PI * pitch / 24_000.0;
                second += 2.0 * core::f32::consts::PI * (2.7 * pitch) / 24_000.0;
                state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = (state >> 8) as f32 / (1u32 << 24) as f32 - 0.5;
                0.4 * libm::sinf(phase) + 0.2 * libm::sinf(second) + 0.02 * noise
            })
            .collect()
    }

    const MS20: i64 = 480;

    #[test]
    fn a_sound_against_itself_gives_each_mark_back() {
        let a = sound(3.0, 1);
        let marks: Vec<u32> = (0..30).map(|k| (k * 10 * WARP_HOP) as u32).collect();
        assert_eq!(warp(&a, &a, &marks, &[]).unwrap(), marks);
    }

    #[test]
    fn silence_in_the_middle_moves_each_later_mark_by_its_length() {
        let a = sound(4.0, 2);
        let middle = 48_000;
        let mut b = a[..middle].to_vec();
        b.extend(core::iter::repeat_n(0.0, 12_000));
        b.extend_from_slice(&a[middle..]);
        // The mark at the place of the silence is on both sides of it: it is not in the list.
        let marks: Vec<u32> = (1..40).map(|k| k * 2_400 + 1_200).collect();
        let got = warp(&a, &b, &marks, &[]).unwrap();
        for (&mark, &at) in marks.iter().zip(&got) {
            let moved = i64::from(at) - i64::from(mark);
            let expected = if mark as usize >= middle { 12_000 } else { 0 };
            assert!(
                (moved - expected).abs() <= MS20,
                "mark {mark}: moved {moved}, expected {expected}"
            );
        }
    }

    #[test]
    fn an_anchor_keeps_a_change_of_the_second_piece_out_of_the_first() {
        let a = sound(4.0, 3);
        let mut b = sound(4.0, 3);
        let anchors = [(48_000u32, 48_000u32)];
        let marks: Vec<u32> = (1..20).map(|k| k * 2_400).collect();
        let before = warp(&a, &b, &marks, &anchors).unwrap();
        // Another second piece: other sounds after the anchor.
        let other = sound(2.0, 9);
        b[48_000..].copy_from_slice(&other);
        let after = warp(&a, &b, &marks, &anchors).unwrap();
        assert_eq!(before, after);
        // A mark at the anchor gets its target sample.
        assert_eq!(warp(&a, &b, &[48_000], &[(48_000, 50_000)]).unwrap(), vec![50_000]);
    }

    #[test]
    fn the_same_input_gives_the_same_output() {
        let (a, b) = (sound(3.0, 4), sound(3.5, 5));
        let marks: Vec<u32> = (0..20).map(|k| k * 3_000).collect();
        let anchors = [(30_000, 33_000)];
        assert_eq!(
            warp(&a, &b, &marks, &anchors).unwrap(),
            warp(&a, &b, &marks, &anchors).unwrap()
        );
    }

    #[test]
    fn a_mark_or_an_anchor_out_of_its_sound_is_an_error() {
        let a = sound(1.0, 6);
        assert!(warp(&a, &a, &[30_000], &[]).is_err());
        assert!(warp(&a, &a, &[0], &[(30_000, 0)]).is_err());
        assert!(warp(&a, &a, &[0], &[(10_000, 10_000), (5_000, 12_000)]).is_err());
        assert!(warp(&[], &a, &[], &[]).is_err());
    }
}
