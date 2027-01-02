//! The timeline of a chapter and of a video, on the one [`Clock`]: where each speech, each clip
//! and each chapter is, in audio samples and in frames. The export, the player, the transcript,
//! the SRT and the captions all read it, so no caller adds a wait or a chapter length.

use serde::{Deserialize, Serialize};

use crate::clock::{Clock, FPS};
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

/// The place of one cue in its chapter: from sample `at`, `samples` long (its
/// speech with the waits inside it), in pieces. A cue with no speech has no piece.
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
pub struct ChapterClip {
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
    clips: Vec<ChapterClip>,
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
    /// The narration on the clock of the picture: later by each wait before it.
    pub narration: Narration,
    /// The place of the speech of each cue.
    pub cues: Vec<CuePlace>,
    /// The clips, in order.
    pub clips: Vec<ChapterClip>,
    /// The frame where each move started, in order.
    pub moves: Vec<i64>,
    /// The spans in which the light or the focus of the camera is on, in order: the first sample of the chapter, and the sample
    /// after the last one.
    pub lights: Vec<(i64, i64)>,
}

/// The timeline of a drawn chapter with its scene, its stills and its paragraphs.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneTimeline {
    /// Its narration, its waits, its moves and its clips.
    #[serde(flatten)]
    pub chapter: ChapterTimeline,
    /// The width of the frame of the scene in pixels.
    pub width: u32,
    /// The height of the frame of the scene in pixels.
    pub height: u32,
    /// The frame of the scene that shows its card.
    pub card_frame: u32,
    /// Its stills, in the order of their frames.
    pub stills: Vec<Still>,
    /// Its paragraphs.
    pub paragraphs: Vec<ParagraphView>,
}

/// One still of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
pub struct Still {
    /// Its name.
    pub name: String,
    /// The paragraph that it shows (1 is the first one), or 0 for the heading.
    pub cue: u32,
    /// The note of its move or its clip.
    pub note: String,
    /// The frame of the scene.
    pub frame: u32,
    /// The clip that it shows.
    pub embed: Option<StillEmbed>,
}

/// The clip of a still.
#[derive(Clone, Debug, Deserialize)]
pub struct StillEmbed {
    /// Its file, as written.
    pub path: String,
    /// The picture of a sound.
    pub image: Option<String>,
    /// Its kind.
    pub kind: EmbedKind,
    /// Its length (`2.0 s`).
    pub length: String,
}

/// A paragraph of a drawn chapter.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParagraphView {
    /// The frame that shows its complete picture.
    pub still: u32,
    /// Its first frame, and the one after its last.
    pub window: (u32, u32),
    /// The text of its picture.
    pub alt: String,
    /// Whether it has an `embed`.
    pub has_embed: bool,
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
    /// the frame of the next start.
    pub frames: Vec<i64>,
    /// The speech of each cue: from its first to its last sample, the waits inside it included.
    pub cues: Vec<(Time, Time)>,
    /// The clips.
    pub clips: Vec<VideoClip>,
}

/// The timeline of a video.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoTimeline {
    /// The clock of the video: the rate of its first chapter, at the fps of the video.
    pub clock: Clock,
    /// Where the video ends.
    pub end: Time,
    /// Its chapters.
    pub chapters: Vec<VideoChapter>,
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

/// The timeline of a video of `chapters` at `fps` video frames a second, at the rate of the first chapter. A chapter starts at
/// the sum of the samples before it. Chapter `i` has the video frames from the frame of its start to the frame of the next start.
pub fn video(chapters: &[ChapterTimeline], fps: f64) -> VideoTimeline {
    let clock = Clock { rate: chapters.first().map_or(1.0, |chapter| chapter.clock.rate), fps };
    let time = |sample: i64| Time::at(&clock, sample);
    let lengths = chapters.iter().map(|chapter| clock.of(&chapter.clock, chapter.samples));
    let spans = spans(&clock, lengths);
    let one = |(chapter, &(start, end)): (&ChapterTimeline, &(Time, Time))| {
        let span =
            |at: i64, samples: i64| (time(start.sample + at), time(start.sample + at + samples));
        let clip = |clip: &ChapterClip| {
            let (start, end) = span(clip.at, clip.samples);
            VideoClip {
                path: clip.path.clone(),
                image: clip.image.clone(),
                kind: clip.kind,
                start,
                end,
            }
        };
        VideoChapter {
            start,
            end,
            frames: scene_frames(&clock, start, end, chapter.frames),
            cues: chapter.cues.iter().map(|cue| span(cue.at, cue.samples)).collect(),
            clips: chapter.clips.iter().map(clip).collect(),
        }
    };
    let made = chapters.iter().zip(&spans).map(one).collect();
    VideoTimeline { clock, end: spans.last().map_or(time(0), |span| span.1), chapters: made }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawn(rate: f64, samples: i64, frames: i64) -> ChapterTimeline {
        ChapterTimeline {
            clock: Clock { rate, fps: FPS },
            samples,
            frames,
            narration: Narration { sample_rate: rate, end: samples, cues: vec![] },
            cues: vec![],
            clips: vec![],
            moves: vec![],
            lights: vec![],
        }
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
    fn at_30_fps_each_video_frame_is_every_second_scene_frame() {
        let v = video(&[drawn(24_000.0, 48_000, 120)], 30.0);
        assert_eq!(v.chapters[0].frames, (0..60).map(|k| 2 * k).collect::<Vec<_>>());
    }
}
