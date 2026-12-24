//! The `music` interface: the music bed (crates/aula-stage/src/music.rs) as a resource. This file
//! only converts types; the engine has all the logic.

use std::cell::RefCell;

use aula_contract::VideoTimes;
use aula_stage::loader::{Plan, Request};
use aula_stage::mix::{self, ChapterMix, Part, Sound};
use aula_stage::music::{Bed, Chapter, Mix, Stem};
use aula_stage::saved::{self, SavedSound};
use aula_stage::timeline::{CuePlace, sounds};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::music::{
    BedMix, BedPick, ChapterMix as ChapterMixHandle, DrawnTimeline, Guest, GuestChapterMix,
    GuestMusicBed, GuestSavedSound, LoadPlan, LoadRequest, MixPart, MixedFile, MusicBed,
    SavedChapter, SoundPiece,
};
use crate::bindings::exports::aula::engine::site::PinnedFile;
use crate::{Component, run};

/// A loaded bed.
pub(crate) struct MusicBedRes(Bed);

/// The mixer of one chapter, and the place of the speech of each cue.
pub(crate) struct ChapterMixRes(ChapterMix, Vec<CuePlace>);

/// The final sound of a video in its files, for a player.
pub(crate) struct SavedSoundRes(RefCell<SavedSound>);

fn fail(message: String) -> Diagnostic {
    crate::convert::err_code(message, None, "music-error")
}

impl Guest for Component {
    type MusicBed = MusicBedRes;
    type ChapterMix = ChapterMixRes;
    type SavedSound = SavedSoundRes;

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

    fn sound_file(samples: Vec<f32>) -> MixedFile {
        mixed_file(saved::bytes(&samples))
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
            self.0.step(f64::INFINITY).map_err(fail)?;
            self.0.finish().map_err(fail)
        })
    }

    fn start(&self, speeches: Vec<Option<Vec<f32>>>, speed: f64) -> Result<(), Diagnostic> {
        started(self, &speeches, speed)
    }

    fn step(&self, seconds: f64) -> Result<bool, Diagnostic> {
        run(|| self.0.step(seconds).map_err(fail))
    }

    fn finish(&self) -> Result<Vec<f32>, Diagnostic> {
        run(|| self.0.finish().map_err(fail))
    }
}

impl GuestSavedSound for SavedSoundRes {
    fn new(chapters: Vec<SavedChapter>) -> SavedSoundRes {
        let chapter = |one: &SavedChapter| saved::Chapter { samples: one.samples, tail: one.tail };
        let chapters: Vec<_> = chapters.iter().map(chapter).collect();
        SavedSoundRes(RefCell::new(SavedSound::new(&chapters)))
    }

    fn rate(&self, rate: u32) -> Result<(), Diagnostic> {
        run(|| self.0.borrow_mut().rate(rate).map_err(fail))
    }

    fn speed(&self, speed: f64) -> Result<(), Diagnostic> {
        run(|| self.0.borrow_mut().speed(speed).map_err(fail))
    }

    fn place(&self, at: f64) {
        self.0.borrow_mut().place(at);
    }

    fn plan(&self) -> LoadPlan {
        let Plan { stop, start } = self.0.borrow_mut().plan();
        let request = |one: Request| LoadRequest {
            id: one.id,
            file: one.file,
            first: one.first,
            last: one.last,
        };
        LoadPlan { stop, start: start.into_iter().map(request).collect() }
    }

    fn put(&self, id: u32, bytes: Vec<u8>) -> Result<(), Diagnostic> {
        run(|| self.0.borrow_mut().put(id, &bytes).map_err(fail))
    }

    fn loading(&self) -> bool {
        self.0.borrow().loading()
    }

    fn make(&self) -> Option<SoundPiece> {
        let saved::Piece { index, start, samples } = self.0.borrow_mut().make()?;
        Some(SoundPiece { index, start, samples })
    }

    fn pieces(&self) -> Vec<u32> {
        self.0.borrow().pieces()
    }
}

impl GuestMusicBed for MusicBedRes {
    fn load(track_id: String, stems: Vec<Vec<i16>>, mix: BedMix) -> Result<MusicBed, Diagnostic> {
        run(|| {
            let track = aula_stage::music::track(&track_id)
                .ok_or_else(|| fail(format!("the music library has no track {track_id}")))?;
            if stems.len() != track.instruments.len() {
                return Err(fail("a music bed has one stem for each instrument".into()));
            }
            let stems = stems
                .into_iter()
                .zip(track.instruments)
                .map(|(samples, instrument)| {
                    let duck_db = match instrument.name {
                        "pulse" => mix.ducks_db.pulse,
                        "piano" => mix.ducks_db.piano,
                        "pad" => mix.ducks_db.pad,
                        "bass" => mix.ducks_db.bass,
                        other => {
                            return Err(fail(format!(
                                "the music library has no instrument {other}"
                            )));
                        }
                    };
                    Ok(Stem {
                        samples,
                        gain_db: instrument.gain_db,
                        duck_db,
                        duck_reference_db: instrument.duck_db,
                        enter: instrument.enter,
                    })
                })
                .collect::<Result<Vec<_>, Diagnostic>>()?;
            let mix = Mix {
                under_voice: mix.under_voice_lu,
                hold: mix.hold_seconds,
                duck_lead: mix.duck_lead_seconds,
                release_delay: mix.release_delay_seconds,
                duck_release: mix.duck_release_seconds,
                card_duck: mix.card_duck_db,
            };
            let bed = Bed::new(stems, aula_stage::music::RATE, mix).map_err(fail)?;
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
        rate: u32,
    ) -> Result<ChapterMixHandle, Diagnostic> {
        run(|| {
            let t = timeline(chapter);
            let mix = ChapterMix::new(&self.0, &chapter_of(&t, &speeches, index, count), rate)
                .map_err(fail)?;
            Ok(ChapterMixHandle::new(ChapterMixRes(mix, t.cues)))
        })
    }
}
