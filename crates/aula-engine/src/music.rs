//! The music bed: a few looped stems under the narration, with levels that come from the
//! narration timeline, not from the audio.
//!
//! A bed is one take of each instrument of a stem library. All takes have the same key, tempo,
//! chords and loop length, so any choice of takes plays together. [`pick`] chooses the takes from
//! the project's seed, and [`Bed::chapter`] makes the music of one chapter.
//!
//! The music of a chapter is a pure function of the stems and of the chapter's timeline
//! ([`Chapter`]): where the narration speaks, where the cards speak, and the length. The loop
//! starts again at the start of each chapter, so a chapter that plays alone (a click on a chapter
//! in the web app) has the same music as in the whole video. Two chapters join with a crossfade:
//! the music of a chapter that is not the last is [`TAIL`] seconds longer than the chapter, and
//! fades out while the music of the next chapter fades in.
//!
//! The level of each stem is its gain from the library, plus [`LEVEL`], plus a duck that the
//! timeline gives:
//! - under the speech of a paragraph (and while a clip plays), [`SPEECH_DUCK`];
//! - a pause shorter than [`HOLD`] seconds between two speeches keeps the duck, so the music does
//!   not go up and down between sentences and between paragraphs;
//! - under the speech of the title or of a heading (the cards), [`CARD_DUCK`];
//! - the duck starts [`DUCK_LEAD`] seconds before the speech and ends [`DUCK_RELEASE`] seconds
//!   after it, on straight lines in decibels;
//! - in a long pause, no duck.
//!
//! With the library v0.1.0 of aula-ost and the narration of aula-voice, the bed is about 21 LU
//! under the narration with no duck, and about 31 LU under it while the narrator speaks (EBU
//! R128, `packages/dev-scripts/music-level.test.ts`).
//!
//! The first chapter fades in over [`FADE_IN`] seconds, and the last fades out over its last
//! [`FADE_OUT`] seconds.
//!
//! The code uses only additions, multiplications, divisions and square roots, which give the same
//! bits on every machine. It calls no `exp`, `sin` or `pow` of the platform: [`decibels`] has its
//! own polynomial.

/// The level of every stem, in decibels, added to the stem's gain.
pub const LEVEL: f64 = -13.0;
/// The duck of every stem under the speech of a paragraph and under a clip, in decibels.
pub const SPEECH_DUCK: f64 = -10.0;
/// Seconds of the shortest pause between two speeches in which the duck ends.
pub const HOLD: f64 = 3.0;
/// Seconds that the duck starts before the speech: it is full at the speech start.
pub const DUCK_LEAD: f64 = 1.0;
/// Seconds that the duck takes to end after the speech.
pub const DUCK_RELEASE: f64 = 2.5;
/// The duck of every stem under the speech of the title or of a heading, in decibels.
pub const CARD_DUCK: f64 = -6.0;
/// Seconds of the crossfade between the music of two chapters.
pub const TAIL: f64 = 1.0;
/// Seconds of the fade in at the start of the first chapter.
pub const FADE_IN: f64 = 4.0;
/// Seconds of the fade out at the end of the last chapter.
pub const FADE_OUT: f64 = 3.0;

/// One stem of a bed: one take of one instrument.
#[derive(Clone, Debug)]
pub struct Stem {
    /// The loop: mono 16-bit samples at the bed's rate. Sample `n` of a chapter is sample
    /// `n % len` of the loop.
    pub samples: Vec<i16>,
    /// The level of the stem in the library, in decibels.
    pub gain_db: f64,
}

/// What a span of the timeline is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SpanKind {
    /// The speech of the title or of a heading.
    Card,
    /// The speech of a paragraph, or a clip that plays.
    Speech,
}

/// One span of a chapter's timeline, in samples from the chapter start: `start..end`.
#[derive(Clone, Copy, Debug)]
pub struct Span {
    /// The first sample.
    pub start: u32,
    /// The sample after the last.
    pub end: u32,
    /// What it is.
    pub kind: SpanKind,
}

/// The timeline of one chapter, as the bed needs it.
#[derive(Clone, Debug)]
pub struct Chapter {
    /// Samples per second: the rate of the narration and of the stems.
    pub sample_rate: f64,
    /// The samples of the chapter, with its waits.
    pub length: u32,
    /// True for the first chapter of the video (the title card): it fades in.
    pub first: bool,
    /// True for the last chapter of the video: it fades out, and has no tail.
    pub last: bool,
    /// The spans of speech, of cards and of clips.
    pub spans: Vec<Span>,
}

/// The stems of one bed, checked: all have the same loop length.
#[derive(Clone, Debug)]
pub struct Bed {
    stems: Vec<Stem>,
    sample_rate: f64,
}

impl Bed {
    /// A bed of `stems` at `sample_rate`. An error when there is no stem, when a stem is empty,
    /// or when two stems have loops of different lengths.
    pub fn new(stems: Vec<Stem>, sample_rate: f64) -> Result<Bed, String> {
        let first = stems.first().ok_or("a music bed needs one stem or more")?;
        let len = first.samples.len();
        if len == 0 {
            return Err("a stem of the music bed has no samples".into());
        }
        if stems.iter().any(|s| s.samples.len() != len) {
            return Err("the stems of a music bed must have loops of the same length".into());
        }
        if sample_rate.is_nan() || sample_rate <= 0.0 {
            return Err("the music bed needs a sample rate".into());
        }
        Ok(Bed { stems, sample_rate })
    }

    /// The music of `chapter`: `chapter.length` samples, and [`TAIL`] seconds more when it is
    /// not the last chapter. An error when the chapter's rate is not the rate of the stems.
    pub fn chapter(&self, chapter: &Chapter) -> Result<Vec<f32>, String> {
        if chapter.sample_rate != self.sample_rate {
            return Err(format!(
                "the narration has {} samples a second, and the music bed {}",
                chapter.sample_rate, self.sample_rate
            ));
        }
        let rate = self.sample_rate;
        let length = chapter.length as usize;
        let tail = if chapter.last { 0 } else { samples(TAIL, rate) };
        let total = length + tail;
        let speech = fractions(&chapter.spans, SpanKind::Speech, total, rate);
        let card = fractions(&chapter.spans, SpanKind::Card, total, rate);
        let mut out = vec![0.0f32; total];
        for stem in &self.stems {
            let len = stem.samples.len();
            let mut last = (f64::NAN, f64::NAN);
            let mut gain = 0.0;
            for (n, value) in out.iter_mut().enumerate() {
                let key = (speech[n], card[n]);
                if key != last {
                    let duck = (key.0 * SPEECH_DUCK).min(key.1 * CARD_DUCK);
                    gain = decibels(stem.gain_db + LEVEL + duck);
                    last = key;
                }
                let sample = f64::from(stem.samples[n % len]) / 32768.0;
                *value += (sample * gain) as f32;
            }
        }
        let fade_in = samples(FADE_IN, rate);
        let fade_out = samples(FADE_OUT, rate).min(length);
        let cross = samples(TAIL, rate);
        for (n, value) in out.iter_mut().enumerate() {
            let mut g = 1.0f64;
            if chapter.first {
                if n < fade_in {
                    g *= n as f64 / fade_in as f64;
                }
            } else if n < cross {
                g *= (n as f64 / cross as f64).sqrt();
            }
            if chapter.last {
                if n + fade_out >= length {
                    g *= (length - n) as f64 / fade_out as f64;
                }
            } else if n >= length {
                g *= (1.0 - (n - length) as f64 / tail as f64).sqrt();
            }
            if g != 1.0 {
                *value = (f64::from(*value) * g) as f32;
            }
        }
        Ok(out)
    }
}

/// `seconds` at `rate`, rounded to a whole sample.
fn samples(seconds: f64, rate: f64) -> usize {
    (seconds * rate).round() as usize
}

/// The spans of kind `kind`, in order, with each pause shorter than [`HOLD`] seconds between two
/// speeches filled: one span from the start of the first to the end of the last. Cards are not
/// joined.
fn joined(spans: &[Span], kind: SpanKind, rate: f64) -> Vec<(usize, usize)> {
    let mut parts: Vec<(usize, usize)> = spans
        .iter()
        .filter(|s| s.kind == kind)
        .map(|s| (s.start as usize, (s.end as usize).max(s.start as usize)))
        .collect();
    parts.sort_unstable();
    if kind != SpanKind::Speech {
        return parts;
    }
    let hold = samples(HOLD, rate);
    let mut out: Vec<(usize, usize)> = Vec::with_capacity(parts.len());
    for (start, end) in parts {
        match out.last_mut() {
            Some(last) if start < last.1 + hold => last.1 = last.1.max(end),
            _ => out.push((start, end)),
        }
    }
    out
}

/// For each of `total` samples, how much of the duck of the spans of kind `kind` applies: 1 in a
/// span (and in a short pause between two speeches, [`joined`]), 0 far from every span, and
/// straight lines over [`DUCK_LEAD`] before a span and [`DUCK_RELEASE`] after it. Where spans
/// are near, the largest value.
fn fractions(spans: &[Span], kind: SpanKind, total: usize, rate: f64) -> Vec<f64> {
    let mut out = vec![0.0f64; total];
    let lead = samples(DUCK_LEAD, rate);
    let release = samples(DUCK_RELEASE, rate);
    for (start, end) in joined(spans, kind, rate) {
        let start = start.min(total);
        let end = end.clamp(start, total);
        for (n, value) in out.iter_mut().enumerate().take(start).skip(start.saturating_sub(lead)) {
            let f = 1.0 - (start - n) as f64 / lead as f64;
            *value = value.max(f);
        }
        for value in &mut out[start..end] {
            *value = 1.0;
        }
        for (n, value) in out.iter_mut().enumerate().take((end + release).min(total)).skip(end) {
            let f = 1.0 - (n - end + 1) as f64 / release as f64;
            *value = value.max(f);
        }
    }
    out
}

/// The amplitude of `db` decibels: 10^(db / 20), as 2^x with a polynomial for the fraction, so
/// every machine gives the same bits.
pub fn decibels(db: f64) -> f64 {
    // log2(10) / 20
    let x = db * 0.166_096_404_744_368_1;
    let whole = x.floor();
    let fraction = x - whole;
    // 2^f = e^(f ln 2), with the Taylor series to the 12th power: the error is below 1e-15 on
    // 0 <= f < 1.
    let t = fraction * std::f64::consts::LN_2;
    let mut term = 1.0;
    let mut sum = 1.0;
    for k in 1..=12 {
        term = term * t / f64::from(k);
        sum += term;
    }
    let mut scale = 1.0;
    let mut e = whole as i64;
    while e > 0 {
        scale *= 2.0;
        e -= 1;
    }
    while e < 0 {
        scale *= 0.5;
        e += 1;
    }
    sum * scale
}

/// lowbias32 (Chris Wellons' integer hash): a fixed 32-bit mix that is the same in every
/// language.
pub fn lowbias32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

/// The take of each instrument for `seed`: `takes[i]` is the number of takes of instrument `i`,
/// and the result has one index for each. The hash of the seed is `h = 0x811c9dc5`, then
/// `h = lowbias32(h ^ b)` for each byte `b` of its UTF-8. Instrument `i` gets
/// `lowbias32(h ^ lowbias32(i + 1)) % takes[i]`. An instrument with no take gets 0.
pub fn pick(seed: &str, takes: &[u32]) -> Vec<u32> {
    let mut h: u32 = 0x811c_9dc5;
    for b in seed.bytes() {
        h = lowbias32(h ^ u32::from(b));
    }
    takes
        .iter()
        .enumerate()
        .map(|(i, &n)| if n == 0 { 0 } else { lowbias32(h ^ lowbias32(i as u32 + 1)) % n })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 100.0;

    fn stem(values: &[i16], gain_db: f64) -> Stem {
        Stem { samples: values.to_vec(), gain_db }
    }

    /// The level of a constant stem of 0.5 at sample `n` of `out`, in decibels over its level in
    /// a long pause.
    fn duck_at(out: &[f32], n: usize) -> f64 {
        let x = f64::from(out[n]) / 0.5 / decibels(LEVEL);
        20.0 * x.log10()
    }

    fn chapter(length: u32, first: bool, last: bool, spans: Vec<Span>) -> Chapter {
        Chapter { sample_rate: RATE, length, first, last, spans }
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-6
    }

    #[test]
    fn decibels_match_powers_of_ten() {
        for db in [-60.0, -20.0, -15.0, -6.0, -0.5, 0.0, 3.0, 6.0, 20.0] {
            let want = 10f64.powf(db / 20.0);
            assert!((decibels(db) - want).abs() / want < 1e-12, "{db}");
        }
        assert_eq!(decibels(0.0), 1.0);
    }

    #[test]
    fn lowbias32_known_values() {
        assert_eq!(lowbias32(0), 0);
        assert_eq!(lowbias32(1), 0x6889_90c0);
    }

    #[test]
    fn pick_is_stable_and_in_range() {
        let a = pick("my-video", &[3, 3, 3, 3]);
        assert_eq!(a, pick("my-video", &[3, 3, 3, 3]));
        assert!(a.iter().all(|&i| i < 3));
        assert_eq!(pick("x", &[0, 1]), vec![0, 0]);
        // Different seeds reach every take of an instrument.
        let mut seen = [false; 4];
        for n in 0..64 {
            seen[pick(&format!("seed-{n}"), &[4])[0] as usize] = true;
        }
        assert!(seen.iter().all(|&s| s));
    }

    #[test]
    fn the_loop_repeats_with_no_seam() {
        let bed = Bed::new(vec![stem(&[1000, 2000, 3000, 4000], -LEVEL)], RATE).unwrap();
        let out = bed.chapter(&chapter(300, false, false, vec![])).unwrap();
        // After the crossfade in, sample n is loop sample n % 4.
        for n in 100..300 {
            let want = f64::from([1000, 2000, 3000, 4000][n % 4]) / 32768.0;
            assert!(close(f64::from(out[n]), want), "{n}");
        }
        assert_eq!(out.len(), 300 + 100);
    }

    #[test]
    fn speech_ducks_with_slow_ramps() {
        let bed = Bed::new(vec![stem(&[16384], 0.0)], RATE).unwrap();
        let span = Span { start: 300, end: 400, kind: SpanKind::Speech };
        let out = bed.chapter(&chapter(1000, false, false, vec![span])).unwrap();
        assert!(close(duck_at(&out, 199), 0.0), "before the lead");
        assert!(close(duck_at(&out, 300), SPEECH_DUCK), "full at the speech start");
        assert!(close(duck_at(&out, 399), SPEECH_DUCK), "in the speech");
        // The lead is 1.0 s = 100 samples, and ends at the speech start: half way, half the duck.
        assert!(close(duck_at(&out, 250), SPEECH_DUCK / 2.0));
        // The release is 2.5 s = 250 samples: half way, half the duck.
        assert!(close(duck_at(&out, 524), SPEECH_DUCK / 2.0));
        assert!(close(duck_at(&out, 650), 0.0), "after the release");
    }

    #[test]
    fn no_ramp_is_faster_than_its_length() {
        // Many speeches and pauses of all lengths: the level never changes by more than the full
        // duck over the lead (down) or over the release (up), in each sample.
        let mut spans = Vec::new();
        let mut at = 150u32;
        for (len, gap) in [(40, 10), (120, 290), (30, 310), (200, 600), (50, 120)] {
            spans.push(Span { start: at, end: at + len, kind: SpanKind::Speech });
            at += len + gap;
        }
        let bed = Bed::new(vec![stem(&[16384], 0.0)], RATE).unwrap();
        let out = bed.chapter(&chapter(at, false, false, spans)).unwrap();
        let down = -SPEECH_DUCK / (DUCK_LEAD * RATE) + 1e-6;
        let up = -SPEECH_DUCK / (DUCK_RELEASE * RATE) + 1e-6;
        for n in 101..at as usize {
            let step = duck_at(&out, n) - duck_at(&out, n - 1);
            assert!(step >= -down && step <= up, "{n}: {step}");
        }
    }

    #[test]
    fn a_short_pause_keeps_the_duck() {
        let bed = Bed::new(vec![stem(&[16384], 0.0)], RATE).unwrap();
        // A pause of 2.9 s between two speeches: the music stays down in all of it.
        let short = vec![
            Span { start: 200, end: 300, kind: SpanKind::Speech },
            Span { start: 590, end: 700, kind: SpanKind::Speech },
        ];
        let out = bed.chapter(&chapter(1200, false, false, short)).unwrap();
        for n in 200..700 {
            assert!(close(duck_at(&out, n), SPEECH_DUCK), "{n}");
        }
        // A pause of 6 s: the music goes up, and is down again at the next speech.
        let long = vec![
            Span { start: 200, end: 300, kind: SpanKind::Speech },
            Span { start: 900, end: 1000, kind: SpanKind::Speech },
        ];
        let out = bed.chapter(&chapter(1500, false, false, long)).unwrap();
        assert!(close(duck_at(&out, 650), 0.0), "up in the long pause");
        assert!(close(duck_at(&out, 900), SPEECH_DUCK), "down at the next speech");
    }

    #[test]
    fn cards_duck_less_than_speech() {
        let bed = Bed::new(vec![stem(&[16384], 0.0)], RATE).unwrap();
        let spans = vec![
            Span { start: 200, end: 300, kind: SpanKind::Card },
            Span { start: 700, end: 800, kind: SpanKind::Speech },
        ];
        let out = bed.chapter(&chapter(1200, false, false, spans)).unwrap();
        assert!(close(duck_at(&out, 250), CARD_DUCK));
        assert!(close(duck_at(&out, 750), SPEECH_DUCK));
    }

    #[test]
    fn chapters_crossfade_and_the_video_fades() {
        let bed = Bed::new(vec![stem(&[16384], -LEVEL)], RATE).unwrap();
        let first = bed.chapter(&chapter(500, true, false, vec![])).unwrap();
        assert_eq!(first[0], 0.0);
        assert!(close(f64::from(first[200]), 0.25), "half way up the fade in");
        // The tail fades out with sqrt(1 - t), the next chapter fades in with sqrt(t): equal power.
        let next = bed.chapter(&chapter(500, false, true, vec![])).unwrap();
        for k in 0..100 {
            let a = f64::from(first[500 + k]) / 0.5;
            let b = f64::from(next[k]) / 0.5;
            assert!(close(a * a + b * b, 1.0), "{k}");
        }
        assert_eq!(next.len(), 500, "the last chapter has no tail");
        assert!(close(f64::from(next[499]) / 0.5, 1.0 / 300.0), "the end fades to silence");
    }

    #[test]
    fn same_input_same_bits() {
        let values: Vec<i16> = (0..997).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        let bed = Bed::new(vec![stem(&values, -6.0), stem(&values, -9.0)], RATE).unwrap();
        let spans = vec![Span { start: 40, end: 400, kind: SpanKind::Speech }];
        let a = bed.chapter(&chapter(2000, true, false, spans.clone())).unwrap();
        let b = bed.chapter(&chapter(2000, true, false, spans)).unwrap();
        assert_eq!(
            a.iter().map(|x| x.to_bits()).collect::<Vec<_>>(),
            b.iter().map(|x| x.to_bits()).collect::<Vec<_>>()
        );
    }

    #[test]
    fn bad_beds_are_errors() {
        assert!(Bed::new(vec![], RATE).is_err());
        assert!(Bed::new(vec![stem(&[1, 2], 0.0), stem(&[1], 0.0)], RATE).is_err());
        let bed = Bed::new(vec![stem(&[1], 0.0)], RATE).unwrap();
        assert!(
            bed.chapter(&Chapter { sample_rate: 24_000.0, ..chapter(10, true, true, vec![]) })
                .is_err()
        );
    }
}
