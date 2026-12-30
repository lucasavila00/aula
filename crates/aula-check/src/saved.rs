//! The timeline of a video from the times that a build saved ([`VideoTimes`]), for `aula export` and `aula export-cloud`. It is the timeline that
//! [`captioned`](aula_narration::captions::captioned) makes of the drawn chapters.

use aula_contract::{ClipKind, ClipTimes, VideoSample, VideoTimes};
use aula_narration::captions::{Block, CaptionedVideo};
use aula_stage::music::RATE;
use aula_timing::timeline::{Time, Video, VideoChapter, VideoClip, scene_frames, spans};
use aula_timing::{Clock, EmbedKind};

/// The timeline of the video with the times `times` at `fps` video frames a second. `frames` has the number of the frames of
/// the scene of each chapter.
#[must_use]
pub fn saved_video(times: &VideoTimes, frames: &[usize], fps: u32) -> CaptionedVideo {
    let clock = Clock { rate: RATE, fps: f64::from(fps) };
    let time = |sample: VideoSample| Time::at(&clock, i64::from(sample.in_chapter(0)));
    let clip = |clip: &ClipTimes| VideoClip {
        path: clip.file.clone(),
        image: clip.image.clone(),
        kind: match clip.kind {
            ClipKind::Video => EmbedKind::Video,
            ClipKind::Sound => EmbedKind::Sound,
        },
        start: time(clip.start),
        end: time(clip.end),
    };
    let spans = spans(&clock, times.chapters.iter().map(|chapter| i64::from(chapter.samples)));
    let end = spans.last().map_or(Time::at(&clock, 0), |span| span.1);
    let (mut chapters, mut captions) = (Vec::new(), Vec::new());
    for ((saved, (start, end)), &count) in times.chapters.iter().zip(spans).zip(frames) {
        let chapter = VideoChapter {
            start,
            end,
            frames: scene_frames(&clock, start, end, count as i64),
            cues: saved.cues.iter().map(|cue| (time(cue.start), time(cue.end))).collect(),
            clips: saved.clips.iter().map(clip).collect(),
        };
        let blocks = saved.captions.iter().map(|block| Block {
            start: time(block.start),
            end: time(block.end),
            from: chapter.frame(&clock, time(block.start)),
            to: chapter.frame(&clock, time(block.end)),
            lines: block.lines.clone(),
            shape: block.shape.clone(),
            words: block.words.iter().map(|w| (w.text.clone(), w.start.map(time))).collect(),
        });
        captions.push(blocks.collect());
        chapters.push(chapter);
    }
    let video = Video { clock, end, chapters };
    CaptionedVideo { video, captions, outlines: times.outlines.clone() }
}
