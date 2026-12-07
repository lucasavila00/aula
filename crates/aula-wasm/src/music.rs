//! The `music` interface: the music bed (crates/aula-engine/src/music.rs) as a resource. This file
//! only converts types; the engine has all the logic.

use aula_engine::music::{Bed, Chapter, Span, SpanKind, Stem};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{
    Guest, GuestMusicBed, MusicBed, MusicChapter, MusicSpanKind, MusicStem,
};
use crate::{Component, run};

/// A loaded bed.
pub(crate) struct MusicBedRes(Bed);

fn fail(message: String) -> Diagnostic {
    crate::convert::err_code(message, None, "music-error")
}

impl Guest for Component {
    type MusicBed = MusicBedRes;

    fn pick(seed: String, takes: Vec<u32>) -> Vec<u32> {
        aula_engine::music::pick(&seed, &takes)
    }

    fn fade_in() -> f64 {
        aula_engine::music::FADE_IN
    }
}

impl GuestMusicBed for MusicBedRes {
    fn load(stems: Vec<MusicStem>, sample_rate: f64) -> Result<MusicBed, Diagnostic> {
        run(|| {
            let stems = stems
                .into_iter()
                .map(|s| Stem { samples: s.samples, gain_db: s.gain_db })
                .collect();
            let bed = Bed::new(stems, sample_rate).map_err(fail)?;
            Ok(MusicBed::new(MusicBedRes(bed)))
        })
    }

    fn chapter(&self, chapter: MusicChapter) -> Result<Vec<f32>, Diagnostic> {
        run(|| {
            let spans = chapter
                .spans
                .into_iter()
                .map(|s| Span {
                    start: s.start,
                    end: s.end,
                    kind: match s.kind {
                        MusicSpanKind::Card => SpanKind::Card,
                        MusicSpanKind::Speech => SpanKind::Speech,
                    },
                })
                .collect();
            let chapter = Chapter {
                sample_rate: chapter.sample_rate,
                length: chapter.length,
                first: chapter.first,
                last: chapter.last,
                spans,
            };
            self.0.chapter(&chapter).map_err(fail)
        })
    }
}
