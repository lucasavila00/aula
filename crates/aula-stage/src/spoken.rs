//! The sound of a video whose sentences the browser speaks while it plays. The scenes and the times of the video are
//! saved ([`crate::saved`]), so the place of each sentence is known before it is spoken. A [`Spoken`] keeps the speech
//! of each sentence, says which sentence to speak next, and gives the speech and the music of a part of the video. The
//! result is the mix of `aula export` ([`crate::mix`]).
//!
//! - With no music, a part is there when the sentences in it are spoken.
//! - With music, the level of the music under a cue comes from the loudness of the whole cue, and moves from the level
//!   under the cue before it. So a part is there when each cue from the start of its chapter to the end of the part is
//!   spoken, and after a seek the voice starts at the start of the chapter.
//! - The music of a chapter goes on for [`crate::music::TAIL`] seconds in the next one. After a seek the chapter before
//!   the position is not spoken: its music is not in the part.
//!
//! At another speed only the speech is faster. The music is that of the timeline at the speed
//! ([`crate::music::Chapter::at_speed`]).

use std::ops::Range;

use crate::loudness::loudness;
use crate::music::{Bed, Chapter, RATE, SpanKind, Voice, spans};
use crate::resample::Resampler;
use crate::timeline::{Piece, sound_start};

/// A cue: the title, a heading or a paragraph.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cue {
    /// The places of its speech in the chapter.
    pub pieces: Vec<Piece>,
    /// The samples of silence between two sentences.
    pub gap: usize,
    /// The samples of the speech of each sentence.
    pub sentences: Vec<usize>,
}

/// A chapter.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Script {
    /// Its samples.
    pub samples: usize,
    /// Its cues, in order.
    pub cues: Vec<Cue>,
    /// The first sample of each clip that plays in it, and the sample after its last one.
    pub clips: Vec<(u32, u32)>,
}

/// A sentence: the indexes of its chapter, of its cue and of itself in the cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Sentence {
    /// The chapter: 0 is the title card.
    pub chapter: usize,
    /// The cue of the chapter.
    pub cue: usize,
    /// The sentence of the cue.
    pub index: usize,
}

/// The speech of a cue.
#[derive(Clone, Debug)]
struct Speech {
    /// The samples of its sentences with the silence between them: 0 for a sentence that is not spoken.
    samples: Vec<f32>,
    /// Whether each sentence is spoken.
    spoken: Vec<bool>,
    /// Its loudness, when each sentence is spoken.
    loudness: Option<f64>,
}

/// The music of a video.
#[derive(Clone, Debug)]
enum Music {
    /// The video has no music.
    None,
    /// Its stems are not loaded.
    Loading,
    /// The stems.
    Bed(Bed),
}

/// The sound of a video whose sentences are spoken while it plays.
#[derive(Clone, Debug)]
pub struct Spoken {
    chapters: Vec<Script>,
    /// The sample of the video where each chapter starts.
    starts: Vec<usize>,
    /// The speech of each cue of each chapter.
    speeches: Vec<Vec<Speech>>,
    music: Music,
}

impl Cue {
    /// The samples of the speech of the cue where each sentence is.
    fn places(&self) -> impl Iterator<Item = Range<usize>> {
        self.sentences.iter().scan(0, |at, &samples| {
            let own = *at..*at + samples;
            *at = own.end + self.gap;
            Some(own)
        })
    }

    /// The sample of the chapter after the sample `sample` of the speech.
    fn after(&self, sample: usize) -> usize {
        let has = |one: &&Piece| sample < (one.from + one.samples) as usize;
        let piece = self.pieces.iter().find(has).or(self.pieces.last());
        piece.map_or(0, |one| (one.at + sample as i64 - one.from) as usize + 1)
    }
}

impl Spoken {
    /// The sound of the video with the chapters `chapters`. With `music`, it waits for the stems ([`Spoken::bed`]). An
    /// error when the places of a cue are not those of its sentences.
    pub fn new(chapters: Vec<Script>, music: bool) -> Result<Spoken, String> {
        let mut at = 0;
        let mut starts = Vec::new();
        let mut speeches = Vec::new();
        for (index, chapter) in chapters.iter().enumerate() {
            starts.push(at);
            at += chapter.samples;
            let speech = |cue: &Cue| {
                let samples = cue.places().last().map_or(0, |place| place.end);
                let placed: i64 = cue.pieces.iter().map(|piece| piece.samples).sum();
                (placed == samples as i64).then(|| Speech {
                    samples: vec![0.0; samples],
                    spoken: vec![false; cue.sentences.len()],
                    loudness: None,
                })
            };
            let own = chapter.cues.iter().map(speech).collect::<Option<Vec<_>>>();
            speeches.push(own.ok_or_else(|| {
                format!("the sentences of chapter {index} do not have the samples of their places")
            })?);
        }
        let music = if music { Music::Loading } else { Music::None };
        Ok(Spoken { chapters, starts, speeches, music })
    }

    /// Takes the stems of the music.
    pub fn bed(&mut self, bed: Bed) {
        self.music = Music::Bed(bed);
    }

    /// The first sentence to speak for a player at sample `at` of the video: the first one that is not spoken from the
    /// position to the end of the video, then from its start.
    pub fn next(&self, at: usize) -> Option<Sentence> {
        let chapter = self.starts.partition_point(|&start| start <= at).max(1) - 1;
        let start = at - self.starts.get(chapter)?;
        let from = match self.music {
            Music::None => self.sentences(chapter).find(|&(_, end)| end > start),
            _ => self.sentences(chapter).next(),
        };
        // After the last sentence of the chapter, the next chapter is first.
        let from = from.map_or((chapter + 1, 0, 0), |(one, _)| (one.chapter, one.cue, one.index));
        let missing = |one: &Sentence| !self.speeches[one.chapter][one.cue].spoken[one.index];
        let all = (0..self.chapters.len()).flat_map(|chapter| self.sentences(chapter));
        let mut all = all.map(|(one, _)| one).filter(missing);
        let first = all.next();
        let after = |one: &Sentence| (one.chapter, one.cue, one.index) >= from;
        first.filter(after).or_else(|| all.find(after)).or(first)
    }

    /// The sentences of the chapter `chapter`, each with the sample of the chapter after its last one.
    fn sentences(&self, chapter: usize) -> impl Iterator<Item = (Sentence, usize)> {
        self.chapters[chapter].cues.iter().enumerate().flat_map(move |(cue, own)| {
            let one = move |(index, place): (usize, Range<usize>)| {
                (Sentence { chapter, cue, index }, own.after(place.end.max(1) - 1))
            };
            own.places().enumerate().map(one)
        })
    }

    /// Takes the speech `samples` of the sentence `one`. An error when it does not have the samples of its place.
    pub fn put(&mut self, one: Sentence, samples: &[f32]) -> Result<(), String> {
        let place = self.chapters.get(one.chapter).and_then(|own| own.cues.get(one.cue));
        let place = place.and_then(|cue| cue.places().nth(one.index));
        let place = place.ok_or("the video has no such sentence")?;
        if place.len() != samples.len() {
            return Err(format!(
                "the speech of a sentence has {} samples, and its place {}",
                samples.len(),
                place.len()
            ));
        }
        let speech = &mut self.speeches[one.chapter][one.cue];
        speech.samples[place].copy_from_slice(samples);
        speech.spoken[one.index] = true;
        if speech.spoken.iter().all(|&spoken| spoken) {
            speech.loudness = Some(loudness(&speech.samples));
        }
        Ok(())
    }

    /// True when each sentence of the chapter `chapter` is spoken.
    pub fn complete(&self, chapter: usize) -> bool {
        self.speeches[chapter].iter().all(|cue| cue.loudness.is_some())
    }

    /// The pieces of the speech in the samples `from` to `to` of the video: each cue, the samples of its speech, and
    /// the sample of the video where they go.
    fn pieces(
        &self,
        from: isize,
        to: isize,
    ) -> impl Iterator<Item = (&Cue, &Speech, Range<usize>, isize)> {
        let chapters = self.starts.iter().zip(&self.chapters).zip(&self.speeches);
        let near = move |&((&start, chapter), _): &((&usize, &Script), _)| {
            (start as isize) < to && (start + chapter.samples) as isize > from
        };
        chapters.filter(near).flat_map(move |((&start, chapter), speeches)| {
            chapter.cues.iter().zip(speeches).flat_map(move |(cue, speech)| {
                cue.pieces.iter().filter_map(move |piece| {
                    let at = start as isize + piece.at as isize;
                    let first = from.max(at);
                    let end = to.min(at + piece.samples as isize);
                    let own = |sample: isize| (sample - at) as usize + piece.from as usize;
                    (first < end).then(|| (cue, speech, own(first)..own(end), first))
                })
            })
        })
    }

    /// True when each sentence in the samples `from` to `to` of the video is spoken.
    pub fn has(&self, from: isize, to: isize) -> bool {
        self.pieces(from, to).all(|(cue, speech, own, _)| {
            let mut places = cue.places().zip(&speech.spoken);
            places
                .all(|(place, &spoken)| spoken || place.end <= own.start || place.start >= own.end)
        })
    }

    /// The speech in the samples `from` to `to` of the video.
    pub fn speech(&self, from: isize, to: isize) -> Vec<f32> {
        let mut out = vec![0.0; (to - from) as usize];
        for (_, speech, own, at) in self.pieces(from, to) {
            let at = (at - from) as usize;
            out[at..at + own.len()].copy_from_slice(&speech.samples[own]);
        }
        out
    }

    /// Adds the music to `out`, the samples from `start` of the sound of a player at `rate` samples a second and at
    /// `speed`. `resampler` is that of the player. None when the stems or a cue that the music needs is not there: then
    /// `out` does not change. Else true when the music of the chapter before is in it, or not in this part.
    pub fn music(
        &self,
        out: &mut [f32],
        start: usize,
        (rate, speed): (u32, f64),
        resampler: Option<&Resampler>,
    ) -> Option<bool> {
        let bed = match &self.music {
            Music::None => return Some(true),
            Music::Loading => return None,
            Music::Bed(bed) => bed,
        };
        let end = start + out.len();
        let begin = |chapter: usize| match self.starts.get(chapter) {
            Some(&start) => sound_start(start as i64, RATE, rate.into(), speed) as usize,
            None => usize::MAX,
        };
        let mut parts = Vec::new();
        let mut whole = true;
        for index in 0..self.chapters.len() {
            let first = begin(index);
            if first >= end {
                break;
            }
            let chapter = self.chapter(index).at_speed(speed);
            let samples = Bed::samples(&chapter);
            let length = resampler.map_or(samples, |one| one.length(samples));
            let (from, to) = (start.max(first), end.min(first + length));
            if from >= to {
                continue;
            }
            let (from, count) = (from - first, to - from);
            let reads = match resampler {
                Some(one) => one.reads(from, count),
                None => (from as isize, (from + count) as isize),
            };
            let reads = reads.0.max(0) as usize..(reads.1 as usize).min(samples);
            if reads.end > self.known(index, speed) {
                if first + from < begin(index + 1) {
                    return None;
                }
                whole = false;
                continue;
            }
            let at = reads.start as isize;
            let music = bed.part(&chapter, reads);
            let music = match resampler {
                Some(one) => one.resample(&music, at, from, count),
                None => music,
            };
            parts.push((first + from - start, music));
        }
        for (at, music) in parts {
            for (sum, sample) in out[at..].iter_mut().zip(music) {
                *sum += sample;
            }
        }
        Some(whole)
    }

    /// The chapter `index` for the music, with the cues that are spoken.
    fn chapter(&self, index: usize) -> Chapter {
        let chapter = &self.chapters[index];
        let voices = chapter.cues.iter().zip(&self.speeches[index]).map_while(|(cue, speech)| {
            let at = cue.pieces.first().map_or(0, |piece| piece.at) as u32;
            speech.loudness.map(|loudness| Voice { at, loudness })
        });
        Chapter {
            sample_rate: RATE,
            length: chapter.samples as u32,
            index: index as u32,
            count: self.chapters.len() as u32,
            spans: spans(
                chapter.cues.iter().map(|cue| cue.pieces.as_slice()),
                chapter.clips.iter().map(|&(start, end)| (start, end, SpanKind::Speech)),
            ),
            voices: voices.collect(),
        }
    }

    /// The samples of the music of the chapter `index` at `speed` whose level is known: to the start of the first cue that
    /// is not spoken.
    fn known(&self, index: usize, speed: f64) -> usize {
        let mut cues = self.chapters[index].cues.iter().zip(&self.speeches[index]).enumerate();
        match cues.find(|(_, (_, speech))| speech.loudness.is_none()) {
            // The level at the start of a chapter is that of its first cue.
            Some((0, _)) => 0,
            Some((_, (cue, _))) => {
                let at = cue.pieces.first().map_or(0, |piece| piece.at);
                (at as f64 / speed).round() as usize
            }
            None => usize::MAX,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::mix::{ChapterMix, Part, Sound, join};
    use crate::music::{Ducks, Mix, TRACKS};
    use crate::saved::SavedVideo;
    use crate::stretch::stretch;

    /// Noise from -0.5 to 0.5.
    fn noise(seed: u32, samples: usize) -> Vec<f32> {
        let mut seed = seed;
        let next = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) as f32 / 65_536.0 - 0.5
        };
        std::iter::repeat_with(next).take(samples).collect()
    }

    /// The speech of a sentence: it starts and ends in silence.
    fn speech(one: Sentence, samples: usize) -> Vec<f32> {
        let level = 0.1 + 0.2 * (one.cue + one.index) as f32;
        let place = (one.chapter * 100 + one.cue * 10 + one.index) as u32;
        let mut out: Vec<f32> = noise(place, samples).iter().map(|own| own * level).collect();
        out[..600].fill(0.0);
        out[samples - 600..].fill(0.0);
        out
    }

    /// Three chapters with a heading, a paragraph of three sentences with a wait in the second one, a clip, and a
    /// paragraph of one sentence.
    fn script() -> Vec<Script> {
        let cue = |pieces: &[(i64, i64, i64)], sentences: &[usize]| Cue {
            pieces: pieces.iter().map(|&(from, at, samples)| Piece { from, at, samples }).collect(),
            gap: 2_400,
            sentences: sentences.to_vec(),
        };
        let chapter = |samples: usize| Script {
            samples,
            cues: vec![
                cue(&[(0, 4_800, 24_000)], &[24_000]),
                cue(&[(0, 40_000, 60_000), (60_000, 130_000, 44_800)], &[30_000, 40_000, 30_000]),
                cue(&[(0, 420_000, 50_000)], &[50_000]),
            ],
            clips: vec![(200_000, 230_000)],
        };
        vec![chapter(480_000), chapter(500_800), chapter(700_000)]
    }

    fn bed(mix: Mix) -> Bed {
        let stem = |index| noise(index, 90_001).iter().map(|own| (own * 9_000.0) as i16).collect();
        Bed::of(TRACKS[0].id, (0..4).map(stem).collect(), mix, &Ducks::DEFAULT).unwrap()
    }

    /// Speaks each sentence that `video` asks for, and makes the pieces after each one: the sentences.
    fn play(video: &mut SavedVideo, out: &mut BTreeMap<u32, Vec<f32>>) -> Vec<Sentence> {
        let script = script();
        let mut asked = Vec::new();
        loop {
            while let Some(piece) = video.make().unwrap() {
                out.insert(piece.index, piece.samples);
            }
            let Some(one) = video.next() else { break };
            let samples = script[one.chapter].cues[one.cue].sentences[one.index];
            video.speech(one, &speech(one, samples)).unwrap();
            asked.push(one);
        }
        out.retain(|index, _| video.pieces().contains(index));
        asked
    }

    /// The mix of `aula export` of the video.
    fn exported(bed: Option<&Bed>, rate: u32) -> Vec<f32> {
        let mut spoken = Spoken::new(script(), false).unwrap();
        while let Some(one) = spoken.next(0) {
            let samples = script()[one.chapter].cues[one.cue].sentences[one.index];
            spoken.put(one, &speech(one, samples)).unwrap();
        }
        let mixes = (0..3).map(|index| {
            let (chapter, length) = (spoken.chapter(index), spoken.chapters[index].samples);
            let start = spoken.starts[index] as isize;
            let samples = spoken.speech(start, start + length as isize);
            let sounds = [Sound { at: 0, samples: &samples }];
            let mix = match bed {
                Some(bed) => ChapterMix::new(bed, &chapter).unwrap(),
                None => ChapterMix::silent(length as u32),
            };
            (mix.mix(&sounds).unwrap(), length as u32)
        });
        let mixes: Vec<_> = mixes.collect();
        let parts = mixes.iter().map(|(samples, length)| Part { samples, length: *length });
        let sound = join(&parts.collect::<Vec<_>>());
        if f64::from(rate) == RATE {
            return sound;
        }
        let resampler = Resampler::new(RATE as u32, rate).unwrap();
        resampler.resample(&sound, 0, 0, resampler.length(sound.len()))
    }

    fn near(made: &[f32], want: &[f32]) {
        let worst = made.iter().zip(want).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(made.len() == want.len() && worst < 5e-5, "{} {} {worst}", made.len(), want.len());
    }

    #[test]
    fn the_sound_is_the_mix_of_the_export() {
        for (music, rate) in [(true, 24_000), (true, 48_000), (false, 48_000)] {
            let bed = music.then(|| bed(Mix::DEFAULT));
            let mut video = SavedVideo::spoken(script(), music, &[]).unwrap();
            video.rate(rate).unwrap();
            let mut out = BTreeMap::new();
            if let Some(bed) = &bed {
                video.bed(bed.clone());
            }
            let asked = play(&mut video, &mut out);
            assert!(asked.is_sorted() && asked.len() == 15);
            // The player keeps 60 seconds after its position.
            video.place(30.0);
            play(&mut video, &mut out);
            near(&out.into_values().flatten().collect::<Vec<_>>(), &exported(bed.as_ref(), rate));
        }
    }

    #[test]
    fn at_another_speed_the_music_keeps_its_tempo() {
        let made = |bed: Option<&Bed>| {
            let mut video = SavedVideo::spoken(script(), bed.is_some(), &[]).unwrap();
            video.speed(2.0).unwrap();
            video.rate(24_000).unwrap();
            if let Some(bed) = bed {
                video.bed(bed.clone());
            }
            let mut out = BTreeMap::new();
            play(&mut video, &mut out);
            video.place(30.0);
            play(&mut video, &mut out);
            out.into_values().flatten().collect::<Vec<f32>>()
        };
        let voice = made(None);
        near(&voice, &stretch(&exported(None, 24_000), 24_000, 2.0).unwrap());
        // The rest is the music of each chapter at the speed, with the crossfades.
        let bed = bed(Mix::DEFAULT);
        let mut want = voice.clone();
        let mut spoken = Spoken::new(script(), false).unwrap();
        while let Some(one) = spoken.next(0) {
            let samples = script()[one.chapter].cues[one.cue].sentences[one.index];
            spoken.put(one, &speech(one, samples)).unwrap();
        }
        let gain = aula_kernels::decibels(crate::mix::GAIN_DB) as f32;
        for index in 0..3 {
            let music = bed.chapter(&spoken.chapter(index).at_speed(2.0)).unwrap();
            for (sum, sample) in want[spoken.starts[index] / 2..].iter_mut().zip(music) {
                *sum += sample * gain;
            }
        }
        near(&made(Some(&bed)), &want);
    }

    #[test]
    fn a_seek_asks_for_the_speech_there_first() {
        let one = |chapter, cue, index| Some(Sentence { chapter, cue, index });
        let mut video = SavedVideo::spoken(script(), false, &[]).unwrap();
        video.rate(24_000).unwrap();
        assert_eq!(video.next(), one(0, 0, 0));
        // 6 seconds: in the second piece of the paragraph of three sentences.
        video.place(6.0);
        assert_eq!(video.next(), one(0, 1, 2));
        // After the last sentence of a chapter, the next chapter is first. After the video, its start.
        video.place(19.9);
        assert_eq!(video.next(), one(1, 0, 0));
        video.place(1e9);
        assert_eq!(video.next(), one(0, 0, 0));
        // With music, the level under a cue comes from the cues before it.
        let mut video = SavedVideo::spoken(script(), true, &[]).unwrap();
        video.rate(24_000).unwrap();
        video.place(26.0);
        assert_eq!(video.next(), one(1, 0, 0));
        video.speech(one(1, 0, 0).unwrap(), &speech(one(1, 0, 0).unwrap(), 24_000)).unwrap();
        // No sound before the stems.
        assert_eq!(video.make().unwrap(), None);
        assert!(video.speech(one(1, 0, 0).unwrap(), &[0.0; 9]).is_err());
        assert!(video.speech(one(3, 0, 0).unwrap(), &[0.0; 9]).is_err());
    }

    #[test]
    fn a_seek_back_gives_the_next_chapter_the_music_of_the_chapter_before_it() {
        let bed = bed(Mix::DEFAULT);
        let mut video = SavedVideo::spoken(script(), true, &[]).unwrap();
        video.rate(24_000).unwrap();
        video.bed(bed.clone());
        video.place(20.0);
        let mut out = BTreeMap::new();
        let asked = play(&mut video, &mut out);
        assert_eq!(asked[0], Sentence { chapter: 1, cue: 0, index: 0 });
        for at in [0.0, 30.0] {
            video.place(at);
            play(&mut video, &mut out);
        }
        near(&out.into_values().flatten().collect::<Vec<_>>(), &exported(Some(&bed), 24_000));
    }

    #[test]
    fn the_places_of_a_cue_are_those_of_its_sentences() {
        let mut wrong = script();
        wrong[1].cues[0].sentences = vec![23_000];
        assert!(Spoken::new(wrong, false).is_err());
    }
}
