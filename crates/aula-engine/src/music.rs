//! The `music` interface: the music bed (crates/aula-stage/src/music.rs) as a resource. This file
//! only converts types; the engine has all the logic.

use aula_contract::VideoTimes;
use aula_stage::mix::{self, ChapterMix, Part, Sound};
use aula_stage::music::{Bed, Chapter, Ducks, Mix};
use aula_stage::sound;
use aula_stage::timeline::{CuePlace, sounds};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{
    BedMix, BedPick, ChapterMix as ChapterMixHandle, DrawnTimeline, Guest, GuestChapterMix,
    GuestMusicBed, MixPart, MixedFile, MusicBed,
};
use crate::bindings::exports::aula::engine::site::PinnedFile;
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

    fn pick_bed(track_id: String, seed: String) -> Result<BedPick, Diagnostic> {
        let track = aula_site::stems::track(&track_id)
            .ok_or_else(|| fail(format!("the music library has no track {track_id}")))?;
        let takes: Vec<u32> = track.instruments.iter().map(|i| i.takes.len() as u32).collect();
        let picks = aula_stage::music::pick(&seed, &takes);
        let mut files = Vec::with_capacity(track.instruments.len());
        let mut names = Vec::with_capacity(track.instruments.len());
        for (instrument, pick) in track.instruments.iter().zip(picks) {
            let file = instrument.takes.get(pick as usize).ok_or_else(|| {
                fail(format!("the music library has no take of {} in {track_id}", instrument.name))
            })?;
            let file = aula_site::catalog::pinned_file(file);
            files.push(PinnedFile {
                host: file.host,
                name: file.name,
                bytes: file.bytes,
                sha256: file.sha256,
            });
            names.push(format!("{}-{pick}", instrument.name));
        }
        Ok(BedPick { name: format!("{track_id}: {}", names.join(" ")), files })
    }

    fn stem_samples(wav: Vec<u8>, name: String) -> Result<Vec<i16>, Diagnostic> {
        let loop_samples = aula_site::stems::stem_track(&name)
            .and_then(|track| aula_stage::music::track(track.id))
            .map(|track| track.loop_samples);
        aula_media::stem_samples(&wav, &name, aula_stage::music::RATE as u32, loop_samples)
            .map_err(fail)
    }

    fn wav_file(samples: Vec<f32>, rate: u32) -> Vec<u8> {
        aula_media::float_wav(&samples, rate)
    }

    fn sound_file(samples: Vec<f32>) -> Result<MixedFile, Diagnostic> {
        run(|| Ok(mixed_file(sound::encode(&samples).map_err(fail)?)))
    }

    fn saved_scene(scene: Vec<u8>) -> MixedFile {
        mixed_file(aula_scene::gzip(&scene))
    }

    fn times_file(times: String) -> Result<MixedFile, Diagnostic> {
        run(|| {
            let wrong = |error: serde_json::Error| {
                fail(format!("the times of the video are not of the contract: {error}"))
            };
            let times: VideoTimes = serde_json::from_str(&times).map_err(wrong)?;
            Ok(mixed_file(serde_json::to_vec(&times).map_err(wrong)?))
        })
    }

    fn join(parts: Vec<MixPart>) -> Vec<f32> {
        let parts: Vec<Part> =
            parts.iter().map(|p| Part { samples: &p.samples, length: p.length }).collect();
        mix::join(&parts)
    }
}

fn mixed_file(bytes: Vec<u8>) -> MixedFile {
    MixedFile { name: aula_contract::file_name(&bytes), bytes }
}

/// The engine's timeline of a chapter.
fn timeline(chapter: DrawnTimeline) -> aula_stage::timeline::ChapterTimeline {
    crate::convert::timeline(chapter)
}

/// Chapter `index` of `count` for the bed: its timeline and the loudness of its speeches.
fn chapter_of(
    timeline: &aula_stage::timeline::ChapterTimeline,
    speeches: &[Option<Vec<f32>>],
    index: u32,
    count: u32,
) -> Chapter {
    let speeches: Vec<Option<&[f32]>> = speeches.iter().map(|s| s.as_deref()).collect();
    Chapter::of(timeline, &speeches, index, count)
}

impl GuestChapterMix for ChapterMixRes {
    fn silent(chapter: DrawnTimeline) -> ChapterMixHandle {
        let t = timeline(chapter);
        ChapterMixHandle::new(ChapterMixRes(ChapterMix::silent(t.samples as u32), t.cues))
    }

    fn mix(&self, speeches: Vec<Option<Vec<f32>>>) -> Result<Vec<f32>, Diagnostic> {
        run(|| {
            let speeches: Vec<Option<&[f32]>> = speeches.iter().map(|s| s.as_deref()).collect();
            let owned = sounds(&self.1, &speeches).map_err(fail)?;
            let sounds: Vec<Sound> =
                owned.iter().map(|(at, samples)| Sound { at: *at as u32, samples }).collect();
            self.0.mix(&sounds).map_err(fail)
        })
    }
}

impl GuestMusicBed for MusicBedRes {
    fn load(track_id: String, stems: Vec<Vec<i16>>, mix: BedMix) -> Result<MusicBed, Diagnostic> {
        run(|| {
            let ducks = Ducks {
                pulse: mix.ducks_db.pulse,
                piano: mix.ducks_db.piano,
                pad: mix.ducks_db.pad,
                bass: mix.ducks_db.bass,
            };
            let mix = Mix {
                under_voice: mix.under_voice_lu,
                hold: mix.hold_seconds,
                duck_lead: mix.duck_lead_seconds,
                release_delay: mix.release_delay_seconds,
                duck_release: mix.duck_release_seconds,
                card_duck: mix.card_duck_db,
            };
            let bed = Bed::of(&track_id, stems, mix, &ducks).map_err(fail)?;
            Ok(MusicBed::new(MusicBedRes(bed)))
        })
    }

    fn chapter(
        &self,
        chapter: DrawnTimeline,
        speeches: Vec<Option<Vec<f32>>>,
        index: u32,
        count: u32,
    ) -> Result<Vec<f32>, Diagnostic> {
        run(|| {
            let chapter = chapter_of(&timeline(chapter), &speeches, index, count);
            self.0.chapter(&chapter).map_err(fail)
        })
    }

    fn mixer(
        &self,
        chapter: DrawnTimeline,
        speeches: Vec<Option<Vec<f32>>>,
        index: u32,
        count: u32,
    ) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let t = timeline(chapter);
            let mix =
                ChapterMix::new(&self.0, &chapter_of(&t, &speeches, index, count)).map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix, t.cues)))
        })
    }
}
