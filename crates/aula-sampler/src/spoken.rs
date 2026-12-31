//! The sound of a video whose sentences the browser speaks while it plays. The scenes and the times of the video are
//! saved ([`crate::saved`]), so the place of each sentence is known before it is spoken. A [`Spoken`] keeps the speech
//! of each sentence, says which sentence to speak next, and gives the speech and the music of a part of the video. For
//! the same speech, the result is the mix of `aula export` ([`aula_sound::mix`]).
//!
//! A part is there when the sentences in it are spoken: also after a seek, and also with music. The music under
//! a voice comes from the levels of each cue of the chapter, and the build measured them. So the player needs no sentence
//! for the music, and the music of a chapter is known when the chapter starts.
//!
//! At another speed only the speech is faster. The music is that of the timeline at the speed
//! ([`aula_sound::music::Chapter::at_speed`]).

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use aula_sound::loudness::Levels;
use aula_sound::music::{Bed, Channel, Chapter, SpanKind, Voice, lights, spans};
use aula_sound::resample::Resampler;
use aula_timing::timeline::Piece;
use aula_timing::{Clock, FPS, SAMPLE_RATE};

/// A cue: the title, a heading or a paragraph.
#[derive(Clone, Debug, PartialEq)]
pub struct Cue {
    /// The places of its speech in the chapter.
    pub pieces: Vec<Piece>,
    /// The samples of silence between two sentences.
    pub gap: usize,
    /// The levels of its speech ([`aula_sound::loudness`]).
    pub levels: Levels,
    /// The samples of the speech of each sentence.
    pub sentences: Vec<usize>,
}

/// A chapter.
#[derive(Clone, Debug, PartialEq)]
pub struct Script {
    /// Its samples.
    pub samples: usize,
    /// Its cues, in order.
    pub cues: Vec<Cue>,
    /// The first sample of each clip that plays in it, and the sample after its last one.
    pub clips: Vec<(u32, u32)>,
    /// The first sample of each span in which the light or the focus of the camera is on, and the sample after its last one.
    pub lights: Vec<(u32, u32)>,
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
    /// The speech of each sentence that is spoken and near the player.
    speeches: BTreeMap<Sentence, Vec<f32>>,
    music: Music,
}

/// The sample of the sound of a player at `rate` samples a second and at `speed` where a chapter starts that starts at the
/// sample `start` of the video.
fn sound_start(start: usize, rate: u32, speed: f64) -> usize {
    let seconds = Clock { rate: SAMPLE_RATE, fps: FPS }.seconds(start as i64) / speed;
    Clock { rate: rate.into(), fps: FPS }.samples(seconds) as usize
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
}

impl Spoken {
    /// The sound of the video with the chapters `chapters`. With `music`, it waits for the stems ([`Spoken::bed`]). An
    /// error when the places of a cue are not those of its sentences.
    pub fn new(chapters: Vec<Script>, music: bool) -> Result<Spoken, String> {
        let mut at = 0;
        let mut starts = Vec::new();
        for (index, chapter) in chapters.iter().enumerate() {
            starts.push(at);
            at += chapter.samples;
            for cue in &chapter.cues {
                let samples = cue.places().last().map_or(0, |place| place.end);
                let placed: i64 = cue.pieces.iter().map(|piece| piece.samples).sum();
                if placed != samples as i64 {
                    return Err(format!(
                        "the sentences of chapter {index} do not have the samples of their places"
                    ));
                }
            }
        }
        let music = if music { Music::Loading } else { Music::None };
        Ok(Spoken { chapters, starts, speeches: BTreeMap::new(), music })
    }

    /// Takes the stems of the music.
    pub fn bed(&mut self, bed: Bed) {
        self.music = Music::Bed(bed);
    }

    /// The parts of the sentences in the samples `from` to `to` of the video, in order: the sentence, the samples of its
    /// speech, and the sample of the video where they go.
    fn sentences(
        &self,
        from: isize,
        to: isize,
    ) -> impl Iterator<Item = (Sentence, Range<usize>, isize)> {
        let chapters = self.starts.iter().zip(&self.chapters).enumerate();
        let near = move |&(_, (&start, chapter)): &(usize, (&usize, &Script))| {
            (start as isize) < to && (start + chapter.samples) as isize > from
        };
        chapters.filter(near).flat_map(move |(chapter, (&start, own))| {
            own.cues.iter().enumerate().flat_map(move |(cue, own)| {
                own.pieces.iter().flat_map(move |piece| {
                    // The sample of the video of sample 0 of the speech of the cue, as this piece places it.
                    let zero = start as isize + (piece.at - piece.from) as isize;
                    let first = from.max(zero + piece.from as isize) - zero;
                    let end = to.min(zero + (piece.from + piece.samples) as isize) - zero;
                    own.places().enumerate().filter_map(move |(index, place)| {
                        let (begin, after) = (place.start as isize, place.end as isize);
                        let (first, end) = (first.max(begin), end.min(after));
                        let samples = || (first - begin) as usize..(end - begin) as usize;
                        (first < end)
                            .then(|| (Sentence { chapter, cue, index }, samples(), zero + first))
                    })
                })
            })
        })
    }

    /// The first sentence in the samples `from` to `to` of the video that is not spoken.
    pub fn next(&self, from: isize, to: isize) -> Option<Sentence> {
        self.sentences(from, to).map(|(one, ..)| one).find(|one| !self.speeches.contains_key(one))
    }

    /// Drops the speech of each sentence with no sample from `from` to `to` of the video.
    pub fn keep(&mut self, from: isize, to: isize) {
        let near: BTreeSet<Sentence> = self.sentences(from, to).map(|(one, ..)| one).collect();
        self.speeches.retain(|one, _| near.contains(one));
    }

    /// Takes the speech `samples` of the sentence `one`. An error when it does not have the samples of its place.
    pub fn put(&mut self, one: Sentence, samples: Vec<f32>) -> Result<(), String> {
        let cue = self.chapters.get(one.chapter).and_then(|own| own.cues.get(one.cue));
        let place = *cue
            .and_then(|cue| cue.sentences.get(one.index))
            .ok_or("the video has no such sentence")?;
        if place != samples.len() {
            return Err(format!(
                "the speech of a sentence has {} samples, and its place {place}",
                samples.len(),
            ));
        }
        self.speeches.insert(one, samples);
        Ok(())
    }

    /// The speech in the samples `from` to `to` of the video: silence for a sentence that is not spoken.
    pub fn speech(&self, from: isize, to: isize) -> Vec<f32> {
        let gain = Channel::Narration.gain() as f32;
        let mut out = vec![0.0; (to - from) as usize];
        for (one, own, at) in self.sentences(from, to) {
            let at = (at - from) as usize;
            if let Some(speech) = self.speeches.get(&one) {
                for (value, sample) in out[at..].iter_mut().zip(&speech[own]) {
                    *value = sample * gain;
                }
            }
        }
        out
    }

    /// Adds the music to `out`, the samples from `start` of the sound of a player at `rate` samples a second and at
    /// `speed`. `resampler` is that of the player. False when the stems are not there: then `out` does not change.
    pub fn music(
        &self,
        out: &mut [f32],
        start: usize,
        (rate, speed): (u32, f64),
        resampler: Option<&Resampler>,
    ) -> bool {
        let bed = match &self.music {
            Music::None => return true,
            Music::Loading => return false,
            Music::Bed(bed) => bed,
        };
        let end = start + out.len();
        let begin = |chapter: usize| match self.starts.get(chapter) {
            Some(&start) => sound_start(start, rate, speed),
            None => usize::MAX,
        };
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
            let at = reads.start as isize;
            let music = bed.part(&chapter, reads);
            let music = match resampler {
                Some(one) => one.resample(&music, at, from, count),
                None => music,
            };
            for (sum, sample) in out[first + from - start..].iter_mut().zip(music) {
                *sum += sample;
            }
        }
        true
    }

    /// The chapter `index` for the music.
    fn chapter(&self, index: usize) -> Chapter {
        let chapter = &self.chapters[index];
        let voices = chapter.cues.iter().map(|cue| Voice {
            at: cue.pieces.first().map_or(0, |piece| piece.at) as u32,
            samples: cue.pieces.iter().map(|piece| piece.samples).sum::<i64>() as u32,
            levels: cue.levels,
        });
        Chapter {
            sample_rate: SAMPLE_RATE,
            length: chapter.samples as u32,
            index: index as u32,
            count: self.chapters.len() as u32,
            spans: spans(
                chapter.cues.iter().map(|cue| cue.pieces.as_slice()),
                chapter.clips.iter().map(|&(start, end)| (start, end, SpanKind::Speech)),
            ),
            lights: lights(chapter.lights.iter().copied()),
            voices: voices.collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::saved::SavedVideo;
    use aula_sound::loudness::levels;
    use aula_sound::mix::{ChapterMix, Part, Sound, join};
    use aula_sound::music::{Ducks, Mix, TRACKS, Take};
    use aula_sound::stretch::stretch;
    use aula_timing::narration::Narration;
    use aula_timing::timeline::{ChapterTimeline, Clip, CuePlace};
    use aula_timing::{Clock, FPS, text::EmbedKind};

    /// Noise from -0.5 to 0.5.
    fn noise(seed: u32, samples: usize) -> Vec<f32> {
        let mut seed = seed;
        let next = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) as f32 / 65_536.0 - 0.5
        };
        std::iter::repeat_with(next).take(samples).collect()
    }

    /// The speech of a sentence: it starts and ends in silence. In the second chapter, some
    /// cues are darker than others: the gains of the music there depend on the length of each cue.
    fn speech(one: Sentence, samples: usize) -> Vec<f32> {
        let level = 0.1 + 0.2 * (one.cue + one.index) as f32;
        let place = (one.chapter * 100 + one.cue * 10 + one.index) as u32;
        let width = if one.chapter == 1 { [60, 600, 200][one.cue] } else { 1 };
        let noise = noise(place, samples + width - 1);
        let mut out: Vec<f32> = noise
            .windows(width)
            .map(|own| own.iter().sum::<f32>() / width as f32 * level)
            .collect();
        out[..1_200].fill(0.0);
        out[samples - 1_200..].fill(0.0);
        out
    }

    /// Three chapters with a heading, a paragraph of three sentences with a wait in the second one, a clip, and a
    /// paragraph of one sentence.
    fn script() -> Vec<Script> {
        let cue = |pieces: &[(i64, i64, i64)], sentences: &[usize]| Cue {
            pieces: pieces.iter().map(|&(from, at, samples)| Piece { from, at, samples }).collect(),
            gap: 4_800,
            levels: Levels { loudness: 0.0, mids: 0.0, highs: 0.0 },
            sentences: sentences.to_vec(),
        };
        let chapter = |(index, samples): (usize, usize)| {
            let mut own = Script {
                samples,
                cues: vec![
                    cue(&[(0, 9_600, 48_000)], &[48_000]),
                    cue(
                        &[(0, 80_000, 120_000), (120_000, 260_000, 89_600)],
                        &[60_000, 80_000, 60_000],
                    ),
                    cue(&[(0, samples as i64 - 120_000, 100_000)], &[100_000]),
                ],
                clips: vec![(400_000, 460_000)],
                lights: vec![(300_000, 660_000)],
            };
            for (number, cue) in own.cues.iter_mut().enumerate() {
                let speeches = cue.sentences.iter().enumerate().map(|(place, &samples)| {
                    speech(Sentence { chapter: index, cue: number, index: place }, samples)
                });
                cue.levels = levels(&speeches.collect::<Vec<_>>().join(&*vec![0.0; cue.gap]));
            }
            own
        };
        [960_000, 1_001_600, 1_400_000].into_iter().enumerate().map(chapter).collect()
    }

    fn bed(mix: Mix) -> Bed {
        let stem = |index| {
            Take::new(noise(index, 180_001).iter().map(|own| (own * 9_000.0) as i16).collect())
        };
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
            video.speech(one, speech(one, samples)).unwrap();
            asked.push(one);
        }
        out.retain(|index, _| video.pieces().contains(index));
        asked
    }

    /// The chapter `index` for the music of `aula export`: its levels come from the samples of its speech.
    fn measured(index: usize) -> Chapter {
        let Script { samples, cues, clips, lights } = script().swap_remove(index);
        let speech = |(cue, own): (usize, &Cue)| {
            let sentences = own.sentences.iter().enumerate().map(|(place, &samples)| {
                speech(Sentence { chapter: index, cue, index: place }, samples)
            });
            sentences.collect::<Vec<_>>().join(&*vec![0.0; own.gap])
        };
        let speeches: Vec<Vec<f32>> = cues.iter().enumerate().map(speech).collect();
        let speeches: Vec<_> = speeches.iter().map(|one| Some(&**one)).collect();
        let place = |cue: Cue| {
            let (at, last) = (cue.pieces[0].at, cue.pieces[cue.pieces.len() - 1]);
            CuePlace { at, samples: last.at + last.samples - at, pieces: cue.pieces }
        };
        let clip = |(start, end): (u32, u32)| Clip {
            path: String::new(),
            image: None,
            kind: EmbedKind::Video,
            at: start.into(),
            samples: (end - start).into(),
            frame: 0,
            frames: 0,
            seconds: 0.0,
        };
        let samples = samples as i64;
        let timeline = ChapterTimeline {
            clock: Clock { rate: SAMPLE_RATE, fps: FPS },
            samples,
            frames: 0,
            narration: Narration { sample_rate: SAMPLE_RATE, end_frame: samples, cues: vec![] },
            cues: cues.into_iter().map(place).collect(),
            clips: clips.into_iter().map(clip).collect(),
            moves: vec![],
            lights: lights.into_iter().map(|(start, end)| (start.into(), end.into())).collect(),
        };
        Chapter::of(&timeline, &speeches, index as u32, 3)
    }

    /// The mix of `aula export` of the video.
    fn exported(bed: Option<&Bed>, rate: u32) -> Vec<f32> {
        let mut spoken = Spoken::new(script(), false).unwrap();
        while let Some(one) = spoken.next(0, isize::MAX) {
            let samples = script()[one.chapter].cues[one.cue].sentences[one.index];
            spoken.put(one, speech(one, samples)).unwrap();
        }
        let mixes = (0..3).map(|index| {
            let (chapter, length) = (measured(index), spoken.chapters[index].samples);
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
        if f64::from(rate) == SAMPLE_RATE {
            return sound;
        }
        let resampler = Resampler::new(SAMPLE_RATE as u32, rate).unwrap();
        resampler.resample(&sound, 0, 0, resampler.length(sound.len()))
    }

    fn near(made: &[f32], want: &[f32]) {
        let worst = made.iter().zip(want).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(made.len() == want.len() && worst < 5e-5, "{} {} {worst}", made.len(), want.len());
    }

    #[test]
    fn the_sound_is_the_mix_of_the_export() {
        for (music, rate) in [(true, 48_000), (true, 44_100), (false, 44_100)] {
            let bed = music.then(|| bed(Mix::DEFAULT));
            let mut video = SavedVideo::spoken(script(), music, &[]).unwrap();
            video.rate(rate).unwrap();
            let mut out = BTreeMap::new();
            if let Some(bed) = &bed {
                video.bed(bed.clone());
            }
            let asked = play(&mut video, &mut out);
            // The voice speaks 60 seconds from the position. The video is 70 seconds.
            assert!(asked.is_sorted() && asked.len() == 14);
            video.place(30.0);
            assert_eq!(play(&mut video, &mut out).len(), 1);
            near(&out.into_values().flatten().collect::<Vec<_>>(), &exported(bed.as_ref(), rate));
        }
        // The highs of the second chapter are between the two limits: another weight of a cue gives another sound.
        let [_, highs] = bed(Mix::DEFAULT).equalizer(&measured(1));
        assert!((-8.0..-2.0).contains(&highs), "{highs}");
    }

    #[test]
    fn at_another_speed_the_music_keeps_its_tempo() {
        let made = |bed: Option<&Bed>| {
            let mut video = SavedVideo::spoken(script(), bed.is_some(), &[]).unwrap();
            video.speed(2.0).unwrap();
            video.rate(48_000).unwrap();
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
        near(&voice, &stretch(&exported(None, 48_000), 48_000, 2.0).unwrap());
        // The rest is the music of each chapter at the speed, with the crossfades.
        let bed = bed(Mix::DEFAULT);
        let mut want = voice.clone();
        let mut spoken = Spoken::new(script(), false).unwrap();
        while let Some(one) = spoken.next(0, isize::MAX) {
            let samples = script()[one.chapter].cues[one.cue].sentences[one.index];
            spoken.put(one, speech(one, samples)).unwrap();
        }
        let gain = aula_kernels::decibels(aula_sound::mix::GAIN_DB) as f32;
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
        video.rate(48_000).unwrap();
        assert_eq!(video.next(), one(0, 0, 0));
        // 6 seconds: in the second piece of the paragraph of three sentences.
        video.place(6.0);
        assert_eq!(video.next(), one(0, 1, 2));
        // After the last sentence of a chapter, the next chapter is first.
        video.place(19.9);
        assert_eq!(video.next(), one(1, 0, 0));
        // With music too. The voice speaks nothing after the last sentence of the video.
        let mut video = SavedVideo::spoken(script(), true, &[]).unwrap();
        video.rate(48_000).unwrap();
        video.place(1e9);
        assert_eq!(video.next(), None);
        video.place(27.0);
        assert_eq!(video.next(), one(1, 1, 2));
        let samples = speech(one(1, 1, 2).unwrap(), 60_000);
        video.speech(one(1, 1, 2).unwrap(), samples).unwrap();
        // No sound before the stems.
        assert_eq!(video.make().unwrap(), None);
        video.bed(bed(Mix::DEFAULT));
        assert!(video.make().unwrap().is_some());
        assert!(video.speech(one(1, 0, 0).unwrap(), vec![0.0; 9]).is_err());
        assert!(video.speech(one(3, 0, 0).unwrap(), vec![0.0; 9]).is_err());
    }

    #[test]
    fn the_speech_far_from_the_position_goes_away() {
        let one = |chapter| Sentence { chapter, cue: 0, index: 0 };
        let mut spoken = Spoken::new(script(), false).unwrap();
        for chapter in 0..2 {
            spoken.put(one(chapter), speech(one(chapter), 48_000)).unwrap();
        }
        spoken.keep(960_000, 2_000_000);
        assert_eq!(spoken.next(960_000, 1_040_000), None);
        assert_eq!(spoken.next(0, 1_040_000), Some(one(0)));
    }

    #[test]
    fn after_a_seek_the_sound_is_that_of_the_export() {
        let bed = bed(Mix::DEFAULT);
        let mut video = SavedVideo::spoken(script(), true, &[]).unwrap();
        video.rate(48_000).unwrap();
        video.bed(bed.clone());
        video.place(20.0);
        let mut out = BTreeMap::new();
        let asked = play(&mut video, &mut out);
        assert_eq!(asked[0], Sentence { chapter: 1, cue: 0, index: 0 });
        for at in [0.0, 30.0] {
            video.place(at);
            play(&mut video, &mut out);
        }
        near(&out.into_values().flatten().collect::<Vec<_>>(), &exported(Some(&bed), 48_000));
    }

    #[test]
    fn the_places_of_a_cue_are_those_of_its_sentences() {
        let mut wrong = script();
        wrong[1].cues[0].sentences = vec![46_000];
        assert!(Spoken::new(wrong, false).is_err());
    }
}
