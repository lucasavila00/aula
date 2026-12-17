//! The `music` interface: the music bed (crates/aula-stage/src/music.rs) as a resource. This file
//! only converts types; the engine has all the logic.

use aula_stage::mix::{self, ChapterMix, Part, Sound};
use aula_stage::music::{Bed, Chapter, Mix, Stem};
use aula_stage::timeline::{CuePlace, sounds};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{
    BedMix, ChapterMix as ChapterMixHandle, DrawnTimeline, Guest, GuestChapterMix, GuestMusicBed,
    MixPart, MusicBed, MusicStem,
};
use crate::{Component, run};

/// A loaded bed.
pub(crate) struct MusicBedRes(Bed);

/// The mixer of one chapter, and the place of the speech of each cue.
pub(crate) struct ChapterMixRes(ChapterMix, Vec<CuePlace>);

fn fail(message: String) -> Diagnostic {
    crate::convert::err_code(message, None, "music-error")
}

impl Guest for Component {
    type MusicBed = MusicBedRes;
    type ChapterMix = ChapterMixRes;

    fn pick(seed: String, takes: Vec<u32>) -> Vec<u32> {
        aula_stage::music::pick(&seed, &takes)
    }

    fn stem_samples(
        wav: Vec<u8>,
        name: String,
        sample_rate: u32,
        loop_samples: Option<u32>,
    ) -> Result<Vec<i16>, Diagnostic> {
        aula_media::stem_samples(&wav, &name, sample_rate, loop_samples).map_err(fail)
    }

    fn wav_file(samples: Vec<f32>, rate: u32) -> Vec<u8> {
        aula_media::float_wav(&samples, rate)
    }

    fn join(parts: Vec<MixPart>) -> Vec<f32> {
        let parts: Vec<Part> =
            parts.iter().map(|p| Part { samples: &p.samples, length: p.length }).collect();
        mix::join(&parts)
    }
}

/// The engine's timeline of a chapter.
fn timeline(chapter: DrawnTimeline) -> aula_stage::timeline::ChapterTimeline {
    crate::convert::timeline(chapter)
}

/// Starts the mix of `speeches` by the places of their cues.
fn started(
    res: &ChapterMixRes,
    speeches: &[Option<Vec<f32>>],
    speed: f64,
) -> Result<(), Diagnostic> {
    run(|| {
        let speeches: Vec<Option<&[f32]>> = speeches.iter().map(|s| s.as_deref()).collect();
        let owned = sounds(&res.1, &speeches).map_err(fail)?;
        let sounds: Vec<Sound> =
            owned.iter().map(|(at, samples)| Sound { at: *at as u32, samples }).collect();
        res.0.start(&sounds, speed).map_err(fail)
    })
}

impl GuestChapterMix for ChapterMixRes {
    fn silent(chapter: DrawnTimeline, rate: u32) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let t = timeline(chapter);
            let mix = ChapterMix::silent(t.samples as u32, rate).map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix, t.cues)))
        })
    }

    fn mix(&self, speeches: Vec<Option<Vec<f32>>>, speed: f64) -> Result<Vec<f32>, Diagnostic> {
        started(self, &speeches, speed)?;
        run(|| {
            self.0.step(usize::MAX).map_err(fail)?;
            self.0.finish().map_err(fail)
        })
    }

    fn start(&self, speeches: Vec<Option<Vec<f32>>>, speed: f64) -> Result<(), Diagnostic> {
        started(self, &speeches, speed)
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

    fn chapter(
        &self,
        chapter: DrawnTimeline,
        index: u32,
        count: u32,
    ) -> Result<Vec<f32>, Diagnostic> {
        run(|| self.0.chapter(&Chapter::of(&timeline(chapter), index, count)).map_err(fail))
    }

    fn mixer(
        &self,
        chapter: DrawnTimeline,
        index: u32,
        count: u32,
        rate: u32,
    ) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let t = timeline(chapter);
            let mix =
                ChapterMix::new(&self.0, &Chapter::of(&t, index, count), rate).map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix, t.cues)))
        })
    }
}
