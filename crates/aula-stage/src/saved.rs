//! A saved video: what `aula mix` makes of a video by a prebuilt voice (ADR 63), in a player. Each chapter has a file of its
//! scene, the files of its pictures and a file of its final sound. The player loads the files around its position
//! ([`crate::loader`]). A [`SavedVideo`] gives it each scene and each picture as a whole file ([`SavedVideo::take`]), and
//! makes its sound from the loaded parts of the sounds. It knows no sentence, no pause and no level: there is nothing to
//! draw and nothing to mix.
//!
//! The file of a sound has the samples of the mix at the rate of the narration and at speed 1, as signed 16-bit PCM: the chapter,
//! then the tail of its music, which goes into the next chapter. A part is a quarter of a second of one file.
//!
//! The files are one sound on the timeline of the video: each tail is added to the start of the next chapter. The sound
//! of the player is this sound at the rate of the device ([`crate::resample`]) and at the speed
//! ([`crate::stretch`]). It is made in pieces of 16 blocks of the stretch. A piece reads a few milliseconds of the
//! pieces next to it, so it needs the parts of these too, and it goes on from the frame where the piece before it
//! ended. So the pieces have the same bits as the sound made at one time: no edge of a part, of a request or of a chapter is in it.
//! After a seek to a place with no piece before it, the stretch starts there. When a later seek makes the piece before
//! it, and the frames do not meet, the piece is made again.

use std::collections::BTreeMap;
use std::ops::Range;

use crate::chapter::FPS;
use crate::clock::Clock;
use crate::loader::{AHEAD, BEHIND, Kind, Loader, Part, Plan};
use crate::music::RATE;
use crate::resample::Resampler;
use crate::stretch::Stretch;
use crate::timeline::{sound_start, spans};

/// The clock of the times and of the final sounds of a saved video.
pub const CLOCK: Clock = Clock { rate: RATE, fps: FPS };
/// The value of a sample of 1 in a file.
const FULL: f32 = 32_767.0;
/// The blocks of the stretch in a piece: about a quarter of a second of sound.
const BLOCKS: usize = 16;
/// The samples of a part: a quarter of a second.
const LENGTH: usize = 6000;

/// The bytes of the file of `samples`.
pub fn bytes(samples: &[f32]) -> Vec<u8> {
    let pcm = |sample: &f32| ((sample.clamp(-1.0, 1.0) * FULL).round() as i16).to_le_bytes();
    samples.iter().flat_map(pcm).collect()
}

/// The samples of the file `bytes` ([`bytes`]).
pub fn samples(bytes: &[u8]) -> Vec<f32> {
    let pcm = bytes.as_chunks::<2>().0;
    pcm.iter().map(|sample| f32::from(i16::from_le_bytes(*sample)) / FULL).collect()
}

/// The samples of the file of a chapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Chapter {
    /// The samples of the chapter.
    pub samples: u32,
    /// The samples of its music after them, which go into the next chapter.
    pub tail: u32,
}

/// The file of a scene or of a picture.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct File {
    /// [`Kind::Scene`] or [`Kind::Picture`].
    pub kind: Kind,
    /// Its bytes.
    pub bytes: u32,
    /// The chapters that show it, in order.
    pub chapters: Vec<u32>,
}

/// A piece of the sound of the player: `samples` from its sample `start`.
#[derive(Clone, Debug, PartialEq)]
pub struct Piece {
    /// Its index: the pieces follow each other with no gap.
    pub index: u32,
    /// Its first sample in the sound of the player.
    pub start: u32,
    /// Its samples.
    pub samples: Vec<f32>,
}

/// The sound at the rate and the speed of the player.
#[derive(Clone, Debug)]
struct Output {
    rate: u32,
    /// None at the rate of the narration.
    resampler: Option<Resampler>,
    stretch: Stretch,
    /// The samples of the sound at the rate, before the stretch.
    resampled: usize,
    /// The centers of the first frame of each piece that is made, and of the frame after it.
    pieces: BTreeMap<usize, (isize, isize)>,
}

impl Output {
    /// The samples of a piece.
    fn piece(&self) -> usize {
        self.stretch.span(BLOCKS)
    }

    /// The second of the video where piece `index` starts.
    fn second(&self, index: usize) -> f64 {
        (index * self.piece()) as f64 * self.stretch.speed() / f64::from(self.rate)
    }

    /// The piece that has video second `at`.
    fn index(&self, at: f64) -> usize {
        (at * f64::from(self.rate) / self.stretch.speed() / self.piece() as f64) as usize
    }

    /// The pieces of the video.
    fn count(&self) -> usize {
        self.stretch.length(self.resampled).div_ceil(self.piece())
    }

    /// The first piece that is not made, from video second `at` to [`AHEAD`].
    fn next(&self, at: f64) -> Option<usize> {
        (self.index(at)..self.count())
            .take_while(|&index| self.second(index) < at + AHEAD)
            .find(|index| !self.pieces.contains_key(index))
    }

    /// The center of the first frame of piece `index`: where the piece before it ended.
    fn center(&self, index: usize) -> isize {
        let before = index.checked_sub(1).and_then(|before| self.pieces.get(&before));
        before.map_or_else(|| self.stretch.center(index * BLOCKS), |&(_, end)| end)
    }

    /// The samples at the rate that piece `index` reads. They can be out of the sound.
    fn reads(&self, index: usize) -> (isize, isize) {
        if self.stretch.identity() {
            let start = index * self.piece();
            return (start as isize, (start + self.piece()) as isize);
        }
        self.stretch.reads(index * BLOCKS, BLOCKS, self.center(index))
    }

    /// `reads` in the sound.
    fn inside(&self, (from, to): (isize, isize)) -> Range<usize> {
        let inside = |sample: isize| (sample.max(0) as usize).min(self.resampled);
        inside(from)..inside(to)
    }

    /// The samples of the video that piece `index` reads. They can be out of the video.
    fn needs(&self, index: usize) -> (isize, isize) {
        let reads = self.inside(self.reads(index));
        match &self.resampler {
            Some(resampler) => resampler.reads(reads.start, reads.len()),
            None => (reads.start as isize, reads.end as isize),
        }
    }
}

/// A saved video, for the player.
#[derive(Clone, Debug)]
pub struct SavedVideo {
    /// The sample of the video where the sound of each chapter starts: the file of chapter `n` is file `n`.
    starts: Vec<usize>,
    /// The samples of the video.
    length: usize,
    loader: Loader,
    /// The position of the player, in seconds of the video.
    at: f64,
    speed: f64,
    /// None until the player gives its rate.
    output: Option<Output>,
}

impl SavedVideo {
    /// The video with the sounds `chapters` and the scenes and pictures `files`, with the player at its start and at
    /// speed 1. The sound of chapter `n` is file `n`, and `files` are the files after the sounds. An error when a file is
    /// empty or its chapter is not there.
    pub fn new(chapters: &[Chapter], files: &[File]) -> Result<SavedVideo, String> {
        let spans = spans(&CLOCK, chapters.iter().map(|chapter| chapter.samples.into()));
        let starts: Vec<usize> = spans.iter().map(|(start, _)| start.sample as usize).collect();
        let length = spans.last().map_or(0, |(_, end)| end.sample as usize);
        let mut sounds = Vec::new();
        for ((file, chapter), &start) in (0..).zip(chapters).zip(&starts) {
            let own = chapter.samples as usize + chapter.tail as usize;
            for first in (0..own).step_by(LENGTH) {
                let after = (first + LENGTH).min(own);
                sounds.push(Part {
                    kind: Kind::Sound,
                    file,
                    first: 2 * first as u32,
                    after: 2 * after as u32,
                    places: vec![(second(start + first), second(start + after))],
                });
            }
        }
        let place = |&chapter: &u32| {
            let (start, end) = spans.get(chapter as usize)?;
            Some((start.seconds, end.seconds))
        };
        // The scenes and the pictures come before the sound of the same second.
        let mut parts = Vec::new();
        for (file, one) in (chapters.len() as u32..).zip(files) {
            let places = one.chapters.iter().map(place).collect::<Option<Vec<_>>>();
            let places = places.filter(|_| one.bytes > 0);
            let places = places.ok_or_else(|| format!("the file {file} of the video is wrong"))?;
            parts.push(Part { kind: one.kind, file, first: 0, after: one.bytes, places });
        }
        parts.extend(sounds);
        let loader = Loader::new(parts);
        Ok(SavedVideo { starts, length, loader, at: 0.0, speed: 1.0, output: None })
    }

    /// The player plays at `rate` samples per second. An error when the sound cannot be resampled to it.
    pub fn rate(&mut self, rate: u32) -> Result<(), String> {
        let resampler =
            if f64::from(rate) == RATE { None } else { Some(Resampler::new(RATE as u32, rate)?) };
        let resampled = resampler.as_ref().map_or(self.length, |one| one.length(self.length));
        let stretch = Stretch::new(rate, self.speed)?;
        self.output = Some(Output { rate, resampler, stretch, resampled, pieces: BTreeMap::new() });
        Ok(())
    }

    /// The player plays at `speed`: each piece is made again from the loaded parts. An error when `speed` is not above
    /// 0.
    pub fn speed(&mut self, speed: f64) -> Result<(), String> {
        if let Some(output) = &mut self.output {
            output.stretch = Stretch::new(output.rate, speed)?;
            output.pieces.clear();
        }
        self.speed = speed;
        Ok(())
    }

    /// The sample of the sound of the player where each chapter starts, at its rate and its speed. 0 before the player
    /// gives its rate.
    pub fn starts(&self) -> Vec<u32> {
        let rate = self.output.as_ref().map_or(0, |output| output.rate);
        let start = |&start: &usize| sound_start(start as i64, RATE, rate.into(), self.speed);
        self.starts.iter().map(|one| start(one) as u32).collect()
    }

    /// The player is at video second `at`: drops the parts and the pieces that are far from it. The end of the video is in
    /// its last chapter.
    pub fn place(&mut self, at: f64) {
        let at = at.min(second(self.length.saturating_sub(1)));
        self.at = at;
        self.loader.place(at);
        if let Some(Output { rate, stretch, pieces, .. }) = &mut self.output {
            let piece = stretch.span(BLOCKS) as f64 * stretch.speed() / f64::from(*rate);
            pieces.retain(|&index, _| {
                (index + 1) as f64 * piece > at - BEHIND && index as f64 * piece < at + AHEAD
            });
        }
    }

    /// The requests to stop and to start now: for the parts that the player needs and does not have.
    pub fn plan(&mut self) -> Plan {
        let from = match &self.output {
            // The pieces that are made need no part any more.
            Some(output) => match output.next(self.at) {
                Some(index) => second(output.needs(index).0.max(0) as usize),
                None => self.at + AHEAD,
            },
            None => self.at,
        };
        self.loader.plan(self.at, (from, (self.at + AHEAD).min(second(self.length))))
    }

    /// Takes the next bytes of the answer of request `id` ([`Loader::put`]).
    pub fn put(&mut self, id: u32, bytes: &[u8]) -> Result<(), String> {
        self.loader.put(id, bytes)
    }

    /// The scenes and the pictures that are loaded and near the position, by their file.
    pub fn files(&self) -> Vec<u32> {
        self.loader.files()
    }

    /// Takes the bytes of the loaded scene or picture `file` ([`Loader::take`]).
    pub fn take(&mut self, file: u32) -> Vec<u8> {
        self.loader.take(file)
    }

    /// True while a request is in work.
    pub fn loading(&self) -> bool {
        self.loader.working()
    }

    /// Makes the next piece after the position. None when the pieces to [`AHEAD`] are made, when a part of the next one is
    /// not loaded, or when the player has no rate.
    pub fn make(&mut self) -> Option<Piece> {
        let output = self.output.as_ref()?;
        let index = output.next(self.at)?;
        let (from, to) = output.needs(index);
        if !self
            .loader
            .has(second(from.max(0) as usize), second((to.max(0) as usize).min(self.length)))
        {
            return None;
        }
        let input = self.joined(from, to);
        let reads = output.reads(index);
        let inside = output.inside(reads);
        let sound = match &output.resampler {
            Some(resampler) => resampler.resample(&input, from, inside.start, inside.len()),
            None => input,
        };
        let mut window = vec![0.0; (reads.1 - reads.0) as usize];
        let at = (inside.start as isize - reads.0) as usize;
        window[at..at + sound.len()].copy_from_slice(&sound);
        let center = output.center(index);
        let (mut samples, end) = if output.stretch.identity() {
            (window, output.stretch.center((index + 1) * BLOCKS))
        } else {
            output.stretch.part(&window, index * BLOCKS, BLOCKS, center)
        };
        let start = index * output.piece();
        samples.truncate(output.stretch.length(output.resampled) - start);
        let output = self.output.as_mut()?;
        if output.pieces.get(&(index + 1)).is_some_and(|&(next, _)| next != end) {
            output.pieces.remove(&(index + 1));
        }
        output.pieces.insert(index, (center, end));
        Some(Piece { index: index as u32, start: start as u32, samples })
    }

    /// The pieces that are made and that the player keeps, by their index.
    pub fn pieces(&self) -> Vec<u32> {
        let pieces = self.output.iter().flat_map(|output| output.pieces.keys());
        pieces.map(|&index| index as u32).collect()
    }

    /// The samples of the video from `from` to `to`, from the loaded parts: the sum of the files there. It is 0 out of the
    /// video.
    fn joined(&self, from: isize, to: isize) -> Vec<f32> {
        let mut out = vec![0.0; (to - from) as usize];
        for (part, bytes) in self.loader.sound() {
            let start = (self.starts[part.file as usize] + part.first as usize / 2) as isize;
            let end = (start + bytes.len() as isize / 2).min(self.length as isize).min(to);
            let first = start.max(from);
            if first >= end {
                continue;
            }
            let own = &bytes[2 * (first - start) as usize..2 * (end - start) as usize];
            for (sum, sample) in out[(first - from) as usize..].iter_mut().zip(samples(own)) {
                *sum += sample;
            }
        }
        out
    }
}

/// The second of the video of its sample `sample`.
fn second(sample: usize) -> f64 {
    CLOCK.seconds(sample as i64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loader::Request;
    use crate::mix::{Part, join};
    use crate::stretch::stretch;

    /// A chapter of 25 s with a tail, a short title card before it, and a chapter after it: the files, and their places.
    fn video() -> (Vec<Vec<u8>>, Vec<Chapter>) {
        let chapters = [(50_000, 48_000), (600_000, 48_000), (300_001, 0)];
        let chapters = chapters.map(|(samples, tail)| Chapter { samples, tail }).to_vec();
        let mut seed = 7u32;
        let mut noise = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) as f32 / 65_536.0 - 0.5
        };
        let files = chapters.iter().map(|chapter| {
            let wave = |n: u32| (n as f32 / 9.0).sin() * 0.4 + noise() * 0.1;
            bytes(&(0..chapter.samples + chapter.tail).map(wave).collect::<Vec<_>>())
        });
        (files.collect(), chapters)
    }

    /// The sound of the files at one time, at `rate` and `speed`.
    fn whole(files: &[Vec<u8>], chapters: &[Chapter], rate: u32, speed: f64) -> Vec<f32> {
        let files: Vec<Vec<f32>> = files.iter().map(|file| samples(file)).collect();
        let parts = files.iter().zip(chapters);
        let parts: Vec<Part> =
            parts.map(|(samples, chapter)| Part { samples, length: chapter.samples }).collect();
        let mut sound = join(&parts);
        if rate != 24_000 {
            let resampler = Resampler::new(24_000, rate).unwrap();
            sound = resampler.resample(&sound, 0, 0, resampler.length(sound.len()));
        }
        stretch(&sound, rate, speed).unwrap()
    }

    /// The bytes of `request` in `files`.
    fn answer<'a>(files: &'a [Vec<u8>], request: &Request) -> &'a [u8] {
        &files[request.file as usize][request.first as usize..=request.last as usize]
    }

    /// Loads and makes all that `sound` needs, with answers that come in pieces of `size` bytes: the requests.
    fn load(
        sound: &mut SavedVideo,
        files: &[Vec<u8>],
        size: usize,
        out: &mut BTreeMap<u32, Piece>,
    ) -> Vec<Request> {
        let mut asked = Vec::new();
        loop {
            let plan = sound.plan();
            assert_eq!(plan.stop, []);
            for request in &plan.start {
                assert!(answer(files, request).len() <= 480_000);
                for bytes in answer(files, request).chunks(size) {
                    sound.put(request.id, bytes).unwrap();
                    while let Some(piece) = sound.make() {
                        out.insert(piece.index, piece);
                    }
                }
            }
            if plan.start.is_empty() {
                break;
            }
            asked.extend(plan.start);
        }
        assert!(!sound.loading());
        let kept = sound.pieces();
        out.retain(|index, _| kept.contains(index));
        asked
    }

    #[test]
    fn the_pieces_of_the_requests_are_the_sound_made_at_one_time() {
        let (files, chapters) = video();
        for (rate, speed) in [(24_000, 1.0), (48_000, 1.0), (44_100, 1.25), (48_000, 2.0)] {
            let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
            sound.speed(speed).unwrap();
            sound.rate(rate).unwrap();
            let mut out = BTreeMap::new();
            let asked = load(&mut sound, &files, 9001, &mut out);
            // Each byte one time: together they are the bytes of the files.
            for (chapter, file) in (0..).zip(&files) {
                let own = asked.iter().filter(|request| request.file == chapter);
                let bytes: Vec<u8> =
                    own.flat_map(|request| answer(&files, request)).copied().collect();
                assert!(bytes == *file, "chapter {chapter}");
            }
            let mut made = Vec::new();
            for piece in out.values() {
                assert_eq!(piece.start as usize, made.len());
                made.extend_from_slice(&piece.samples);
            }
            let whole = whole(&files, &chapters, rate, speed);
            assert_eq!(made.len(), whole.len(), "{rate} at {speed}");
            let differs = made.iter().zip(&whole).position(|(a, b)| a != b);
            assert_eq!(differs, None, "{rate} at {speed}");
        }
    }

    #[test]
    fn a_seek_asks_for_the_sound_there_first_and_stops_the_old_requests() {
        let chapters = [(24_000 * 300, 48_000), (24_000 * 100, 0)];
        let chapters = chapters.map(|(samples, tail)| Chapter { samples, tail });
        let files = chapters.map(|one| vec![0u8; 2 * (one.samples + one.tail) as usize]);
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        let mut out = BTreeMap::new();
        /// The file and the seconds of each request.
        fn places(plan: &Plan) -> Vec<(u32, f64, f64)> {
            let second = |byte: u32| f64::from(byte) / 48_000.0;
            let place = |one: &Request| (one.file, second(one.first), second(one.last + 1));
            plan.start.iter().map(place).collect()
        }
        // Before the player has a rate, the sound loads.
        let first = sound.plan();
        assert_eq!(places(&first), [(0, 0.0, 10.0), (0, 10.0, 20.0)]);
        assert_eq!(sound.plan(), Plan::default());
        sound.rate(48_000).unwrap();
        // The first 2 seconds play before the end of the first answer.
        sound.put(first.start[0].id, &answer(&files, &first.start[0])[..108_000]).unwrap();
        while sound.make().is_some() {}
        assert!(sound.pieces().len() as f64 * 0.24 > 2.0);
        assert_eq!(sound.plan(), Plan::default());
        // A seek: the requests of the old place stop. The first piece can read a little of the part before the place.
        sound.place(250.6);
        let seek = sound.plan();
        assert_eq!(seek.stop.len(), 2);
        assert_eq!(places(&seek)[0], (0, 250.5, 260.5));
        // Late bytes of a request that stopped are nothing.
        sound.put(first.start[1].id, &[0; 10]).unwrap();
        assert!(sound.put(seek.start[0].id, &[0; 480_002]).is_err());

        // The end of a chapter has the next one in its 60 seconds, and the kept part needs no request.
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        sound.rate(48_000).unwrap();
        sound.place(280.0);
        assert!(
            load(&mut sound, &files, 480_000, &mut out).iter().any(|request| request.file == 1)
        );
        sound.place(300.0);
        load(&mut sound, &files, 480_000, &mut out);
        sound.place(285.0);
        assert_eq!(sound.plan(), Plan::default());
        sound.place(20.0);
        assert_eq!(sound.loader.sound().count(), 0);
        // The start of a chapter has the tail of the chapter before it too. The chapter is first.
        sound.place(300.0);
        assert_eq!(places(&sound.plan())[0], (1, 0.0, 10.0));
    }

    #[test]
    fn a_seek_back_joins_the_pieces_that_are_there() {
        let (files, chapters) = video();
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        sound.speed(1.5).unwrap();
        sound.rate(48_000).unwrap();
        let mut out = BTreeMap::new();
        sound.place(13.0);
        load(&mut sound, &files, 480_000, &mut out);
        sound.place(0.0);
        load(&mut sound, &files, 480_000, &mut out);
        let made: Vec<f32> = out.values().flat_map(|piece| piece.samples.clone()).collect();
        assert!(made == whole(&files, &chapters, 48_000, 1.5));
    }

    #[test]
    fn a_scene_and_its_pictures_come_before_the_sound_and_a_shared_picture_comes_one_time() {
        let chapters = [30, 50, 100].map(|seconds| Chapter { samples: 24_000 * seconds, tail: 0 });
        let file =
            |kind, bytes, chapters: &[u32]| File { kind, bytes, chapters: chapters.to_vec() };
        let files = [
            file(Kind::Scene, 900_000, &[0]),
            file(Kind::Scene, 5, &[1]),
            file(Kind::Scene, 7, &[2]),
            file(Kind::Picture, 11, &[0, 2]),
        ];
        let mut video = SavedVideo::new(&chapters, &files).unwrap();
        let mut asked = Vec::new();
        let mut load = |video: &mut SavedVideo| {
            let from = asked.len();
            for plan in std::iter::from_fn(|| {
                let plan = video.plan();
                for one in &plan.start {
                    video.put(one.id, &vec![1; (one.last + 1 - one.first) as usize]).unwrap();
                }
                Some(plan).filter(|plan| !plan.start.is_empty())
            }) {
                asked.extend(plan.start.iter().map(|one| one.file));
            }
            asked[from..].to_vec()
        };
        // The scene and the picture of the position, 30 seconds of sound, then the next chapter: its scene is first.
        assert_eq!(load(&mut video), [3, 6, 0, 0, 0, 4, 1, 1, 1]);
        assert_eq!(video.files(), [3, 4, 6]);
        assert_eq!(video.take(6), [1; 11]);
        // A seek to the last chapter: the picture is there.
        video.place(85.0);
        assert_eq!(load(&mut video)[0], 5);
        assert_eq!(video.files(), [3, 4, 5, 6]);
        // The end of the video keeps its last chapter.
        video.place(180.0);
        assert_eq!(video.files(), [5, 6]);
        assert!(SavedVideo::new(&chapters, &[file(Kind::Scene, 5, &[3])]).is_err());
    }
}
