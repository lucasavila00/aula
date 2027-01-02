//! The mix of a chapter ([`chapter_sound`]) and of a video ([`join`]), at the rate of the narration.
//!
//! The sound of a chapter is its music, or silence when the video has no music, with the speech of each cue added at its
//! place. The level of the music comes from the loudness of the speech of each cue.
//!
//! The music of a chapter that is not the last is 2 seconds longer than the chapter: it crossfades into the music of the next
//! chapter. [`join`] puts the chapters one after the other and adds each tail to the start of the next chapter.
//!
//! The mix is at [`gain`]: the music and the speech go down by the same amount, so the distance of the music under the
//! narration does not change.
//!
//! Each sample is a sum of `f32` values in a fixed order, times the gain, so every machine gives
//! the same bits.

use aula_diagnostic::count;
use aula_kernels::decibels;
use aula_timing::SAMPLE_RATE;
use aula_timing::timeline::{ChapterTimeline, CuePlace};

use crate::loudness::levels;
use crate::music::{Bed, BedChapter, ChapterPlace};

/// The gain of the mix, in decibels: the layer `Headroom`, on the sum of the two channels. The loud vowels of a voice of
/// aula, with the music under them, have a true peak over 0 dBTP. At this gain, the true peak of a video is -1 dBTP or
/// lower (ITU-R BS.1770, issue #824): `crates/aula-narration/src/tests/music.rs`.
const GAIN_DB: f64 = -2.0;

/// The gain of the mix, as a factor of each sample: -2 decibels.
pub fn gain() -> f32 {
    decibels(GAIN_DB) as f32
}

/// The sound of the chapter at `place` of a video: its music with its tail, and `speeches[i]` at the places of cue `i` of
/// `timeline`. With no `bed`, the video has no music and the chapter no tail. An error when there is not one speech for each cue,
/// when a speech does not have the samples of its places, or when the bed and the narration have different rates.
pub fn chapter_sound(
    bed: Option<&Bed>,
    timeline: &ChapterTimeline,
    speeches: &[Vec<f32>],
    place: ChapterPlace,
) -> Result<Vec<f32>, String> {
    if speeches.len() != timeline.cues.len() {
        return Err(format!(
            "the chapter has {} cues, and the speech of {}",
            timeline.cues.len(),
            speeches.len()
        ));
    }
    let length = timeline.samples as usize;
    let mut out = match bed {
        Some(_) if timeline.clock.rate != SAMPLE_RATE => {
            return Err(format!(
                "the narration has {} samples a second, and the music bed {}",
                count(timeline.clock.rate),
                count(SAMPLE_RATE)
            ));
        }
        Some(bed) => {
            let cues = timeline.cues.iter().zip(speeches);
            let clips = timeline.clips.iter();
            bed.chapter(&BedChapter::new(
                length as u32,
                place,
                cues.map(|(cue, speech)| (&*cue.pieces, levels(speech))),
                clips.map(|clip| (clip.at as u32, (clip.at + clip.samples) as u32)),
                timeline.lights.iter().map(|&(start, end)| (start as u32, end as u32)),
            ))
        }
        None => vec![0.0; length],
    };
    for (at, samples) in sounds(&timeline.cues, speeches)? {
        let end = at + samples.len();
        if end > length {
            return Err(format!(
                "a sound of samples {at} to {end} is not in the chapter of {} samples",
                count(length)
            ));
        }
        for (value, sample) in out[at..end].iter_mut().zip(samples) {
            *value += sample;
        }
    }
    let gain = gain();
    out.iter_mut().for_each(|value| *value *= gain);
    Ok(out)
}

/// The sound of each cue of a chapter with the places `places`: its sample in the chapter, and its speech (`speeches[i]` of cue
/// `i`) with silence for each wait inside it. An error when a speech does not have the samples of its place.
fn sounds(places: &[CuePlace], speeches: &[Vec<f32>]) -> Result<Vec<(usize, Vec<f32>)>, String> {
    let mut out = vec![];
    for (i, (place, speech)) in places.iter().zip(speeches).enumerate() {
        let length: i64 = place.pieces.iter().map(|p| p.samples).sum();
        if speech.len() as i64 != length {
            return Err(format!(
                "the speech of cue {i} has {} samples, and its place {}",
                count(speech.len()),
                count(length)
            ));
        }
        let mut samples = vec![0.0; place.samples as usize];
        for p in &place.pieces {
            let (from, to) = (p.from as usize, (p.at - place.at) as usize);
            samples[to..to + p.samples as usize]
                .copy_from_slice(&speech[from..from + p.samples as usize]);
        }
        out.push((place.at as usize, samples));
    }
    Ok(out)
}

/// One chapter of a video for [`join`]: its audio (from [`chapter_sound`]) and its length
/// without the tail.
#[derive(Clone, Copy, Debug)]
pub struct ChapterAudio<'a> {
    /// The audio of the chapter, with its tail.
    pub samples: &'a [f32],
    /// The samples of the chapter without the tail: the next chapter starts here.
    pub length: u32,
}

/// The audio of a video: each chapter after the one before it, at the sum of the lengths before
/// it. The tail of a chapter is added to the start of the chapters after it. The video has the
/// sum of the lengths: a tail after the end is cut.
pub fn join(parts: &[ChapterAudio]) -> Vec<f32> {
    let total: usize = parts.iter().map(|p| p.length as usize).sum();
    let mut out = vec![0.0f32; total];
    let mut start = 0usize;
    for part in parts {
        let end = (start + part.samples.len()).min(total);
        for (value, sample) in out[start..end].iter_mut().zip(part.samples) {
            *value += *sample;
        }
        start += part.length as usize;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::music::{Mix, Stem, Take};
    use aula_timing::narration::Narration;
    use aula_timing::timeline::Piece;
    use aula_timing::{Clock, FPS};

    /// A chapter of `samples` samples with no clip. Each cue is its pieces: the first sample in the speech, the sample in the
    /// chapter, and the length.
    fn timeline(samples: i64, cues: &[&[(i64, i64, i64)]]) -> ChapterTimeline {
        let place = |pieces: &&[(i64, i64, i64)]| {
            let pieces = pieces.iter().map(|&(from, at, samples)| Piece { from, at, samples });
            let pieces: Vec<_> = pieces.collect();
            let (at, last) = (pieces[0].at, &pieces[pieces.len() - 1]);
            CuePlace { at, samples: last.at + last.samples - at, pieces }
        };
        ChapterTimeline {
            clock: Clock { rate: SAMPLE_RATE, fps: FPS },
            samples,
            frames: 0,
            narration: Narration { sample_rate: SAMPLE_RATE, end: samples, cues: vec![] },
            cues: cues.iter().map(place).collect(),
            clips: vec![],
            moves: vec![],
            lights: vec![],
        }
    }

    fn bed() -> Bed {
        let values: Vec<i16> = (0..97).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        Bed::new(
            vec![Stem {
                take: Take::new(values),
                gain_db: 0.0,
                duck_db: -10.0,
                duck_reference_db: -10.0,
                enter: 0.0,
            }],
            Mix::DEFAULT,
        )
        .unwrap()
    }

    #[test]
    fn a_chapter_with_no_music_is_its_speech_at_the_gain() {
        // -2 dB is 0.794 of the amplitude.
        assert!((gain() - 10f32.powf(-0.1)).abs() < 1e-6);
        // The first cue has a wait of 2 samples inside it.
        let drawn = timeline(10, &[&[(0, 1, 2), (2, 5, 1)], &[(0, 7, 3)]]);
        let speeches = [vec![0.5, 0.25, -0.5], vec![1.0; 3]];
        let out = chapter_sound(
            None,
            &drawn,
            &speeches,
            ChapterPlace { index: 0, count: 1, paragraph_before: false, silent_next: None },
        )
        .unwrap();
        let want = [0.0, 0.5, 0.25, 0.0, 0.0, -0.5, 0.0, 1.0, 1.0, 1.0].map(|x: f32| x * gain());
        assert_eq!(out, want);
    }

    #[test]
    fn a_chapter_needs_the_speech_of_each_cue_with_the_samples_of_its_place() {
        let drawn = timeline(10, &[&[(0, 0, 3)], &[(0, 7, 3)]]);
        let sound = |drawn: &ChapterTimeline, speeches: &[usize]| {
            let speeches: Vec<_> = speeches.iter().map(|&samples| vec![0.5; samples]).collect();
            chapter_sound(
                Some(&bed()),
                drawn,
                &speeches,
                ChapterPlace { index: 0, count: 1, paragraph_before: false, silent_next: None },
            )
        };
        assert!(sound(&drawn, &[3, 3]).is_ok());
        for wrong in [&[3][..], &[3, 3, 3], &[3, 2]] {
            assert!(sound(&drawn, wrong).is_err(), "{wrong:?}");
        }
        assert!(sound(&timeline(9, &[&[(0, 0, 3)], &[(0, 7, 3)]]), &[3, 3]).is_err());
        let clock = Clock { rate: 24_000.0, fps: FPS };
        assert!(sound(&ChapterTimeline { clock, ..drawn }, &[3, 3]).is_err());
    }

    #[test]
    fn the_mix_is_the_music_and_the_speech_at_the_gain() {
        let bed = bed();
        let speech: Vec<f32> = (0..100).map(|i| i as f32 / 200.0).collect();
        let piece = Piece { from: 0, at: 50, samples: 100 };
        let chapter = BedChapter::new(
            300,
            ChapterPlace { index: 1, count: 3, paragraph_before: true, silent_next: None },
            [(&[piece][..], levels(&speech))],
            [],
            [],
        );
        let music = bed.chapter(&chapter);
        let drawn = timeline(300, &[&[(0, 50, 100)]]);
        let out = chapter_sound(
            Some(&bed),
            &drawn,
            std::slice::from_ref(&speech),
            ChapterPlace { index: 1, count: 3, paragraph_before: true, silent_next: None },
        )
        .unwrap();
        // The tail is 2 seconds.
        assert_eq!(out.len(), 300 + 2 * SAMPLE_RATE as usize);
        for (n, value) in out.iter().enumerate() {
            let sum = if (50..150).contains(&n) { music[n] + speech[n - 50] } else { music[n] };
            assert_eq!(value.to_bits(), (sum * gain()).to_bits(), "{n}");
        }
    }

    #[test]
    fn join_adds_each_tail_to_the_next_chapter() {
        let a = [1.0f32, 1.0, 1.0, 0.5, 0.25];
        let b = [2.0f32, 2.0, 2.0, 2.0];
        let c = [3.0f32, 3.0, 3.0];
        let out = join(&[
            ChapterAudio { samples: &a, length: 3 },
            ChapterAudio { samples: &b, length: 2 },
            ChapterAudio { samples: &c, length: 3 },
        ]);
        assert_eq!(out, vec![1.0, 1.0, 1.0, 2.5, 2.25, 5.0, 5.0, 3.0]);
    }
}
