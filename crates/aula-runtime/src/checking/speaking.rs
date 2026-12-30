//! The speech of the videos of a build and of an export: each sentence one time, in the asset cache. The voice of this
//! computer speaks here, and the speech server of `--speech-server` speaks each other voice.

use std::io::ErrorKind;
use std::panic::resume_unwind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use aula_check::steps::ListedVideo;
use aula_command::Command;
use aula_contract::{NarrationLanguage, PlayerVoice, ServerVoice, SpokenSentence};
use aula_narration::speech::warped;
use aula_narration::stored::{SpeechKey, bytes, speech_wav};
use aula_results::SPEECH_FOLDER;
use aula_voices::{default_voice, needs_speech_server, not_on_server, voices_of_run};
use cached_dag::{Claim, Making, claim, in_order, joined, kept_file};
use tokio::time::sleep;

use super::Checking;
use super::running::Progress;
use crate::Files;
use crate::chapters::Failed;
use crate::files::lock_files;
use crate::host::Failure;
use crate::hosted::Hosted;
use crate::nodes::Place;
use crate::outside::First;
use crate::run::State;
use crate::speech_server::{Answer, Later, SpeechServer, Turn};
use crate::voice::Narrator;

/// The folder of the speech in the asset cache.
pub(super) struct SpeechCache {
    pub files: Arc<dyn Files>,
    pub folder: PathBuf,
}

impl SpeechCache {
    /// The file of the speech of `key`.
    pub fn file(&self, key: &SpeechKey) -> PathBuf {
        kept_file(&self.folder, key)
    }

    /// Whether the speech `file` is there. The command reads it only later, so this is a use of the file: the cleaning of
    /// the asset cache keeps it until then.
    pub fn has(&self, file: &Path) -> Result<bool, Failure> {
        match self.files.mark_used(file) {
            Ok(()) => Ok(true),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
            Err(error) => Err(Failure::of_file(&error, &format!("read {}", file.display()))),
        }
    }
}

/// What the name of the speech of `sentence` by `voice` in `language` is made from.
pub(super) fn key(
    voice: &ServerVoice,
    language: NarrationLanguage,
    sentence: &SpokenSentence,
) -> SpeechKey {
    let PlayerVoice { id, version, .. } = &voice.voice;
    SpeechKey::new(language, sentence, version.clone(), id.clone())
}

/// What makes the speech of a command.
pub(super) struct Speaker {
    pub first: First,
    pub narrator: Narrator,
    /// The stored speech. The speech does not wait for the first isolate, which can be in a long drawing.
    pub cache: Arc<SpeechCache>,
    pub language: NarrationLanguage,
}

impl Speaker {
    /// That of the run of `state` in the language of `narrator`.
    pub fn new(state: &State, narrator: Narrator, language: NarrationLanguage) -> Self {
        let Hosted { files, folder, .. } = &state.hosted;
        let cache = SpeechCache { files: Arc::clone(files), folder: folder.join(SPEECH_FOLDER) };
        Self { first: First::of(state), narrator, cache: Arc::new(cache), language }
    }

    /// The speech server of `--speech-server`.
    pub async fn server(&self, command: &Command) -> Result<Option<Arc<SpeechServer>>, Failed> {
        let Some(url) = &command.speech_server else { return Ok(None) };
        Ok(Some(Arc::new(SpeechServer::new(url, &self.first).await?)))
    }

    /// The voices that speak the language: that of aula, and those of `server` when one of `ids` is not of
    /// aula.
    pub async fn voices<'a>(
        &self,
        ids: impl IntoIterator<Item = &'a String>,
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = match server {
            Some(server) if needs_speech_server(ids) => server.voices().await?,
            _ => vec![],
        };
        Ok(voices_of_run(self.language, voices))
    }

    /// Makes the speech of `sentences` by `voice` that the asset cache does not have. It does not wait for the checks
    /// (docs/adr/79-speech-never-waits-for-the-checks.md). A sentence is in the cache when it is complete, so an error or a
    /// stop loses no other one. With no `server`, the voice is that of this computer. `place` is that of the chapter.
    pub async fn speak(
        &self,
        sentences: &[SpokenSentence],
        voice: &ServerVoice,
        server: Option<&Arc<SpeechServer>>,
        place: Place,
        progress: &Progress,
    ) -> Result<(), Failed> {
        let mut missing = Vec::new();
        for sentence in sentences {
            let key = key(voice, self.language, sentence);
            let file = self.cache.file(&key);
            if !self.cache.has(&file)? {
                missing.push((file, key));
            }
        }
        progress.to_speak(missing.len());
        let spoken = in_order(missing.into_iter().enumerate().map(async |(at, (file, key))| {
            let place = Place { sentence: at, ..place };
            if key.voice == default_voice(self.language) {
                self.narrator.sentence(place, &key.sentence).await?;
            } else {
                let server = server.ok_or_else(|| {
                    Failed::Isolate(format!("this computer cannot speak {}", key.voice))
                })?;
                self.ask(server, place, file, key).await?;
            }
            progress.spoke(1);
            Ok(())
        }));
        spoken.await.map(drop).map_err(unspoken)
    }

    /// Puts the speech of `key` by `server` into `file` of the asset cache.
    async fn ask(
        &self,
        server: &Arc<SpeechServer>,
        place: Place,
        file: PathBuf,
        key: SpeechKey,
    ) -> Result<(), Failed> {
        // While another one makes the speech, the other sentences do not wait for it.
        let files = lock_files(&self.cache.files);
        let claimed = claim(&files, &file, || server.turn()).await?;
        let Claim::Own(making, turn) = claimed else { return Ok(()) };
        let (server, narrator) = (Arc::clone(server), self.narrator.clone());
        let mut one = Asked { making, turn, server, narrator, place, key };
        let mut busy = Duration::ZERO;
        loop {
            // A task of its own: it goes on to its end also when an error of another sentence drops this future.
            let task = tokio::spawn(one.save(busy));
            let saved = joined(task).await.unwrap_or_else(|panic| resume_unwind(panic));
            match saved? {
                Some((asked, later)) => {
                    one = asked;
                    sleep(later.pause).await;
                    busy = later.busy;
                }
                None => return Ok(()),
            }
        }
    }
}

impl Checking {
    /// The voices of a build of `videos`. An error when one of its prebuilt voices is not there.
    pub(super) async fn prebuilt_voices(
        &self,
        videos: &[ListedVideo],
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = self.speaker.voices(videos.iter().flat_map(|one| one.voices()), server).await;
        let voices = voices.map_err(unspoken)?;
        let wrong =
            videos.iter().filter_map(|one| not_on_server(&one.local_id, one.voices(), &voices));
        let wrong: Vec<_> = wrong.collect();
        if wrong.is_empty() { Ok(voices) } else { Err(Failed::Unspoken(wrong)) }
    }
}

/// A sentence that the speech server speaks.
struct Asked {
    making: Making,
    turn: Turn,
    server: Arc<SpeechServer>,
    narrator: Narrator,
    place: Place,
    key: SpeechKey,
}

impl Asked {
    /// Asks for the sound one time, and saves the speech. With a `Later`, ask again. `busy` is that of the last one. The sound
    /// has no word times: they come from the speech of the voice of this computer. That speech is first, because the server can
    /// take money for a sentence that is too long.
    async fn save(self, busy: Duration) -> Result<Option<(Self, Later)>, Failed> {
        let SpeechKey { sentence, voice, .. } = &self.key;
        let own = self.narrator.sentence(self.place, sentence).await?;
        let sound = match self.server.sound(voice, sentence, busy).await? {
            Answer::Sound(sound) => sound,
            Answer::Later(later) => return Ok(Some((self, later))),
        };
        let speech = warped(&speech_wav(&sound)?, &sentence.plain, &own)?;
        self.making.keep(&bytes(&speech))?;
        // The sentence has its turn until its speech is there.
        drop(self.turn);
        Ok(None)
    }
}

/// The errors of `failed` are those of the speech.
fn unspoken(failed: Failed) -> Failed {
    match failed {
        Failed::Problems(problems) => Failed::Unspoken(problems),
        failed => failed,
    }
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File, FileTimes};
    use std::time::{Duration, SystemTime};

    use aula_results::{BUILT_IN, folders};
    use cached_dag::clean;

    use super::*;
    use crate::Disk;

    #[test]
    fn an_old_sentence_that_a_command_found_stays_until_the_command_reads_it() {
        let asset_cache = tempfile::tempdir().unwrap();
        let folder = asset_cache.path().join(SPEECH_FOLDER);
        fs::create_dir(&folder).unwrap();
        let old = SystemTime::now() - Duration::from_secs(100 * 24 * 60 * 60);
        for name in ["found", "other"] {
            let file = File::create(folder.join(name)).unwrap();
            file.set_times(FileTimes::new().set_accessed(old).set_modified(old)).unwrap();
        }
        let cache = SpeechCache { files: Arc::new(Disk::default()), folder };
        assert!(cache.has(&cache.folder.join("found")).unwrap());
        assert!(!cache.has(&cache.folder.join("none")).unwrap());
        clean(&folders(asset_cache.path(), &BUILT_IN), SystemTime::now(), &cached_dag::Disk)
            .unwrap();
        assert!(cache.folder.join("found").exists());
        assert!(!cache.folder.join("other").exists());
    }
}
