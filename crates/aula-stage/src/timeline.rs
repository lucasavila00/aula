//! The timeline of a chapter that ran: the render pass knows its narration, its waits and its clips.

use aula_timing::timeline::{ChapterTimeline, Clip, places, whole};

use crate::chapter::Chapter;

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
