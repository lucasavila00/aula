//! The final sound of a chapter: its music with its speech, as Opus packets. The asset cache keeps it.

use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use aula_cdn::{Pin, hosted_file};
use aula_check::types::MusicPick;
use aula_diagnostic::Diagnostic;
use aula_narration::script::ScriptCue;
use aula_sound::mix::chapter_sound;
use aula_sound::music::{Bed, ChapterPlace, Ducks, Mix, Take};
use aula_timing::timeline::ChapterTimeline;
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
pub fn bed_of(files: &dyn Files, track: &str, stems: &[(Pin, PathBuf)]) -> Result<Bed, Diagnostic> {
    let stem = |(file, path): &(Pin, PathBuf)| {
        let wav = read(files, &path.to_string_lossy());
        let wav = wav.map_err(|failure| Diagnostic::error(failure.message))?;
        Take::read(track, file.key, &wav).map_err(music_error)
    };
    let stems = stems.iter().map(stem).collect::<Result<_, _>>()?;
    Bed::of(track, stems, Mix::DEFAULT, &Ducks::DEFAULT).map_err(music_error)
}

/// The music of a video. Its files are in the asset cache.
pub(super) struct Music {
    track: String,
    /// Its stems, and the path of each one.
    stems: Vec<(Pin, PathBuf)>,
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
    /// The music starts and ends with the video, and rises before a card that nobody speaks.
    place: ChapterPlace,
}

/// A drawn chapter, with all that its final sound needs.
pub struct ChapterToMix {
    pub(super) voice: StoredVoice,
    /// The hash of its speech ([`StoredVoice::times`]).
    pub(super) speech: Hash,
    pub(super) timeline: ChapterTimeline,
    pub(super) music: Option<Arc<Music>>,
    /// Those of the video.
    pub(super) cues: Arc<Vec<Vec<ScriptCue>>>,
    pub(super) index: usize,
    pub(super) count: usize,
}

impl ChapterToMix {
    pub fn samples(&self) -> u32 {
        self.timeline.samples as u32
    }

    /// Its place in the video.
    fn place(&self) -> ChapterPlace {
        let next = self.cues.get(self.index + 1).and_then(|cues| cues.first());
        let before = self.index.checked_sub(1).and_then(|before| self.cues.get(before));
        ChapterPlace {
            index: self.index as u32,
            count: self.count as u32,
            paragraph_before: before.is_some_and(|cues| cues.len() > 1),
            silent_next: next.is_some_and(|card| !card.spoken),
        }
    }

    /// What the name of its file in the asset cache is made from.
    pub fn key<'a>(&'a self, build: Build<'a>) -> impl Serialize + use<'a> {
        let Self { speech, timeline, music, .. } = self;
        let music = music.as_ref().map(|music| {
            let stems = music.stems.iter().map(|(file, _)| file.sha256);
            (&*music.track, stems.collect())
        });
        MixKey { build, speech: *speech, timeline, music, place: self.place() }
    }

    /// Makes the final sound.
    pub fn mix(&self) -> Result<FinalSound, Failed> {
        let Self { voice, timeline, music, cues, index, .. } = self;
        let speech = voice.speech(&cues[*index])?;
        let bed = music.as_ref().map(|music| music.bed()).transpose()?;
        let sound = chapter_sound(bed, timeline, &speech, self.place()).map_err(no_music)?;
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

impl Checking {
    /// The music `music` of a video. It gets the files that are not there.
    pub(super) async fn music(
        &self,
        MusicPick { track, seed }: &MusicPick,
    ) -> Result<Arc<Music>, Failed> {
        let pinned = aula_sound::library::pick(track, seed).map_err(no_music)?.files;
        let hosted = pinned.iter().map(|file| hosted_file(file, self.cloud.as_deref())).collect();
        let (paths, files) = self.hosted_paths(hosted).await?;
        let stems = pinned.into_iter().zip(paths).collect();
        Ok(Arc::new(Music { track: track.clone(), stems, files, bed: OnceLock::new() }))
    }
}
