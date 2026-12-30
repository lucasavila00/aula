//! A saved video: what `aula build` and `aula build-cloud` make of a video by a voice, in a player. Each chapter has a file of
//! its scene and the files of its pictures. The player loads the files around its position ([`crate::loader`]). A
//! [`SavedVideo`] gives it each scene and each picture as a whole file ([`SavedVideo::take`]), and makes its sound. There is
//! nothing to draw.
//!
//! The sound has one of two sources:
//!
//! - The files of a prebuilt voice: a file for each chapter, with the speech and the music.
//! - The sentences that the browser speaks at the saved places ([`crate::spoken`]). [`SavedVideo::next`] gives the
//!   sentence to speak, and [`SavedVideo::speech`] takes its speech.
//!
//! The file of a sound ([`aula_sound::opus`]) has the mix at the rate of the narration and at speed 1: the chapter, then the
//! tail of its music, which goes into the next chapter. A part is 0.2 seconds of one file: [`WARM`] packets. The files are
//! one sound on the timeline of the video: each tail is added to the start of the next chapter.
//!
//! The parts of a file are decoded in their order, by one decoder. After a seek, a new decoder reads the part before the
//! first one that the player needs. So the player loads each part also for the time of the part after it.
//!
//! The sound of the player is the sound of the source at the rate of the device ([`aula_sound::resample`]) and at the speed
//! ([`aula_sound::stretch`]). It is made in pieces of 16 blocks of the stretch. A piece reads a few milliseconds of the
//! pieces next to it, so it needs the source there too, and it goes on from the frame where the piece before it
//! ended. So the pieces have the same bits as the sound made at one time: no edge of a part, of a request or of a chapter is in it.
//! After a seek to a place with no piece before it, the decoder and the stretch start there. When a later seek makes the piece before
//! it, and the frames do not meet, the piece is made again. The music of a spoken video is added after the stretch.

use std::collections::BTreeMap;
use std::collections::btree_map::Entry;
use std::ops::Range;

use aula_kernels::decibels;

use crate::loader::{AHEAD, BEHIND, Kind, Loader, Part, Plan};
use crate::spoken::{Script, Sentence, Spoken};
use aula_sound::mix::GAIN_DB;
use aula_sound::music::Bed;
use aula_sound::opus::{BYTES, Decoder, LEAD, PACKET, WARM, packets};
use aula_sound::resample::Resampler;
use aula_sound::stretch::Stretch;
use aula_timing::timeline::spans;
use aula_timing::{Clock, FPS, SAMPLE_RATE};

/// The clock of the times and of the final sounds of a saved video.
pub const CLOCK: Clock = Clock { rate: SAMPLE_RATE, fps: FPS };
/// The blocks of the stretch in a piece: about a quarter of a second of sound.
const BLOCKS: usize = 16;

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

/// The decoder of the sound of a chapter, with the last parts that it decoded.
struct Reader {
    decoder: Decoder,
    /// The first byte of the part after the last one that it decoded.
    next: u32,
    /// The samples of each part, by its first byte.
    parts: BTreeMap<u32, Vec<f32>>,
}

/// The files of the sound of a video.
struct Files {
    /// The samples of the sound of each chapter, with its tail: the file of chapter `n` is file `n`.
    sounds: Vec<usize>,
    /// The reader of each file near the last piece.
    readers: BTreeMap<u32, Reader>,
}

/// Where the sound of a video comes from.
enum Source {
    Files(Files),
    Spoken(Box<Spoken>),
}

/// A saved video, for the player.
pub struct SavedVideo {
    /// The sample of the video where each chapter starts.
    starts: Vec<usize>,
    /// The samples of the video.
    length: usize,
    loader: Loader,
    source: Source,
    /// The position of the player, in seconds of the video.
    at: f64,
    speed: f64,
    /// None until the player gives its rate.
    output: Option<Output>,
}

/// The parts of the files of the sounds `chapters`, whose chapters start at `starts`.
fn sounds(chapters: &[Chapter], starts: &[usize]) -> Vec<Part> {
    let mut sounds = Vec::new();
    for ((file, chapter), &start) in (0..).zip(chapters).zip(starts) {
        let own = chapter.samples as usize + chapter.tail as usize;
        let count = packets(own);
        for first in (0..count).step_by(WARM) {
            let after = (first + WARM).min(count);
            // The decoder also reads the part for the samples of the part after it.
            let needed = (sample(first).max(0) as usize, (sample(after + WARM) as usize).min(own));
            sounds.push(Part {
                kind: Kind::Sound,
                file,
                first: (first * BYTES) as u32,
                after: (after * BYTES) as u32,
                places: vec![(second(start + needed.0), second(start + needed.1))],
            });
        }
    }
    sounds
}

impl SavedVideo {
    /// The video with the sounds `chapters` and the scenes and pictures `files`, with the player at its start and at
    /// speed 1. The sound of chapter `n` is file `n`, and `files` are the files after the sounds. An error when a file is
    /// empty or its chapter is not there.
    pub fn new(chapters: &[Chapter], files: &[File]) -> Result<SavedVideo, String> {
        let samples = chapters.iter().map(|one| one.samples as usize);
        let lengths = chapters.iter().map(|one| one.samples as usize + one.tail as usize);
        let source = Source::Files(Files { sounds: lengths.collect(), readers: BTreeMap::new() });
        SavedVideo::open(samples.collect(), source, files, |starts| sounds(chapters, starts))
    }

    /// The video with the chapters `chapters`, whose sentences the browser speaks, and the scenes and pictures `files`.
    /// It has no file of a sound: `files` start at file 0. With `music`, it waits for the stems ([`SavedVideo::bed`]). An
    /// error as in [`SavedVideo::new`], or when the places of a cue are not those of its sentences.
    pub fn spoken(
        chapters: Vec<Script>,
        music: bool,
        files: &[File],
    ) -> Result<SavedVideo, String> {
        let samples = chapters.iter().map(|one| one.samples).collect();
        let source = Source::Spoken(Box::new(Spoken::new(chapters, music)?));
        SavedVideo::open(samples, source, files, |_| Vec::new())
    }

    fn open(
        samples: Vec<usize>,
        source: Source,
        files: &[File],
        sounds: impl FnOnce(&[usize]) -> Vec<Part>,
    ) -> Result<SavedVideo, String> {
        let spans = spans(&CLOCK, samples.iter().map(|&samples| samples as i64));
        let starts: Vec<usize> = spans.iter().map(|(start, _)| start.sample as usize).collect();
        let length = spans.last().map_or(0, |(_, end)| end.sample as usize);
        let place = |&chapter: &u32| {
            let (start, end) = spans.get(chapter as usize)?;
            Some((start.seconds, end.seconds))
        };
        let first =
            if let Source::Files(Files { sounds, .. }) = &source { sounds.len() } else { 0 };
        // The scenes and the pictures come before the sound of the same second.
        let mut parts = Vec::new();
        for (file, one) in (first as u32..).zip(files) {
            let places = one.chapters.iter().map(place).collect::<Option<Vec<_>>>();
            let places = places.filter(|_| one.bytes > 0);
            let places = places.ok_or_else(|| format!("the file {file} of the video is wrong"))?;
            parts.push(Part { kind: one.kind, file, first: 0, after: one.bytes, places });
        }
        parts.extend(sounds(&starts));
        let loader = Loader::new(parts);
        Ok(SavedVideo { starts, length, loader, source, at: 0.0, speed: 1.0, output: None })
    }

    /// Takes the stems of the music of a spoken video: the pieces are made again with it.
    pub fn bed(&mut self, bed: Bed) {
        if let Source::Spoken(spoken) = &mut self.source {
            spoken.bed(bed);
        }
        if let Some(output) = &mut self.output {
            output.pieces.clear();
        }
    }

    /// The sentence that the voice speaks next: the first one that the pieces to [`AHEAD`] need. None when each of them is
    /// spoken, or when the sound is in files.
    pub fn next(&self) -> Option<Sentence> {
        let Source::Spoken(spoken) = &self.source else { return None };
        let mut need = (CLOCK.samples(self.at) as isize, CLOCK.samples(self.at + AHEAD) as isize);
        if let Some(output) = &self.output {
            let first = output.next(self.at)?;
            let last = output.index(self.at + AHEAD).min(output.count() - 1);
            need = (output.needs(first).0, output.needs(last.max(first)).1);
        }
        spoken.next(need.0, need.1)
    }

    /// Takes the speech `samples` of the sentence `one` ([`Spoken::put`]).
    pub fn speech(&mut self, one: Sentence, samples: Vec<f32>) -> Result<(), String> {
        match &mut self.source {
            Source::Spoken(spoken) => spoken.put(one, samples),
            Source::Files(_) => Err("the sound of the video is in files".to_owned()),
        }
    }

    /// The player plays at `rate` samples per second. An error when the sound cannot be resampled to it.
    pub fn rate(&mut self, rate: u32) -> Result<(), String> {
        let resampler = if f64::from(rate) == SAMPLE_RATE {
            None
        } else {
            Some(Resampler::new(SAMPLE_RATE as u32, rate)?)
        };
        let resampled = resampler.as_ref().map_or(self.length, |one| one.length(self.length));
        let stretch = Stretch::new(rate, self.speed)?;
        let pieces = BTreeMap::new();
        self.output = Some(Output { rate, resampler, stretch, resampled, pieces });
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

    /// The player is at video second `at`: drops the parts and the pieces that are far from it. The end of the video is in
    /// its last chapter.
    pub fn place(&mut self, at: f64) {
        let at = at.min(second(self.length.saturating_sub(1)));
        self.at = at;
        self.loader.place(at);
        if let Source::Spoken(spoken) = &mut self.source {
            let sample = |second: f64| CLOCK.samples(second) as isize;
            spoken.keep(sample(at - BEHIND), sample(at + 2.0 * AHEAD));
        }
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
    /// not loaded, or when the player has no rate. An error when a file is not a sound.
    pub fn make(&mut self) -> Result<Option<Piece>, String> {
        let Some(output) = &self.output else { return Ok(None) };
        let Some(index) = output.next(self.at) else { return Ok(None) };
        let (from, to) = output.needs(index);
        let end = second((to.max(0) as usize).min(self.length));
        if !self.loader.has(second(from.max(0) as usize), end) {
            return Ok(None);
        }
        let input = match &mut self.source {
            Source::Files(files) => {
                files.read(&self.loader, &self.starts, from, to)?;
                files.joined(&self.starts, self.length, from, to)
            }
            Source::Spoken(spoken) if spoken.next(from, to).is_none() => spoken.speech(from, to),
            Source::Spoken(_) => return Ok(None),
        };
        let Some(output) = &self.output else { return Ok(None) };
        let reads = output.reads(index);
        let inside = output.inside(reads);
        let sound = match &output.resampler {
            Some(resampler) => resampler.resample(&input, from, inside.start, inside.len()),
            None => input,
        };
        let mut window = vec![0.0; (reads.1 - reads.0) as usize];
        // A short last piece can start after the end of the sound: it is then only silence.
        if !sound.is_empty() {
            let at = (inside.start as isize - reads.0) as usize;
            window[at..at + sound.len()].copy_from_slice(&sound);
        }
        let center = output.center(index);
        let (mut samples, end) = if output.stretch.identity() {
            (window, output.stretch.center((index + 1) * BLOCKS))
        } else {
            output.stretch.part(&window, index * BLOCKS, BLOCKS, center)
        };
        let start = index * output.piece();
        samples.truncate(output.stretch.length(output.resampled) - start);
        if let Source::Spoken(spoken) = &self.source {
            let player = (output.rate, output.stretch.speed());
            if !spoken.music(&mut samples, start, player, output.resampler.as_ref()) {
                return Ok(None);
            }
            let gain = decibels(GAIN_DB) as f32;
            samples.iter_mut().for_each(|sample| *sample *= gain);
        }
        let Some(output) = &mut self.output else { return Ok(None) };
        if output.pieces.get(&(index + 1)).is_some_and(|&(next, _)| next != end) {
            output.pieces.remove(&(index + 1));
        }
        output.pieces.insert(index, (center, end));
        Ok(Some(Piece { index: index as u32, start: start as u32, samples }))
    }

    /// The pieces that are made and that the player keeps, by their index.
    pub fn pieces(&self) -> Vec<u32> {
        let pieces = self.output.iter().flat_map(|output| output.pieces.keys());
        pieces.map(|&index| index as u32).collect()
    }
}

impl Files {
    /// Decodes the loaded parts of the samples of the video from `from` to `to`, and drops the samples before them.
    fn read(
        &mut self,
        loader: &Loader,
        starts: &[usize],
        from: isize,
        to: isize,
    ) -> Result<(), String> {
        let start =
            |file: u32, first: u32| starts[file as usize] as isize + sample(first as usize / BYTES);
        self.readers.retain(|&file, reader| {
            reader.parts.retain(|&first, own| start(file, first) + own.len() as isize >= from);
            !reader.parts.is_empty()
        });
        let mut before: Option<(&Part, &[u8])> = None;
        for (part, bytes) in loader.sound() {
            let own = start(part.file, part.first);
            // The last packet has silence after the sound.
            let sound = starts[part.file as usize] + self.sounds[part.file as usize];
            let end = (own + (bytes.len() / BYTES * PACKET) as isize).min(sound as isize);
            let last = before.replace((part, bytes));
            if own >= to || end <= from {
                continue;
            }
            let reader = match self.readers.entry(part.file) {
                Entry::Occupied(entry) => entry.into_mut(),
                Entry::Vacant(entry) => entry.insert(Reader::new()?),
            };
            if reader.parts.contains_key(&part.first) {
                continue;
            }
            if reader.next != part.first {
                *reader = Reader::new()?;
                if part.first > 0 {
                    let warm =
                        last.filter(|(one, _)| (one.file, one.after) == (part.file, part.first));
                    let (_, warm) = warm.ok_or("the sound before a part is not loaded")?;
                    reader.decoder.decode(warm)?;
                }
            }
            reader.parts.insert(part.first, reader.decoder.decode(bytes)?);
            reader.next = part.after;
        }
        Ok(())
    }

    /// The samples of the video from `from` to `to`, from the parts that [`Files::read`] decoded: the sum of the files
    /// there. It is 0 out of the video.
    fn joined(&self, starts: &[usize], length: usize, from: isize, to: isize) -> Vec<f32> {
        let mut out = vec![0.0; (to - from) as usize];
        for (&file, reader) in &self.readers {
            let file = file as usize;
            let begin = starts[file] as isize;
            let stop = (begin + self.sounds[file] as isize).min(length as isize).min(to);
            for (&first, own) in &reader.parts {
                let start = begin + sample(first as usize / BYTES);
                let (first, end) =
                    (start.max(begin).max(from), (start + own.len() as isize).min(stop));
                if first >= end {
                    continue;
                }
                let own = &own[(first - start) as usize..(end - start) as usize];
                for (sum, sample) in out[(first - from) as usize..].iter_mut().zip(own) {
                    *sum += sample;
                }
            }
        }
        out
    }
}

impl Reader {
    /// The reader at the start of a file.
    fn new() -> Result<Reader, String> {
        Ok(Reader { decoder: Decoder::new()?, next: 0, parts: BTreeMap::new() })
    }
}

/// The sample of its sound where packet `packet` starts. The first packet starts before the sound.
fn sample(packet: usize) -> isize {
    (packet * PACKET) as isize - LEAD as isize
}

/// The second of the video of its sample `sample`.
fn second(sample: usize) -> f64 {
    CLOCK.seconds(sample as i64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::loader::Request;
    use aula_sound::mix::{Part, join};
    use aula_sound::opus::encode;
    use aula_sound::stretch::stretch;

    /// A chapter of 25 s with a tail, a short title card before it, and a chapter after it: the files, and their places.
    fn video() -> (Vec<Vec<u8>>, Vec<Chapter>) {
        let chapters = [(100_000, 96_000), (1_200_000, 96_000), (600_001, 0)];
        let chapters = chapters.map(|(samples, tail)| Chapter { samples, tail }).to_vec();
        let mut seed = 7u32;
        let mut noise = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) as f32 / 65_536.0 - 0.5
        };
        let files = chapters.iter().map(|chapter| {
            let wave = |n: u32| (n as f32 / 9.0).sin() * 0.4 + noise() * 0.1;
            encode(&(0..chapter.samples + chapter.tail).map(wave).collect::<Vec<_>>()).unwrap()
        });
        (files.collect(), chapters)
    }

    /// The sound of the files at one time, at `rate` and `speed`.
    fn whole(files: &[Vec<u8>], chapters: &[Chapter], rate: u32, speed: f64) -> Vec<f32> {
        let decode = |(file, chapter): (&Vec<u8>, &Chapter)| {
            let samples = Decoder::new().unwrap().decode(file).unwrap();
            samples[LEAD..][..(chapter.samples + chapter.tail) as usize].to_vec()
        };
        let files: Vec<Vec<f32>> = files.iter().zip(chapters).map(decode).collect();
        let parts = files.iter().zip(chapters);
        let parts: Vec<Part> =
            parts.map(|(samples, chapter)| Part { samples, length: chapter.samples }).collect();
        let mut sound = join(&parts);
        if f64::from(rate) != SAMPLE_RATE {
            let resampler = Resampler::new(SAMPLE_RATE as u32, rate).unwrap();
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
            assert!(plan.stop.is_empty());
            for request in &plan.start {
                assert!(answer(files, request).len() <= 120_000);
                for bytes in answer(files, request).chunks(size) {
                    sound.put(request.id, bytes).unwrap();
                    while let Some(piece) = sound.make().unwrap() {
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
        for (rate, speed) in [(48_000, 1.0), (24_000, 1.0), (44_100, 1.25), (48_000, 2.0)] {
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
    fn a_short_last_piece_is_the_end_of_the_sound() {
        for rate in [24_000, 44_100, 48_000] {
            for speed in [1.25, 1.5, 1.75, 2.0] {
                let piece = Stretch::new(rate, speed).unwrap().span(BLOCKS);
                // The samples of the video in one piece.
                let own = piece as f64 * speed * SAMPLE_RATE / f64::from(rate);
                // How often the stretch places the first frame of the last piece after the end of the sound.
                let mut after = 0;
                for (last, period) in [2, 40, 100]
                    .into_iter()
                    .flat_map(|last| [302.0, 668.0, 682.0].map(|period| (last, period)))
                {
                    let samples = (2.0 * own).ceil() as u32 + last;
                    let wave = |n: u32| (n as f32 * std::f32::consts::TAU / period).sin() * 0.4;
                    let files = [encode(&(0..samples).map(wave).collect::<Vec<_>>()).unwrap()];
                    let chapters = [Chapter { samples, tail: 0 }];
                    let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
                    sound.speed(speed).unwrap();
                    sound.rate(rate).unwrap();
                    let mut out = BTreeMap::new();
                    load(&mut sound, &files, 9001, &mut out);
                    let output = sound.output.as_ref().unwrap();
                    assert_eq!(output.count(), 3);
                    after += usize::from(output.reads(2).0 > output.resampled as isize);
                    let made: Vec<f32> =
                        out.into_values().flat_map(|piece| piece.samples).collect();
                    let whole = whole(&files, &chapters, rate, speed);
                    assert!(made == whole, "{rate} {speed} {last} {period}");
                }
                // Below 1.75×, a frame cannot start there.
                assert_eq!(after > 0, speed >= 1.75, "{rate} at {speed}");
            }
        }
    }

    #[test]
    fn a_seek_asks_for_the_sound_there_first_and_stops_the_old_requests() {
        let chapters = [(48_000 * 300, 96_000), (48_000 * 100, 0)];
        let chapters = chapters.map(|(samples, tail)| Chapter { samples, tail });
        let files =
            chapters.map(|one| encode(&vec![0.0; (one.samples + one.tail) as usize]).unwrap());
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        let mut out = BTreeMap::new();
        /// The file and the seconds of each request.
        fn places(plan: &Plan) -> Vec<(u32, f64, f64)> {
            let second = |byte: u32| f64::from(byte) / 12_000.0;
            let place = |one: &Request| (one.file, second(one.first), second(one.last + 1));
            plan.start.iter().map(place).collect()
        }
        // Before the player has a rate, the sound loads.
        let first = sound.plan();
        assert_eq!(places(&first), [(0, 0.0, 10.0), (0, 10.0, 20.0)]);
        assert_eq!(sound.plan(), Plan::default());
        sound.rate(48_000).unwrap();
        // The first 2 seconds play before the end of the first answer.
        sound.put(first.start[0].id, &answer(&files, &first.start[0])[..27_000]).unwrap();
        while sound.make().unwrap().is_some() {}
        assert!(sound.pieces().len() as f64 * 0.24 > 2.0);
        assert_eq!(sound.plan(), Plan::default());
        // A seek: the requests of the old place stop. The decoder also reads the part before the place.
        sound.place(250.6);
        let seek = sound.plan();
        assert_eq!(seek.stop.len(), 2);
        assert_eq!(places(&seek)[0], (0, 250.2, 260.2));
        // Late bytes of a request that stopped are nothing.
        sound.put(first.start[1].id, &[0; 10]).unwrap();
        assert!(sound.put(seek.start[0].id, &[0; 120_002]).is_err());

        // The end of a chapter has the next one in its 60 seconds, and the kept part needs no request.
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        sound.rate(48_000).unwrap();
        sound.place(280.0);
        assert!(
            load(&mut sound, &files, 120_000, &mut out).iter().any(|request| request.file == 1)
        );
        sound.place(300.0);
        load(&mut sound, &files, 120_000, &mut out);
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
        load(&mut sound, &files, 120_000, &mut out);
        sound.place(0.0);
        load(&mut sound, &files, 120_000, &mut out);
        let made: Vec<f32> = out.values().flat_map(|piece| piece.samples.clone()).collect();
        assert!(near(&made, &whole(&files, &chapters, 48_000, 1.5)));
    }

    /// True when the sounds have the same length and each sample differs by at most 0.001: a decoder that starts in the
    /// middle of a file.
    fn near(a: &[f32], b: &[f32]) -> bool {
        let worst = a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        a.len() == b.len() && worst <= 0.001
    }

    #[test]
    fn a_jump_gives_the_samples_of_the_sound_from_its_start() {
        let (files, chapters) = video();
        let whole = whole(&files, &chapters, 48_000, 1.0);
        for at in [0.1, 2.0833, 2.2, 3.9, 12.345, 27.0, 27.0834, 29.05, 39.0] {
            let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
            sound.rate(48_000).unwrap();
            sound.place(at);
            let mut out = BTreeMap::new();
            load(&mut sound, &files, 9001, &mut out);
            let first = out.values().next().unwrap().start as usize;
            assert!(first as f64 <= at * SAMPLE_RATE && first as f64 > (at - 0.5) * SAMPLE_RATE);
            let made: Vec<f32> = out.values().flat_map(|piece| piece.samples.clone()).collect();
            assert!(near(&made, &whole[first..]), "at {at}");
        }
    }

    #[test]
    fn the_music_goes_on_over_the_end_of_a_chapter_with_no_gap_and_no_step() {
        // One sound: it fades out in the tail of the first chapter, and fades in at the start of the next one.
        let (length, tail) = (200_001, 96_000);
        let wave = |n: u32| (n as f32 / 18.0).sin() * 0.3 + (n as f32 / 62.0).sin() * 0.2;
        let fade = |n: u32| (n as f32 / tail as f32).min(1.0);
        let first = |n: u32| wave(n) * (1.0 - fade(n.saturating_sub(length)));
        let next = |n: u32| wave(length + n) * fade(n);
        let files = [
            encode(&(0..length + tail).map(first).collect::<Vec<_>>()).unwrap(),
            encode(&(0..length).map(next).collect::<Vec<_>>()).unwrap(),
        ];
        let chapters = [tail, 0].map(|tail| Chapter { samples: length, tail });
        let mut sound = SavedVideo::new(&chapters, &[]).unwrap();
        sound.rate(48_000).unwrap();
        let mut out = BTreeMap::new();
        load(&mut sound, &files, 9001, &mut out);
        let made: Vec<f32> = out.values().flat_map(|piece| piece.samples.clone()).collect();
        assert_eq!(made.len(), 2 * length as usize);
        let differs = (0..).zip(&made).map(|(n, sample)| (sample - wave(n)).abs());
        let differs: Vec<f32> = differs.collect();
        let worst = |part: &[f32]| part.iter().copied().fold(0.0, f32::max);
        let (before, after) = differs.split_at(length as usize - 2000);
        // A gap or a step at the end of the chapter or in the tail is far over the error of the codec.
        // The tail is the sum of two coded sounds, so its error can be a little larger.
        assert!(worst(&after[..tail as usize + 4000]) < 0.03);
        assert!(worst(before) < 0.03);
    }

    #[test]
    fn a_scene_and_its_pictures_come_before_the_sound_and_a_shared_picture_comes_one_time() {
        let chapters = [30, 50, 100].map(|seconds| Chapter { samples: 48_000 * seconds, tail: 0 });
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
        // The scene and the picture of the position, 30 seconds of sound and its last packet, then the next chapter: its
        // scene is first.
        assert_eq!(load(&mut video), [3, 6, 0, 0, 0, 0, 4, 1, 1, 1, 1]);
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
