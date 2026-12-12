//! The `music` interface: the music bed (crates/aula-engine/src/music.rs) as a resource. This file
//! only converts types; the engine has all the logic.

use aula_engine::mix::{self, ChapterMix, Part, Sound};
use aula_engine::music::{Bed, Chapter, Mix, Span, SpanKind, Stem};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{
    BedMix, ChapterMix as ChapterMixHandle, Guest, GuestChapterMix, GuestMusicBed, MixPart,
    MixSound, MusicBed, MusicChapter, MusicSpanKind, MusicStem,
};
use crate::{Component, run};

/// A loaded bed.
pub(crate) struct MusicBedRes(Bed);

/// The mixer of one chapter.
pub(crate) struct ChapterMixRes(ChapterMix);

fn fail(message: String) -> Diagnostic {
    crate::convert::err_code(message, None, "music-error")
}

impl Guest for Component {
    type MusicBed = MusicBedRes;
    type ChapterMix = ChapterMixRes;

    fn pick(seed: String, takes: Vec<u32>) -> Vec<u32> {
        aula_engine::music::pick(&seed, &takes)
    }

    fn join(parts: Vec<MixPart>) -> Vec<f32> {
        let parts: Vec<Part> =
            parts.iter().map(|p| Part { samples: &p.samples, length: p.length }).collect();
        mix::join(&parts)
    }
}

/// The engine's timeline of a chapter.
fn chapter_of(chapter: MusicChapter) -> Chapter {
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
    Chapter {
        sample_rate: chapter.sample_rate,
        length: chapter.length,
        index: chapter.index,
        count: chapter.count,
        spans,
    }
}

impl GuestChapterMix for ChapterMixRes {
    fn silent(length: u32, rate: u32) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let mix = ChapterMix::silent(length, rate).map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix)))
        })
    }

    fn mix(&self, sounds: Vec<MixSound>, speed: f64) -> Result<Vec<f32>, Diagnostic> {
        run(|| {
            let sounds: Vec<Sound> =
                sounds.iter().map(|s| Sound { at: s.at, samples: &s.samples }).collect();
            self.0.mix(&sounds, speed).map_err(fail)
        })
    }

    fn start(&self, sounds: Vec<MixSound>, speed: f64) -> Result<(), Diagnostic> {
        run(|| {
            let sounds: Vec<Sound> =
                sounds.iter().map(|s| Sound { at: s.at, samples: &s.samples }).collect();
            self.0.start(&sounds, speed).map_err(fail)
        })
    }

    fn step(&self, samples: u32) -> Result<u32, Diagnostic> {
        run(|| self.0.step(samples as usize).map(|n| n as u32).map_err(fail))
    }

    fn finish(&self) -> Result<Vec<f32>, Diagnostic> {
        run(|| self.0.finish().map_err(fail))
    }
}

impl GuestMusicBed for MusicBedRes {
    fn load(stems: Vec<MusicStem>, sample_rate: f64, mix: BedMix) -> Result<MusicBed, Diagnostic> {
        run(|| {
            let stems = stems
                .into_iter()
                .map(|s| Stem {
                    samples: s.samples,
                    gain_db: s.gain_db,
                    duck_db: s.duck_db,
                    enter: s.enter,
                })
                .collect();
            let mix = Mix {
                level: mix.level_db,
                hold: mix.hold_seconds,
                duck_lead: mix.duck_lead_seconds,
                release_delay: mix.release_delay_seconds,
                duck_release: mix.duck_release_seconds,
                card_duck: mix.card_duck_db,
            };
            let bed = Bed::new(stems, sample_rate, mix).map_err(fail)?;
            Ok(MusicBed::new(MusicBedRes(bed)))
        })
    }

    fn chapter(&self, chapter: MusicChapter) -> Result<Vec<f32>, Diagnostic> {
        run(|| self.0.chapter(&chapter_of(chapter)).map_err(fail))
    }

    fn mixer(&self, chapter: MusicChapter, rate: u32) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let mix = ChapterMix::new(&self.0, &chapter_of(chapter), rate).map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix)))
        })
    }
}
