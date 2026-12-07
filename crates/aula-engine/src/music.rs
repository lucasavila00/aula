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
//! The level of each stem is its gain, plus a duck that the timeline gives:
//! - under the speech of a paragraph (and while a clip plays), the stem's own duck (about −15 dB);
//! - under the speech of the title or of a heading (the cards), [`CARD_DUCK`];
//! - the duck starts [`DUCK_LEAD`] seconds before the speech and ends [`DUCK_RELEASE`] seconds
//!   after it, on straight lines in decibels;
//! - in the pauses, no duck.
//!
//! The first chapter fades in over [`FADE_IN`] seconds, and the last fades out over its last
//! [`FADE_OUT`] seconds.
//!
//! The code uses only additions, multiplications, divisions and square roots, which give the same
//! bits on every machine. It calls no `exp`, `sin` or `pow` of the platform: [`decibels`] has its
//! own polynomial.

/// Seconds that the duck starts before the speech.
pub const DUCK_LEAD: f64 = 0.3;
/// Seconds that the duck takes to end after the speech.
pub const DUCK_RELEASE: f64 = 0.8;
/// The duck of every stem under the speech of the title or of a heading, in decibels.
pub const CARD_DUCK: f64 = -6.0;
/// Seconds of the crossfade between the music of two chapters.
pub const TAIL: f64 = 1.0;
/// Seconds of the fade in at the start of the first chapter.
pub const FADE_IN: f64 = 1.0;
/// Seconds of the fade out at the end of the last chapter.
pub const FADE_OUT: f64 = 3.0;

/// One stem of a bed: one take of one instrument.
#[derive(Clone, Debug)]
pub struct Stem {
    /// The loop: mono 16-bit samples at the bed's rate. Sample `n` of a chapter is sample
    /// `n % len` of the loop.
    pub samples: Vec<i16>,
    /// The level of the stem, in decibels.
    pub gain_db: f64,
    /// The level change under the speech of a paragraph, in decibels (zero or less).
    pub duck_db: f64,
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
                    let duck = (key.0 * stem.duck_db).min(key.1 * CARD_DUCK);
                    gain = decibels(stem.gain_db + duck);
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

/// For each of `total` samples, how much of the duck of the spans of kind `kind` applies: 1 in a
/// span, 0 far from every span, and straight lines over [`DUCK_LEAD`] before a span and
/// [`DUCK_RELEASE`] after it. Where spans are near, the largest value.
fn fractions(spans: &[Span], kind: SpanKind, total: usize, rate: f64) -> Vec<f64> {
    let mut out = vec![0.0f64; total];
    let lead = samples(DUCK_LEAD, rate);
    let release = samples(DUCK_RELEASE, rate);
    for span in spans.iter().filter(|s| s.kind == kind) {
        let start = (span.start as usize).min(total);
        let end = (span.end as usize).clamp(start, total);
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

    fn stem(values: &[i16], gain_db: f64, duck_db: f64) -> Stem {
        Stem { samples: values.to_vec(), gain_db, duck_db }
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
        let bed = Bed::new(vec![stem(&[1000, 2000, 3000, 4000], 0.0, 0.0)], RATE).unwrap();
        let out = bed.chapter(&chapter(300, false, false, vec![])).unwrap();
        // After the crossfade in, sample n is loop sample n % 4.
        for n in 100..300 {
            let want = f64::from([1000, 2000, 3000, 4000][n % 4]) / 32768.0;
            assert!(close(f64::from(out[n]), want), "{n}");
        }
        assert_eq!(out.len(), 300 + 100);
    }

    #[test]
    fn speech_ducks_with_ramps() {
        let bed = Bed::new(vec![stem(&[16384], 0.0, -15.0)], RATE).unwrap();
        let span = Span { start: 200, end: 300, kind: SpanKind::Speech };
        let out = bed.chapter(&chapter(1000, false, false, vec![span])).unwrap();
        let level = |n: usize| f64::from(out[n]) / 0.5;
        let low = decibels(-15.0);
        assert!(close(level(150), 1.0), "before the lead");
        assert!(close(level(200), low) && close(level(299), low), "in the speech");
        // Half way down the lead (0.3 s = 30 samples): -7.5 dB.
        assert!(close(level(185), decibels(-7.5)));
        // The release is 0.8 s = 80 samples: half way, -7.5 dB.
        assert!(close(level(339), decibels(-7.5)));
        assert!(close(level(380), 1.0), "after the release");
    }

    #[test]
    fn cards_duck_less_than_speech() {
        let bed = Bed::new(vec![stem(&[16384], 0.0, -15.0)], RATE).unwrap();
        let spans = vec![
            Span { start: 200, end: 300, kind: SpanKind::Card },
            Span { start: 500, end: 600, kind: SpanKind::Speech },
        ];
        let out = bed.chapter(&chapter(1000, false, false, spans)).unwrap();
        assert!(close(f64::from(out[250]) / 0.5, decibels(CARD_DUCK)));
        assert!(close(f64::from(out[550]) / 0.5, decibels(-15.0)));
    }

    #[test]
    fn chapters_crossfade_and_the_video_fades() {
        let bed = Bed::new(vec![stem(&[16384], 0.0, 0.0)], RATE).unwrap();
        let first = bed.chapter(&chapter(500, true, false, vec![])).unwrap();
        assert_eq!(first[0], 0.0);
        assert!(close(f64::from(first[50]), 0.25), "half way up the fade in");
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
        let bed =
            Bed::new(vec![stem(&values, -6.0, -15.0), stem(&values, -9.0, -18.0)], RATE).unwrap();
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
        assert!(Bed::new(vec![stem(&[1, 2], 0.0, 0.0), stem(&[1], 0.0, 0.0)], RATE).is_err());
        let bed = Bed::new(vec![stem(&[1], 0.0, 0.0)], RATE).unwrap();
        assert!(
            bed.chapter(&Chapter { sample_rate: 24_000.0, ..chapter(10, true, true, vec![]) })
                .is_err()
        );
    }
}
