//! The final sound of a chapter: its music with its speech, as Opus packets. The asset cache keeps it.

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use aula_cdn::hosted_file;
use aula_check::types::SnapshotMusic;
use aula_contract::PinnedFile;
use aula_diagnostic::Diagnostic;
use aula_narration::cue::CueSpeech;
use aula_narration::script::Cue;
use aula_sound::mix::{ChapterMix, Sound};
use aula_sound::music::{Bed, Chapter, Ducks, Mix, Take};
use aula_timing::timeline::{ChapterTimeline, sounds};
use serde::Serialize;

use super::Checking;
use super::saving::StoredVoice;
use crate::Files;
use crate::chapters::Failed;
use crate::host::read;
use crate::kept_answer::Build;
use crate::load::Hash;

/// The memory of the final sound of a chapter with `samples` samples: to mix it, and to encode or to decode it.
pub fn mix_memory(samples: u32) -> u64 {
    (4 << 20) + 26 * u64::from(samples)
}

/// An error of the music.
pub fn no_music(message: String) -> Failed {
    music_error(message).into()
}

pub fn music_error(message: String) -> Diagnostic {
    Diagnostic::error(message).code("music-error")
}

/// The music of the track `track` with `stems`: the file of each one, and its path.
pub fn bed_of(
    files: &dyn Files,
    track: &str,
    stems: &[(PinnedFile, PathBuf)],
) -> Result<Bed, Diagnostic> {
    let stem = |(file, path): &(PinnedFile, PathBuf)| {
        let wav = read(files, &path.to_string_lossy());
        let wav = wav.map_err(|failure| Diagnostic::error(failure.message))?;
        let samples = aula_sound::library::samples(&wav, &file.name);
        samples.and_then(|samples| Take::of_stem(&samples)).map_err(music_error)
    };
    let stems = stems.iter().map(stem).collect::<Result<_, _>>()?;
    Bed::of(track, stems, Mix::DEFAULT, &Ducks::DEFAULT).map_err(music_error)
}

/// The music of a video. Its files are in the asset cache.
pub(super) struct Music {
    track: String,
    /// Its stems, and the path of each one.
    stems: Vec<(PinnedFile, PathBuf)>,
    files: Arc<dyn Files>,
    /// The first chapter that needs it makes it: with all the sounds in the asset cache, no chapter does.
    bed: OnceLock<Result<Bed, Diagnostic>>,
}

impl Music {
    fn bed(&self) -> Result<&Bed, Diagnostic> {
        let made = self.bed.get_or_init(|| bed_of(&*self.files, &self.track, &self.stems));
        made.as_ref().map_err(Clone::clone)
    }
}

/// All that decides the final sound of a chapter, and nothing else.
#[derive(Serialize)]
struct MixKey<'a> {
    build: Build<'a>,
    speech: Hash,
    timeline: &'a ChapterTimeline,
    /// The track, and the SHA-256 of each stem.
    music: Option<(&'a str, Vec<&'a str>)>,
    /// The number of the chapter, and how many the video has: the music starts and ends with the video.
    place: (usize, usize),
}

/// A drawn chapter, with all that its final sound needs.
pub struct ChapterToMix {
    pub(super) voice: StoredVoice,
    /// The hash of its speech ([`StoredVoice::times`]).
    pub(super) speech: Hash,
    pub(super) timeline: ChapterTimeline,
    pub(super) music: Option<Arc<Music>>,
    /// Those of the video.
    pub(super) cues: Arc<Vec<Vec<Cue>>>,
    pub(super) index: usize,
    pub(super) count: usize,
}

impl ChapterToMix {
    pub fn samples(&self) -> u32 {
        self.timeline.samples as u32
    }

    /// What the name of its file in the asset cache is made from.
    pub fn key<'a>(&'a self, build: Build<'a>) -> impl Serialize + use<'a> {
        let Self { speech, timeline, music, index, count, .. } = self;
        let music = music.as_ref().map(|music| {
            let stems = music.stems.iter().map(|(file, _)| &*file.sha256);
            (&*music.track, stems.collect())
        });
        MixKey { build, speech: *speech, timeline, music, place: (*index, *count) }
    }

    /// Makes the final sound.
    pub fn mix(&self) -> Result<FinalSound, Failed> {
        let Self { voice, timeline, music, cues, index, count, .. } = self;
        let speech = voice.speech(&cues[*index])?;
        let bed = music.as_ref().map(|music| music.bed()).transpose()?;
        let sound = mixed(bed, timeline, &speech, (*index, *count)).map_err(no_music)?;
        let bytes = aula_sound::opus::encode(&sound).map_err(no_music)?;
        Ok(FinalSound { tail: sound.len() as u32 - self.samples(), bytes })
    }
}

/// The final sound of a chapter.
pub struct FinalSound {
    /// Its samples after the end of the chapter: the end of the music.
    pub tail: u32,
    /// The Opus packets.
    pub bytes: Vec<u8>,
}

impl FinalSound {
    /// The bytes of its file in the asset cache: the tail, then the packets.
    pub fn to_bytes(&self) -> Vec<u8> {
        [&self.tail.to_le_bytes()[..], &self.bytes].concat()
    }

    /// The sound that [`Self::to_bytes`] made `bytes` of.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Failed> {
        let (tail, bytes) = bytes
            .split_first_chunk()
            .ok_or_else(|| Failed::Isolate("a kept sound has no tail".to_owned()))?;
        Ok(Self { tail: u32::from_le_bytes(*tail), bytes: bytes.to_vec() })
    }
}

/// The sound of chapter `index` of `count`: its music, and the speech of each cue at its place.
fn mixed(
    bed: Option<&Bed>,
    timeline: &ChapterTimeline,
    speeches: &[CueSpeech],
    (index, count): (usize, usize),
) -> Result<Vec<f32>, String> {
    let speeches: Vec<_> = speeches.iter().map(|one| Some(&*one.samples)).collect();
    let chapter = || Chapter::of(timeline, &speeches, index as u32, count as u32);
    let mix = match bed {
        Some(bed) => ChapterMix::new(bed, &chapter())?,
        None => ChapterMix::silent(timeline.samples as u32),
    };
    let sounds = sounds(&timeline.cues, &speeches)?;
    let sounds: Vec<_> =
        sounds.iter().map(|(at, samples)| Sound { at: *at as u32, samples }).collect();
    mix.mix(&sounds)
}

impl Checking {
    /// The music `music` of a video. It gets the files that are not there.
    pub(super) async fn music(
        &self,
        SnapshotMusic { track, seed }: &SnapshotMusic,
    ) -> Result<Arc<Music>, Failed> {
        let pinned = aula_sound::library::pick(track, seed).map_err(no_music)?.files;
        let hosted = pinned.iter().map(|file| hosted_file(file, self.cloud.as_deref())).collect();
        let (paths, files) = self.hosted_paths(hosted).await?;
        let stems = pinned.into_iter().zip(paths).collect();
        Ok(Arc::new(Music { track: track.clone(), stems, files, bed: OnceLock::new() }))
    }
}
