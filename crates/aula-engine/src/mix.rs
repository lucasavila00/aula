//! The mixer: the final audio of a chapter and of a video. It is the only mixer of aula: the
//! export (the CLI) and the web app call it, so both give the same samples.
//!
//! The audio of a chapter is its music ([`crate::music::Bed::chapter`]), or silence when the
//! project has no music, with the sound of each cue added at its place. A [`ChapterMix`] makes the
//! music of a chapter one time, and [`ChapterMix::mix`] adds the sounds: the web app gets the
//! sounds one at a time (the narrator speaks one cue after the other), and mixes the chapter again
//! when a sound comes. The samples before the first new sound do not change.
//!
//! The mixer gives the audio at the rate that its caller asks for (issue #1110). The export asks
//! for the rate of the narration (24 kHz), and resamples the video's audio once. The web app asks
//! for the rate of its audio context, the rate of the device: then neither the browser nor the
//! system resamples the sound. Each output sample is the resample ([`crate::resample`], the
//! export's filter) of the music and of the sound of its cue, so a new sound changes only the
//! samples of its cue, and the mixer resamples only those samples again. The speech is silent at
//! both ends of a cue, so this is the resample of the whole mix, as the export makes it.
//!
//! A mix at another rate resamples the whole chapter the first time (about 2 ms a second of
//! audio in the browser). The web app mixes in steps ([`ChapterMix::start`], [`ChapterMix::step`],
//! [`ChapterMix::finish`]): between two steps its worker takes the messages of the page. The steps
//! give the same samples as [`ChapterMix::mix`].
//!
//! The music of a chapter that is not the last is [`crate::music::TAIL`] seconds longer than the
//! chapter: it crossfades into the music of the next chapter. [`join`] puts the chapters one after
//! the other and adds each tail to the start of the next chapter.
//!
//! The web app plays a chapter faster (issue #1151). At speed `k` only the speech goes faster: the
//! mixer stretches the sounds alone to `1 / k` of their length with the same pitch
//! ([`crate::stretch`]), then adds the music of the chapter's timeline at speed `k`
//! ([`crate::music::Chapter::at_speed`], issue #1247). The music plays at 1×: its loop keeps its
//! tempo, its ducks stay under the stretched speech, and its tail is [`crate::music::TAIL`]
//! seconds of real time. The mixer makes the music of a speed one time. At speed 1 the music is
//! under the sounds before the resample and the stretch is the identity, so the export (at 1×) is
//! the mix as it was. The steps resample the sounds, stretch them, then resample the music; a new
//! sound stretches the sounds again only from the first output sample that it changes.
//!
//! The mix is at [`GAIN_DB`]: the music and the sounds go down by the same amount, so the
//! balance of the music under the narration does not change.
//!
//! Each sample is a sum of `f32` values in a fixed order, times the gain, so every machine gives
//! the same bits.

use std::cell::RefCell;

use crate::music::{Bed, Chapter, RATE, decibels};
use crate::resample::Resampler;
use crate::stretch::{Progress, Stretch};

/// The gain of the mix, in decibels. The narrator (aula-voice) speaks at about -20 LUFS, and the
/// loud vowels of its speech have a true peak of up to +0.4 dBTP. At this gain, the true peak of
/// a video is -1 dBTP or lower (ITU-R BS.1770) and its loudness is about -22 LUFS (issue #824).
pub const GAIN_DB: f64 = -2.0;

/// The sound of one cue: its first sample in the chapter, and its samples, at the rate of the
/// narration.
#[derive(Clone, Copy, Debug)]
pub struct Sound<'a> {
    /// The sample of the chapter where the sound starts.
    pub at: u32,
    /// The samples.
    pub samples: &'a [f32],
}

/// The sounds of one place of the mix at the output rate: one sound, or the sum of the sounds
/// whose samples overlap. Its output samples are `first` to `end`.
#[derive(Clone, Debug, PartialEq)]
struct Group {
    /// The input sample where the sounds start.
    at: usize,
    /// The sum of the sounds, from `at`.
    samples: Vec<f32>,
    first: usize,
    end: usize,
}

/// The last mix at the output rate: its groups, its samples before the gain, and its stretch.
/// `under` says whether the music is in `out` (see [`ChapterMix::under`]).
#[derive(Clone, Debug)]
struct Last {
    groups: Vec<Group>,
    out: Vec<f32>,
    under: bool,
    stretch: Stretch,
    progress: Progress,
}

/// The music of the chapter at one speed other than 1: at the rate of the narration, and at the
/// output rate up to `done`.
#[derive(Clone, Debug)]
struct Scaled {
    speed: f64,
    music: Vec<f32>,
    out: Vec<f32>,
    done: usize,
}

/// A mix in steps: the output samples that it resamples again, and the place of the next step.
#[derive(Clone, Debug)]
struct Job {
    groups: Vec<Group>,
    out: Vec<f32>,
    /// The output samples to resample again: from, to, and the index of their group (none: only
    /// the music).
    work: Vec<(usize, usize, Option<usize>)>,
    /// The next work, and its first output sample.
    next: usize,
    from: usize,
    /// True when the music is under the sounds in `out` (see [`ChapterMix::under`]).
    under: bool,
    /// The stretch to the speed of the mix, and its progress.
    stretch: Stretch,
    progress: Progress,
    /// The samples to stretch (`out`, padded), from the end of the resample on.
    padded: Option<Vec<f32>>,
}

/// The music of one chapter, made one time for each speed, and the length of the chapter.
#[derive(Clone, Debug)]
pub struct ChapterMix {
    /// The music at 1× at the rate of the narration: the chapter's samples, then its tail.
    /// Silence when the project has no music.
    music: Vec<f32>,
    /// The bed and the timeline of the chapter: none when the project has no music.
    bed: Option<(Bed, Chapter)>,
    /// The music at the speed of the last mix that was not at 1×.
    scaled: RefCell<Option<Scaled>>,
    /// The samples of the chapter with its waits, without the tail, at the rate of the narration.
    length: usize,
    /// The output rate, in samples per second.
    rate: u32,
    /// The resampler to the output rate: none at the rate of the narration.
    resampler: Option<Resampler>,
    /// The last mix at the output rate: a place whose sounds did not change keeps its samples.
    last: RefCell<Option<Last>>,
    /// The mix in steps that `start` began.
    job: RefCell<Option<Job>>,
}

/// The parts of `spans` (sorted, apart) that are not in `holes` (sorted, apart).
fn without(spans: &[(usize, usize)], holes: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    for &(mut from, to) in spans {
        for &(hole_from, hole_to) in holes {
            if hole_to <= from || hole_from >= to {
                continue;
            }
            if hole_from > from {
                out.push((from, hole_from));
            }
            from = from.max(hole_to);
        }
        if from < to {
            out.push((from, to));
        }
    }
    out
}

impl ChapterMix {
    /// The mix of `chapter` with the music of `bed`, at `rate` samples per second. An error when
    /// the chapter's rate is not the rate of the bed, or when the mixer cannot resample to `rate`.
    pub fn new(bed: &Bed, chapter: &Chapter, rate: u32) -> Result<ChapterMix, String> {
        let music = bed.chapter(chapter)?;
        ChapterMix::at(music, Some((bed.clone(), chapter.clone())), chapter.length as usize, rate)
    }

    /// The mix of a chapter of `length` samples with no music, at `rate` samples per second.
    pub fn silent(length: u32, rate: u32) -> Result<ChapterMix, String> {
        ChapterMix::at(vec![0.0; length as usize], None, length as usize, rate)
    }

    fn at(
        music: Vec<f32>,
        bed: Option<(Bed, Chapter)>,
        length: usize,
        rate: u32,
    ) -> Result<ChapterMix, String> {
        let resampler =
            if f64::from(rate) == RATE { None } else { Some(Resampler::new(RATE as u32, rate)?) };
        Ok(ChapterMix {
            music,
            bed,
            scaled: RefCell::new(None),
            length,
            rate,
            resampler,
            last: RefCell::new(None),
            job: RefCell::new(None),
        })
    }

    /// The samples of the chapter with its waits, without the tail, at the rate of the narration.
    pub fn length(&self) -> usize {
        self.length
    }

    /// True when the music of a mix at `speed` is under the sounds before the resample and the
    /// stretch: at speed 1, and with no music. At another speed the mixer stretches the sounds
    /// alone, then adds the music of that speed.
    fn under(&self, speed: f64) -> bool {
        speed == 1.0 || self.bed.is_none()
    }

    /// The audio of the chapter at the output rate, at [`GAIN_DB`]. At speed 1: its music, with
    /// each of `sounds` added at its place; it has the length of the music, the chapter and its
    /// tail. At another speed: `sounds` stretched to `speed` ([`crate::stretch`]), plus the music
    /// of the chapter's timeline at `speed` ([`Chapter::at_speed`]); it has the length of that
    /// music, the chapter divided by `speed` and the same tail. With no music, the sounds
    /// stretched to `speed`. An error when a sound ends after the chapter, or when `speed` is not
    /// above 0.
    ///
    /// At another rate, each output sample is the resample of the music and of the sound of its
    /// place (the sounds whose output samples it is in), with no other sound: so a new sound
    /// changes only the output samples of its place, and a place whose sound did not change keeps
    /// its samples. A sound starts and ends in silence (the narrator's margins), so this is the
    /// resample of the whole mix, as the export makes it.
    pub fn mix(&self, sounds: &[Sound], speed: f64) -> Result<Vec<f32>, String> {
        self.start(sounds, speed)?;
        self.step(usize::MAX)?;
        self.finish()
    }

    /// Starts the mix of `sounds` at `speed` (see [`ChapterMix::mix`]): [`ChapterMix::step`]
    /// resamples it and stretches it, and [`ChapterMix::finish`] gives it. A mix that was started
    /// and not finished is dropped.
    pub fn start(&self, sounds: &[Sound], speed: f64) -> Result<(), String> {
        let stretch = Stretch::new(self.rate, speed)?;
        for sound in sounds {
            let at = sound.at as usize;
            let end = at + sound.samples.len();
            if end > self.length {
                return Err(format!(
                    "a sound of samples {at} to {end} is not in the chapter of {} samples",
                    self.length
                ));
            }
        }
        let under = self.under(speed);
        if !under {
            self.scale(speed)?;
        }
        let Some(r) = &self.resampler else {
            let mut out = if under { self.music.clone() } else { vec![0.0; self.music.len()] };
            for sound in sounds {
                let at = sound.at as usize;
                for (value, sample) in
                    out[at..at + sound.samples.len()].iter_mut().zip(sound.samples)
                {
                    *value += *sample;
                }
            }
            *self.job.borrow_mut() = Some(Job {
                groups: Vec::new(),
                out,
                work: Vec::new(),
                next: 0,
                from: 0,
                under,
                stretch,
                progress: Progress::default(),
                padded: None,
            });
            return Ok(());
        };
        let groups = self.groups(r, sounds);
        let total = r.length(self.music.len());
        // The last mix keeps its samples only when it has the music in the same place.
        let (out, old, stretched) = match self.last.borrow_mut().take() {
            Some(Last { groups, out, under: was, stretch, progress }) if was == under => {
                (out, Some(groups), Some((stretch, progress)))
            }
            _ => (vec![0.0; total], None, None),
        };
        let places: Vec<(usize, usize)> = groups.iter().map(|g| (g.first, g.end)).collect();
        let kept = |g: &Group| old.as_ref().is_some_and(|old| old.contains(g));
        let changed: Vec<(usize, usize)> = match &old {
            Some(old) => {
                old.iter().filter(|g| !groups.contains(g)).map(|g| (g.first, g.end)).collect()
            }
            None => vec![(0, total)],
        };
        let mut work: Vec<(usize, usize, Option<usize>)> =
            without(&changed, &places).into_iter().map(|(from, to)| (from, to, None)).collect();
        for (index, group) in groups.iter().enumerate() {
            if !kept(group) {
                work.push((group.first, group.end, Some(index)));
            }
        }
        let from = work.first().map_or(0, |w| w.0);
        // The stretch of the last mix at the same speed keeps the blocks before the first sample
        // that this mix resamples again.
        let progress = match stretched {
            Some((last, mut progress)) if last == stretch => {
                let changed = work.iter().map(|w| w.0).min().unwrap_or(total);
                stretch.rewind(&mut progress, changed);
                progress
            }
            _ => Progress::default(),
        };
        *self.job.borrow_mut() =
            Some(Job { groups, out, work, next: 0, from, under, stretch, progress, padded: None });
        Ok(())
    }

    /// Makes the music of the chapter's timeline at `speed`, unless the last speed was the same.
    /// At the output rate it is resampled in the steps.
    fn scale(&self, speed: f64) -> Result<(), String> {
        let mut scaled = self.scaled.borrow_mut();
        if scaled.as_ref().is_some_and(|s| s.speed == speed) {
            return Ok(());
        }
        let Some((bed, chapter)) = &self.bed else { return Ok(()) };
        let music = bed.chapter(&chapter.at_speed(speed))?;
        *scaled = Some(match &self.resampler {
            Some(r) => Scaled { speed, out: vec![0.0; r.length(music.len())], music, done: 0 },
            None => Scaled { speed, done: music.len(), out: music, music: Vec::new() },
        });
        Ok(())
    }

    /// Resamples, then stretches the sounds, then resamples the music of the speed, up to about
    /// `samples` output samples of the started mix, and gives how many it made (at most
    /// `samples`): fewer than `samples` when the mix is done. An error when no mix was started.
    pub fn step(&self, samples: usize) -> Result<usize, String> {
        let mut job = self.job.borrow_mut();
        let Some(job) = job.as_mut() else { return Err("no mix was started".to_string()) };
        let mut left = samples;
        if let Some(r) = &self.resampler {
            left = self.resample(r, job, left);
        }
        if left > 0 && job.next >= job.work.len() && !job.stretch.done(&job.progress, job.out.len())
        {
            let padded = job.padded.get_or_insert_with(|| job.stretch.padded(&job.out));
            let made = job.stretch.run(job.out.len(), padded, &mut job.progress, left);
            left = left.saturating_sub(made);
        }
        if left > 0 && !job.under && job.stretch.done(&job.progress, job.out.len()) {
            left = self.resample_music(left);
        }
        Ok(samples - left)
    }

    /// Resamples up to `left` output samples of the music of the speed, and gives the samples
    /// left.
    fn resample_music(&self, left: usize) -> usize {
        let mut scaled = self.scaled.borrow_mut();
        let (Some(r), Some(s)) = (&self.resampler, scaled.as_mut()) else { return left };
        let count = left.min(s.out.len() - s.done);
        if count > 0 {
            let part = r.resample(&s.music, 0, s.done, count);
            s.out[s.done..s.done + count].copy_from_slice(&part);
            s.done += count;
        }
        left - count
    }

    /// Resamples up to `left` output samples of the work of `job`, and gives the samples left.
    fn resample(&self, r: &Resampler, job: &mut Job, mut left: usize) -> usize {
        while left > 0 {
            let Some(&(_, to, group)) = job.work.get(job.next) else { break };
            let end = to.min(job.from.saturating_add(left));
            let group = group.and_then(|i| job.groups.get(i));
            let part = self.place(r, group, job.under, job.from, end);
            job.out[job.from..end].copy_from_slice(&part);
            left -= end - job.from;
            job.from = end;
            if end == to {
                job.next += 1;
                job.from = job.work.get(job.next).map_or(0, |w| w.0);
            }
        }
        left
    }

    /// The audio of the started mix, after its last step. An error when no mix was started, or
    /// when it has steps to do.
    pub fn finish(&self) -> Result<Vec<f32>, String> {
        let mut slot = self.job.borrow_mut();
        let job = slot.as_ref().ok_or("no mix was started")?;
        let scaled = self.scaled.borrow();
        let music = if job.under { None } else { scaled.as_ref() };
        if job.next < job.work.len()
            || !job.stretch.done(&job.progress, job.out.len())
            || music.is_some_and(|m| m.done < m.out.len())
        {
            return Err("the mix has steps to do".to_string());
        }
        let job = slot.take().expect("checked above");
        let gain = decibels(GAIN_DB) as f32;
        let stretched = job.stretch.output(&job.out, &job.progress);
        // The music of the speed, added to the stretched sounds: the audio has its length.
        let gained = match music {
            None => stretched.iter().map(|value| value * gain).collect(),
            Some(music) => music
                .out
                .iter()
                .enumerate()
                .map(|(n, m)| match stretched.get(n) {
                    Some(sound) => (sound + m) * gain,
                    None => m * gain,
                })
                .collect(),
        };
        if self.resampler.is_some() {
            *self.last.borrow_mut() = Some(Last {
                groups: job.groups,
                out: job.out,
                under: job.under,
                stretch: job.stretch,
                progress: job.progress,
            });
        }
        Ok(gained)
    }

    /// The sounds as groups, in the order of their places: the sounds whose samples overlap are
    /// one group, their sum.
    fn groups(&self, r: &Resampler, sounds: &[Sound]) -> Vec<Group> {
        let mut sorted: Vec<&Sound> = sounds.iter().filter(|s| !s.samples.is_empty()).collect();
        sorted.sort_by_key(|s| s.at);
        let mut groups: Vec<Group> = Vec::new();
        for sound in sorted {
            let at = sound.at as usize;
            let end = at + sound.samples.len();
            match groups.last_mut() {
                Some(group) if at < group.at + group.samples.len() => {
                    let length = (end - group.at).max(group.samples.len());
                    group.samples.resize(length, 0.0);
                    for (value, sample) in
                        group.samples[at - group.at..].iter_mut().zip(sound.samples)
                    {
                        *value += *sample;
                    }
                }
                _ => groups.push(Group { at, samples: sound.samples.to_vec(), first: 0, end: 0 }),
            }
        }
        for group in &mut groups {
            group.first = r.first(group.at);
            group.end = r.first(group.at + group.samples.len());
        }
        groups
    }

    /// Output samples `from` to `to`: the resample of the sounds of `group`, over the music when
    /// `under` (else over silence).
    fn place(
        &self,
        r: &Resampler,
        group: Option<&Group>,
        under: bool,
        from: usize,
        to: usize,
    ) -> Vec<f32> {
        let (start, end) = r.reads(from, to - from);
        let start = start.max(0) as usize;
        let end = (end.max(0) as usize).min(self.music.len());
        if start >= end {
            return r.resample(&[], 0, from, to - from);
        }
        let mut input =
            if under { self.music[start..end].to_vec() } else { vec![0.0; end - start] };
        if let Some(group) = group {
            for (i, sample) in group.samples.iter().enumerate() {
                let n = group.at + i;
                if (start..end).contains(&n) {
                    input[n - start] += *sample;
                }
            }
        }
        r.resample(&input, start as isize, from, to - from)
    }
}

/// One chapter of a video for [`join`]: its audio (from [`ChapterMix::mix`]) and its length
/// without the tail.
#[derive(Clone, Copy, Debug)]
pub struct Part<'a> {
    /// The audio of the chapter, with its tail.
    pub samples: &'a [f32],
    /// The samples of the chapter without the tail: the next chapter starts here.
    pub length: u32,
}

/// The audio of a video: each chapter after the one before it, at the sum of the lengths before
/// it. The tail of a chapter is added to the start of the chapters after it. The video has the
/// sum of the lengths: a tail after the end is cut.
pub fn join(parts: &[Part]) -> Vec<f32> {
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
    use crate::music::{Mix, RATE, Span, SpanKind, Stem, TAIL};
    use crate::resample::Resampler;

    fn chapter(length: u32, index: u32, count: u32, spans: Vec<Span>) -> Chapter {
        Chapter { sample_rate: RATE, length, index, count, spans }
    }

    fn bed() -> Bed {
        let values: Vec<i16> = (0..97).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        Bed::new(
            vec![Stem { samples: values, gain_db: 0.0, duck_db: -10.0, enter: 0.0 }],
            RATE,
            Mix::DEFAULT,
        )
        .unwrap()
    }

    #[test]
    fn a_silent_chapter_is_its_sounds_at_the_gain() {
        let g = decibels(GAIN_DB) as f32;
        let mix = ChapterMix::silent(10, RATE as u32).unwrap();
        let out = mix
            .mix(
                &[
                    Sound { at: 2, samples: &[0.5, 0.25] },
                    Sound { at: 7, samples: &[1.0, 1.0, 1.0] },
                ],
                1.0,
            )
            .unwrap();
        let want = [0.0, 0.0, 0.5, 0.25, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0].map(|x: f32| x * g);
        assert_eq!(out, want.to_vec());
        assert!(mix.mix(&[Sound { at: 8, samples: &[1.0, 1.0, 1.0] }], 1.0).is_err());
    }

    #[test]
    fn the_mix_is_the_music_and_the_sounds_at_the_gain() {
        let bed = bed();
        let timeline =
            chapter(300, 1, 3, vec![Span { start: 50, end: 150, kind: SpanKind::Speech }]);
        let music = bed.chapter(&timeline).unwrap();
        let mix = ChapterMix::new(&bed, &timeline, RATE as u32).unwrap();
        let speech: Vec<f32> = (0..100).map(|i| i as f32 / 200.0).collect();
        let out = mix.mix(&[Sound { at: 50, samples: &speech }], 1.0).unwrap();
        assert_eq!(out.len(), 300 + (TAIL * RATE) as usize);
        for (n, value) in out.iter().enumerate() {
            let sum = if (50..150).contains(&n) { music[n] + speech[n - 50] } else { music[n] };
            let want = sum * decibels(GAIN_DB) as f32;
            assert_eq!(value.to_bits(), want.to_bits(), "{n}");
        }
    }

    #[test]
    fn a_new_sound_changes_only_its_samples() {
        // The web app mixes a chapter again when a sound comes: the samples before it are the
        // same bits, so the player can change the mix with no click. At another rate too: the
        // mixer resamples each sound into the output samples of its own place.
        let bed = bed();
        let timeline = chapter(4000, 0, 2, vec![]);
        let one: Vec<f32> = (0..500).map(|i| (i as f32 * 0.37).sin() * 0.1).collect();
        let two: Vec<f32> = (0..800).map(|i| (i as f32 * 0.91).sin() * 0.2).collect();
        for rate in [24_000u32, 48_000, 44_100] {
            let mix = ChapterMix::new(&bed, &timeline, rate).unwrap();
            let before = mix.mix(&[Sound { at: 0, samples: &one }], 1.0).unwrap();
            let sounds = [Sound { at: 0, samples: &one }, Sound { at: 2000, samples: &two }];
            let after = mix.mix(&sounds, 1.0).unwrap();
            // The first output sample at or after input sample `n`.
            let first = |n: u64| (n * u64::from(rate)).div_ceil(RATE as u64) as usize;
            let changed = first(2000)..first(2800);
            assert_eq!(after.len(), first(4000 + (TAIL * RATE) as u64));
            for n in 0..before.len() {
                if !changed.contains(&n) {
                    assert_eq!(before[n].to_bits(), after[n].to_bits(), "{rate}: {n}");
                }
            }
            // The mixer keeps the resampled sounds of its last mix: a new mixer gives the same bits.
            let fresh = ChapterMix::new(&bed, &timeline, rate).unwrap().mix(&sounds, 1.0).unwrap();
            assert_eq!(fresh, after, "{rate}");
        }
    }

    #[test]
    fn a_mix_in_steps_is_the_mix() {
        let bed = bed();
        let timeline = chapter(4000, 0, 2, vec![]);
        let one: Vec<f32> = (0..500).map(|i| (i as f32 * 0.37).sin() * 0.1).collect();
        let two: Vec<f32> = (0..800).map(|i| (i as f32 * 0.91).sin() * 0.2).collect();
        let first = [Sound { at: 0, samples: &one }];
        let both = [Sound { at: 0, samples: &one }, Sound { at: 2000, samples: &two }];
        for speed in [1.0, 1.5, 2.0] {
            for rate in [24_000u32, 48_000, 44_100] {
                let whole = ChapterMix::new(&bed, &timeline, rate).unwrap();
                let steps = ChapterMix::new(&bed, &timeline, rate).unwrap();
                assert!(steps.step(1).is_err());
                for sounds in [&first[..], &both[..]] {
                    let want = whole.mix(sounds, speed).unwrap();
                    steps.start(sounds, speed).unwrap();
                    let mut count = 0;
                    while steps.step(333).unwrap() == 333 {
                        count += 1;
                    }
                    assert!((rate == 24_000 && speed == 1.0) || count > 0, "{rate} {speed}");
                    assert_eq!(steps.finish().unwrap(), want, "{rate} {speed}");
                }
                // A mix with steps to do does not finish.
                if rate != 24_000 || speed != 1.0 {
                    steps.start(&first, speed).unwrap();
                    assert!(steps.finish().is_err(), "{rate} {speed}");
                }
            }
        }
    }

    #[test]
    fn a_mix_at_a_speed_has_the_chapter_1_over_the_speed_long_and_the_same_tail() {
        // The player's speed (issues #1151, #1247): the chapter is `1 / speed` as long, and its
        // tail stays TAIL seconds of real time. A speed that is not above 0 is an error.
        let bed = bed();
        let timeline = chapter(24_000, 0, 2, vec![]);
        let one: Vec<f32> = (0..5000).map(|i| (i as f32 * 0.07).sin() * 0.3).collect();
        let sounds = [Sound { at: 3000, samples: &one }];
        let tail = (TAIL * RATE) as usize;
        for rate in [24_000u32, 48_000] {
            let mix = ChapterMix::new(&bed, &timeline, rate).unwrap();
            let output = |n: usize| (n as u64 * u64::from(rate)).div_ceil(RATE as u64) as usize;
            assert_eq!(mix.mix(&sounds, 1.0).unwrap().len(), output(24_000 + tail));
            for speed in [1.25, 1.5, 1.75, 2.0] {
                let out = mix.mix(&sounds, speed).unwrap();
                let chapter = (24_000.0 / speed).round() as usize;
                assert_eq!(out.len(), output(chapter + tail), "{rate} {speed}");
            }
            assert!(mix.mix(&sounds, 0.0).is_err());
            assert!(mix.start(&sounds, f64::INFINITY).is_err());
        }
        // With no music, the sounds stretched to `1 / speed` of the chapter.
        let silent = ChapterMix::silent(24_000, RATE as u32).unwrap();
        assert_eq!(silent.mix(&sounds, 2.0).unwrap().len(), 12_000);
    }

    #[test]
    fn at_a_speed_the_speech_alone_is_stretched_and_the_music_plays_at_1x() {
        // Issue #1247: the speech part is the stretch of the speech alone, and the music part is
        // the bed of the timeline scaled by `1 / speed` (its ducks stay under the stretched
        // speech, its loop keeps its tempo, and its tail is the same crossfade).
        let g = decibels(GAIN_DB) as f32;
        let bed = bed();
        let spans = vec![Span { start: 6000, end: 16_000, kind: SpanKind::Speech }];
        let timeline = chapter(40_000, 1, 3, spans);
        let speech: Vec<f32> = (0..10_000).map(|i| (i as f32 * 0.21).sin() * 0.2).collect();
        let sounds = [Sound { at: 6000, samples: &speech }];
        let total = 40_000 + (TAIL * RATE) as usize;
        let mut alone = vec![0.0f32; total];
        alone[6000..16_000].copy_from_slice(&speech);
        for speed in [1.5, 2.0] {
            let scaled = timeline.at_speed(speed);
            assert_eq!(scaled.length, (40_000.0 / speed).round() as u32);
            let span = scaled.spans[0];
            assert_eq!(
                (span.start, span.end),
                ((6000.0 / speed).round() as u32, (16_000.0 / speed).round() as u32)
            );
            let music = bed.chapter(&scaled).unwrap();
            let stretched = crate::stretch::stretch(&alone, RATE as u32, speed).unwrap();
            let out = ChapterMix::new(&bed, &timeline, RATE as u32).unwrap().mix(&sounds, speed);
            let out = out.unwrap();
            assert_eq!(out.len(), music.len(), "{speed}");
            for (n, value) in out.iter().enumerate() {
                let want = (stretched.get(n).copied().unwrap_or(0.0) + music[n]) * g;
                assert_eq!(value.to_bits(), want.to_bits(), "{speed} {n}");
            }
            // At another rate, the music part is the resample of the same bed.
            let r = Resampler::new(RATE as u32, 48_000).unwrap();
            let mix = ChapterMix::new(&bed, &timeline, 48_000).unwrap();
            let out = mix.mix(&[], speed).unwrap();
            let want = r.resample(&music, 0, 0, r.length(music.len()));
            assert_eq!(out, want.iter().map(|m| m * g).collect::<Vec<_>>(), "{speed}");
        }
    }

    #[test]
    fn a_new_sound_at_a_speed_gives_the_bits_of_a_new_mixer() {
        // The mixer keeps the stretch of its last mix, and stretches again from the first sample
        // that a new sound changes: the same bits as a new mixer. A new speed is a new stretch.
        let bed = bed();
        let timeline = chapter(48_000, 0, 2, vec![]);
        let one: Vec<f32> = (0..5000).map(|i| (i as f32 * 0.37).sin() * 0.1).collect();
        let two: Vec<f32> = (0..8000).map(|i| (i as f32 * 0.91).sin() * 0.2).collect();
        let first = [Sound { at: 0, samples: &one }];
        let both = [Sound { at: 0, samples: &one }, Sound { at: 30_000, samples: &two }];
        for rate in [48_000u32, 44_100] {
            let mix = ChapterMix::new(&bed, &timeline, rate).unwrap();
            for speed in [2.0, 1.5, 1.5, 1.0, 1.25] {
                let before = mix.mix(&first, speed).unwrap();
                let after = mix.mix(&both, speed).unwrap();
                let fresh = ChapterMix::new(&bed, &timeline, rate).unwrap();
                assert_eq!(fresh.mix(&first, speed).unwrap(), before, "{rate} {speed}");
                let fresh = ChapterMix::new(&bed, &timeline, rate).unwrap();
                assert_eq!(fresh.mix(&both, speed).unwrap(), after, "{rate} {speed}");
                // The samples well before the new sound are the same.
                let early = (20_000.0 * f64::from(rate) / RATE / speed) as usize;
                assert_eq!(before[..early], after[..early], "{rate} {speed}");
            }
        }
    }

    #[test]
    fn the_gain_keeps_the_balance_and_lowers_the_level() {
        // The music and the sounds go down by the same amount: -2 dB is 0.794 of the amplitude.
        let g = decibels(GAIN_DB);
        assert!((g - 10f64.powf(GAIN_DB / 20.0)).abs() < 1e-12);
        assert!(g < 1.0);
        let mix = ChapterMix::silent(2, RATE as u32).unwrap();
        let out = mix.mix(&[Sound { at: 0, samples: &[1.0, -0.5] }], 1.0).unwrap();
        assert_eq!(out[1] / out[0], -0.5);
    }

    #[test]
    fn join_adds_each_tail_to_the_next_chapter() {
        let a = [1.0f32, 1.0, 1.0, 0.5, 0.25];
        let b = [2.0f32, 2.0, 2.0, 2.0];
        let c = [3.0f32, 3.0, 3.0];
        let out = join(&[
            Part { samples: &a, length: 3 },
            Part { samples: &b, length: 2 },
            Part { samples: &c, length: 3 },
        ]);
        assert_eq!(out, vec![1.0, 1.0, 1.0, 2.5, 2.25, 5.0, 5.0, 3.0]);
    }
}
