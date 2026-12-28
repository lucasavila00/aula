//! The timeline of a chapter and of a video, on the one [`Clock`]: where each speech, each clip
//! and each chapter is, in audio samples and in frames. The export, the player, the transcript,
//! the SRT and the captions all read it, so no caller adds a wait or a chapter length.

use serde::{Deserialize, Serialize};

use crate::chapter::{Chapter, FPS};
use crate::clock::Clock;
use crate::narration::Narration;
use crate::text::EmbedKind;

/// A piece of the speech of a cue: `samples` samples from sample `from` of the speech go at
/// sample `at` of the chapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Piece {
    /// The first sample of the piece in the speech.
    pub from: i64,
    /// The sample of the chapter where it goes.
    pub at: i64,
    /// Its samples.
    pub samples: i64,
}

/// The place of the speech of one cue in its chapter: from sample `at`, `samples` long (its
/// speech with the waits inside it), in pieces.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CuePlace {
    /// The sample of the chapter where the speech starts.
    pub at: i64,
    /// The samples from its first to its last sample, the waits inside it included.
    pub samples: i64,
    /// The pieces of its speech, in order.
    pub pieces: Vec<Piece>,
}

/// A clip that plays in a chapter.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Clip {
    /// The path of the file, as the `embed` item has it.
    pub path: String,
    /// The path of its picture, for a sound.
    pub image: Option<String>,
    /// A video, or a sound.
    pub kind: EmbedKind,
    /// The sample of the chapter where it starts.
    pub at: i64,
    /// The samples that it covers.
    pub samples: i64,
    /// The frame of the chapter where it starts.
    pub frame: i64,
    /// The frames that it covers: its length rounded up to a frame.
    pub frames: i64,
    /// The seconds of these frames.
    pub seconds: f64,
}

/// A `drawn-timeline` of the WIT interface as JSON.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Drawn {
    sample_rate: f64,
    samples: i64,
    frames: i64,
    narration: Narration,
    cues: Vec<CuePlace>,
    clips: Vec<Clip>,
    moves: Vec<i64>,
    lights: Vec<(i64, i64)>,
}

impl From<Drawn> for ChapterTimeline {
    fn from(drawn: Drawn) -> Self {
        let Drawn { sample_rate, samples, frames, narration, cues, clips, moves, lights } = drawn;
        let clock = Clock { rate: sample_rate, fps: FPS };
        Self { clock, samples, frames, narration, cues, clips, moves, lights }
    }
}

/// The timeline of a drawn chapter.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(from = "Drawn")]
pub struct ChapterTimeline {
    /// The clock of the chapter: the rate of its narration and the fps of its scene.
    pub clock: Clock,
    /// The samples of the chapter: the narration and every wait, rounded up to a whole frame of
    /// each frame rate of the export.
    pub samples: i64,
    /// The frames of its scene.
    pub frames: i64,
    /// The narration on the clock of the picture ([`Narration::delayed`]).
    pub narration: Narration,
    /// The place of the speech of each cue.
    pub cues: Vec<CuePlace>,
    /// The clips, in order.
    pub clips: Vec<Clip>,
    /// The frame where each move started, in order.
    pub moves: Vec<i64>,
    /// The spans in which the light or the focus of the camera is on, in order: the first sample of the chapter, and the sample
    /// after the last one.
    pub lights: Vec<(i64, i64)>,
}

/// The place of each cue of `narration` (before the waits) with the waits `waits` (`(sample,
/// samples)`). A wait at the first sample of a speech is before it; a wait at or after its end is
/// after it.
fn places(narration: &Narration, waits: &[(i64, i64)]) -> Vec<CuePlace> {
    let mut waits = waits.to_vec();
    waits.sort_by_key(|w| w.0);
    narration
        .cues
        .iter()
        .map(|cue| {
            let (start, end) = (cue.speech_start_frame, cue.end_frame);
            let before: i64 = waits.iter().filter(|w| w.0 <= start).map(|w| w.1).sum();
            let at = start + before;
            let mut pieces = vec![];
            let (mut from, mut to) = (0, at);
            for &(sample, samples) in waits.iter().filter(|w| w.0 > start && w.0 < end) {
                let cut = sample - start;
                pieces.push(Piece { from, at: to, samples: cut - from });
                to += cut - from + samples;
                from = cut;
            }
            pieces.push(Piece { from, at: to, samples: end - start - from });
            let last = pieces.last().map_or(at, |p| p.at + p.samples);
            CuePlace { at, samples: last - at, pieces }
        })
        .collect()
}

/// The least frame rate of `aula export`: a frame of 30 fps is two frames of 60 fps.
const LEAST_FPS: f64 = 30.0;

/// `samples` rounded up to a whole frame of each frame rate of the export. Each chapter of a video
/// then starts on a frame, so the length of a chapter does not change the frames of the next one.
fn whole(samples: i64, rate: f64) -> i64 {
    let clock = Clock { rate, fps: LEAST_FPS };
    clock.sample(clock.cover(clock.seconds(samples)))
}

impl Chapter {
    /// The timeline of the chapter (the render pass, after [`Chapter::finish`]).
    pub fn timeline(&self) -> ChapterTimeline {
        let waits = self.waits();
        let clock = self.clock;
        ChapterTimeline {
            clock,
            samples: whole(
                self.narration.end_frame + waits.iter().map(|w| w.1).sum::<i64>(),
                clock.rate,
            ),
            frames: self.frames_drawn() as i64,
            narration: self.narration.delayed(&waits),
            cues: places(&self.narration, &waits),
            clips: self
                .played()
                .iter()
                .map(|p| Clip {
                    path: p.path.clone(),
                    image: p.image.clone(),
                    kind: p.kind,
                    at: p.start,
                    samples: clock.sample(p.frames),
                    frame: clock.frame(p.start),
                    frames: p.frames,
                    seconds: clock.frame_seconds(p.frames),
                })
                .collect(),
            moves: self.starts.clone(),
            lights: self
                .lights
                .iter()
                .map(|lit| (clock.sample(lit.start), clock.sample(lit.end)))
                .collect(),
        }
    }
}

/// The sound of each spoken cue of a chapter with the places `places`: its sample in the chapter,
/// and its speech (`speeches[i]` of cue `i`; none: not spoken) with silence for each wait inside
/// it. An error when a speech does not have the samples of its place.
pub fn sounds(
    places: &[CuePlace],
    speeches: &[Option<&[f32]>],
) -> Result<Vec<(i64, Vec<f32>)>, String> {
    let mut out = vec![];
    for (i, (place, speech)) in places.iter().zip(speeches).enumerate() {
        let Some(speech) = speech else { continue };
        let length: i64 = place.pieces.iter().map(|p| p.samples).sum();
        if speech.len() as i64 != length {
            return Err(format!(
                "the speech of cue {i} has {} samples, and its place {length}",
                speech.len()
            ));
        }
        let mut samples = vec![0.0; place.samples as usize];
        for p in &place.pieces {
            let (from, to) = (p.from as usize, (p.at - place.at) as usize);
            samples[to..to + p.samples as usize]
                .copy_from_slice(&speech[from..from + p.samples as usize]);
        }
        out.push((place.at, samples));
    }
    Ok(out)
}

/// A chapter of a video: drawn, or its estimate from the script.
#[derive(Clone, Debug)]
pub enum Timed {
    /// A drawn chapter.
    Drawn(ChapterTimeline),
    /// The narration estimate of a chapter that is not drawn: it has no frames.
    Estimate(Narration),
}

/// A time of the video: its sample at the rate of the video, and its seconds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Time {
    /// The sample at the rate of the video.
    pub sample: i64,
    /// The seconds.
    pub seconds: f64,
}

impl Time {
    /// The time of `sample` on `clock`.
    pub fn at(clock: &Clock, sample: i64) -> Time {
        Time { sample, seconds: clock.seconds(sample) }
    }
}

/// Where each chapter of a video starts and ends on `clock`, from the samples of each one: a chapter starts at the sum of
/// the samples before it.
pub fn spans(clock: &Clock, lengths: impl IntoIterator<Item = i64>) -> Vec<(Time, Time)> {
    let mut start = Time::at(clock, 0);
    let span = |length| {
        let end = Time::at(clock, start.sample + length);
        (std::mem::replace(&mut start, end), end)
    };
    lengths.into_iter().map(span).collect()
}

/// A clip in the video.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoClip {
    /// The path of the file, as the `embed` item has it.
    pub path: String,
    /// The path of its picture, for a sound.
    pub image: Option<String>,
    /// A video, or a sound.
    pub kind: EmbedKind,
    /// Where it starts.
    pub start: Time,
    /// Where it ends: its frames rounded up.
    pub end: Time,
}

/// One chapter of the video timeline.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoChapter {
    /// Where it starts: the sum of the samples before it.
    pub start: Time,
    /// Where it ends: the start of the next chapter.
    pub end: Time,
    /// The frame of the scene for each video frame of the chapter: from the frame of its start to
    /// the frame of the next start. Empty for an estimate.
    pub frames: Vec<i64>,
    /// The speech of each cue: from its first to its last sample, the waits inside it included.
    pub cues: Vec<(Time, Time)>,
    /// The clips.
    pub clips: Vec<VideoClip>,
}

/// The timeline of a video.
#[derive(Clone, Debug, PartialEq)]
pub struct Video {
    /// The clock of the video: the rate of its first drawn chapter (or of the estimate when none
    /// is drawn), at the fps of the video.
    pub clock: Clock,
    /// Where the video ends.
    pub end: Time,
    /// Its chapters.
    pub chapters: Vec<VideoChapter>,
}

impl Timed {
    /// The narration of the chapter on the clock of its picture.
    pub fn narration(&self) -> &Narration {
        match self {
            Timed::Drawn(t) => &t.narration,
            Timed::Estimate(n) => n,
        }
    }
}

/// The frame of the scene of a chapter for each video frame from the frame of `start` to the frame of `end`, on `clock`, the
/// clock of the video. The scene has `count` frames, at [`FPS`].
pub fn scene_frames(clock: &Clock, start: Time, end: Time, count: i64) -> Vec<i64> {
    let scene = Clock { rate: clock.rate, fps: FPS };
    let last = (count - 1).max(0);
    (clock.frame(start.sample)..clock.frame(end.sample))
        .map(|v| scene.frame(clock.sample(v) - start.sample).clamp(0, last))
        .collect()
}

impl VideoChapter {
    /// The video frame of the chapter that shows the sample of `time`, an index of `frames`. `clock` is the clock of the
    /// video.
    pub fn frame(&self, clock: &Clock, time: Time) -> u32 {
        let frame = clock.frame(time.sample) - clock.frame(self.start.sample);
        frame.clamp(0, self.frames.len() as i64) as u32
    }
}

/// The timeline of a video of `chapters` at `fps` video frames a second. A chapter starts at the
/// sum of the samples before it; an estimate is converted to the rate of the video. Chapter `i`
/// has the video frames from the frame of its start to the frame of the next start.
pub fn video(chapters: &[Timed], fps: f64) -> Video {
    let rate = chapters
        .iter()
        .find_map(|c| match c {
            Timed::Drawn(t) => Some(t.clock.rate),
            Timed::Estimate(_) => None,
        })
        .or_else(|| chapters.first().map(|c| c.narration().sample_rate))
        .unwrap_or(1.0);
    let clock = Clock { rate, fps };
    let time = |sample: i64| Time::at(&clock, sample);
    let own = |chapter: &Timed| match chapter {
        Timed::Drawn(t) => t.clock,
        Timed::Estimate(n) => Clock { rate: n.sample_rate, fps: FPS },
    };
    let lengths = chapters.iter().map(|chapter| match chapter {
        Timed::Drawn(t) => clock.of(&own(chapter), t.samples),
        // As a drawn chapter: a narration with the real times then has the same length before the drawing.
        Timed::Estimate(n) => whole(clock.of(&own(chapter), n.end_frame), clock.rate),
    });
    let spans = spans(&clock, lengths);
    let mut out = vec![];
    for (chapter, &(from, to)) in chapters.iter().zip(&spans) {
        let own = own(chapter);
        let start = from.sample;
        let (frames, cues, clips) = match chapter {
            Timed::Drawn(t) => {
                let frames = scene_frames(&clock, from, to, t.frames);
                let cues = t
                    .cues
                    .iter()
                    .map(|c| (time(start + c.at), time(start + c.at + c.samples)))
                    .collect();
                let clips = t
                    .clips
                    .iter()
                    .map(|c| VideoClip {
                        path: c.path.clone(),
                        image: c.image.clone(),
                        kind: c.kind,
                        start: time(start + c.at),
                        end: time(start + c.at + c.samples),
                    })
                    .collect();
                (frames, cues, clips)
            }
            Timed::Estimate(n) => {
                let cues = n
                    .cues
                    .iter()
                    .map(|c| {
                        (
                            time(start + clock.of(&own, c.speech_start_frame)),
                            time(start + clock.of(&own, c.end_frame)),
                        )
                    })
                    .collect();
                (vec![], cues, vec![])
            }
        };
        out.push(VideoChapter { start: from, end: to, frames, cues, clips });
    }
    Video { clock, end: spans.last().map_or(time(0), |span| span.1), chapters: out }
}

/// The sample of the player's sound (at `sound_rate`, played at `speed`) where a chapter that
/// starts at sample `start` of a video at `rate` starts.
pub fn sound_start(start: i64, rate: f64, sound_rate: f64, speed: f64) -> i64 {
    let seconds = Clock { rate, fps: FPS }.seconds(start) / speed;
    Clock { rate: sound_rate, fps: FPS }.samples(seconds)
}

/// The motion stills of the scene frames `from..to` of a chapter: one each half second, at the
/// first frame of that half second, with its second.
pub fn motion_frames(from: i64, to: i64) -> Vec<(i64, f64)> {
    let clock = Clock { rate: 2.0, fps: FPS };
    (0..)
        .map(|k| (clock.frame(k), clock.seconds(k)))
        .skip_while(|&(f, _)| f < from)
        .take_while(|&(f, _)| f < to)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::narration::Cue;

    fn cue(start: i64, end: i64) -> Cue {
        Cue {
            text: "A b.".into(),
            start_frame: start,
            speech_start_frame: start,
            end_frame: end,
            words: vec![],
            spoken: None,
            sentences: vec![],
        }
    }

    fn narration(rate: f64, end: i64, cues: Vec<Cue>) -> Narration {
        Narration { sample_rate: rate, end_frame: end, cues }
    }

    /// The samples of a mix of speeches by their pieces, in silence of `length`.
    fn mixed(places: &[CuePlace], speeches: &[Vec<f32>], length: i64) -> Vec<f32> {
        let mut out = vec![0.0; length as usize];
        for (place, speech) in places.iter().zip(speeches) {
            for p in &place.pieces {
                let from = p.from as usize;
                out[p.at as usize..(p.at + p.samples) as usize]
                    .copy_from_slice(&speech[from..from + p.samples as usize]);
            }
        }
        out
    }

    #[test]
    fn a_wait_is_before_in_or_after_a_speech() {
        let n = narration(1000.0, 100, vec![cue(10, 50), cue(60, 90)]);
        // Before the first speech, at its start, inside it, at its end, and after the last.
        let waits = [(5, 1), (10, 2), (30, 4), (50, 8), (95, 16)];
        let places = places(&n, &waits);
        assert_eq!(places[0].at, 13);
        assert_eq!(
            places[0].pieces,
            [Piece { from: 0, at: 13, samples: 20 }, Piece { from: 20, at: 37, samples: 20 }]
        );
        assert_eq!(places[0].samples, 44);
        assert_eq!(places[1].at, 60 + 1 + 2 + 4 + 8);
        for (place, c) in places.iter().zip(&n.cues) {
            let total: i64 = place.pieces.iter().map(|p| p.samples).sum();
            assert_eq!(total, c.end_frame - c.speech_start_frame);
        }
        // The mix of the speeches by their pieces is the narration with the waits.
        let speech = |c: &Cue| (c.speech_start_frame..c.end_frame).map(|s| s as f32).collect();
        let speeches: Vec<Vec<f32>> = n.cues.iter().map(speech).collect();
        let length = 100 + 31;
        let out = mixed(&places, &speeches, length);
        let delayed = n.delayed(&waits);
        assert_eq!(out[delayed.cues[1].speech_start_frame as usize], 60.0);
        assert_eq!(out[37], 30.0);
        assert_eq!(out[36], 0.0);
    }

    #[test]
    fn a_chapter_is_a_whole_number_of_frames_so_the_next_one_keeps_its_frames() {
        assert_eq!([0, 1, 800, 801].map(|n| whole(n, 24_000.0)), [0, 800, 800, 1600]);
        for fps in [30.0, 60.0] {
            let frames = |before: i64| {
                let before = drawn(24_000.0, whole(before, 24_000.0), 60);
                let chapter = drawn(24_000.0, whole(23_700, 24_000.0), 59);
                video(&[before, chapter], fps).chapters[1].frames.clone()
            };
            for before in [1, 24_399, 24_600, 25_001] {
                assert_eq!(frames(before), frames(0));
            }
        }
    }

    fn drawn(rate: f64, samples: i64, frames: i64) -> Timed {
        Timed::Drawn(ChapterTimeline {
            clock: Clock { rate, fps: FPS },
            samples,
            frames,
            narration: narration(rate, samples, vec![]),
            cues: vec![],
            clips: vec![],
            moves: vec![],
            lights: vec![],
        })
    }

    #[test]
    fn the_chapters_start_at_the_sums_and_cover_every_frame() {
        let chapters = [drawn(24_000.0, 24_200, 61), drawn(24_000.0, 48_000, 120)];
        let v = video(&chapters, 60.0);
        assert_eq!(v.chapters[1].start.sample, 24_200);
        assert_eq!(v.end.sample, 72_200);
        let frames: usize = v.chapters.iter().map(|c| c.frames.len()).sum();
        assert_eq!(frames as i64, v.clock.frame(v.end.sample));
        // Each scene frame of the first chapter, then the second from its own frame 0.
        assert_eq!(v.chapters[0].frames[..3], [0, 1, 2]);
        assert_eq!(v.chapters[1].frames[0], 0);
    }

    #[test]
    fn an_estimate_goes_to_the_rate_of_the_video() {
        let estimate = Timed::Estimate(narration(100.0, 250, vec![cue(0, 200)]));
        let v = video(&[estimate, drawn(24_000.0, 24_000, 60)], 60.0);
        assert_eq!(v.clock.rate, 24_000.0);
        assert_eq!(v.chapters[1].start.sample, 60_000);
        assert_eq!(v.chapters[1].start.seconds, 2.5);
        assert_eq!(v.chapters[0].cues[0].1.sample, 48_000);
        assert!(v.chapters[0].frames.is_empty());
    }

    #[test]
    fn a_motion_still_each_half_second() {
        assert_eq!(motion_frames(0, 61), [(0, 0.0), (30, 0.5), (60, 1.0)]);
        assert_eq!(motion_frames(31, 90), [(60, 1.0)]);
    }

    #[test]
    fn at_30_fps_each_video_frame_is_every_second_scene_frame() {
        let v = video(&[drawn(24_000.0, 48_000, 120)], 30.0);
        assert_eq!(v.chapters[0].frames, (0..60).map(|k| 2 * k).collect::<Vec<_>>());
    }
}
