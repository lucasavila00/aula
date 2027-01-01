//! The speech of the videos of a build and of an export: each sentence one time, in the asset cache. The voice of this
//! computer speaks here, and the speech server of `--speech-server` speaks each other voice.

use std::io::ErrorKind;
use std::panic::resume_unwind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use aula_contract::{NarrationLanguage, PlayerVoice, ServerVoice};
use aula_narration::cue::{MeasuredCue, measured};
use aula_narration::script::{ScriptCue, SpokenSentence};
use aula_narration::speech::of_server;
use aula_narration::stored::{SpeechKey, bytes};
use aula_voices::live_voice;
use cached_dag::{Claim, Making, claim, in_order, joined};
use tokio::time::sleep;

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

/// The speech in the asset cache.
pub(super) struct SpeechCache {
    pub files: Arc<dyn Files>,
    /// The asset cache.
    pub folder: PathBuf,
}

/// What a command keeps of the speech of a sentence.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Keep {
    /// Its sound, with the starts of its words.
    Sound,
    /// Its measures: the browser speaks the sentence again. Only a voice of this computer has them.
    Measures,
}

impl SpeechCache {
    /// The file of the speech of `key`.
    pub fn file(&self, key: &SpeechKey) -> PathBuf {
        key.speech_file(&self.folder)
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
        let cache = SpeechCache { files: Arc::clone(files), folder: folder.clone() };
        Self { first: First::of(state), narrator, cache: Arc::new(cache), language }
    }

    /// Makes the speech of `sentences` by `voice` that the asset cache does not have, and keeps `keep` of it. It is the one way
    /// of each command to the speech of a sentence. A sentence with its sound is there for [`Keep::Measures`] too: they come from
    /// the sound. It does not wait for the checks (docs/adr/79-speech-never-waits-for-the-checks.md). A sentence is in the cache
    /// when it is complete, so an error or a stop loses no other one. With no `server`, the voice is that of this computer.
    /// `place` is that of the chapter.
    pub async fn speak(
        &self,
        sentences: &[SpokenSentence],
        voice: &ServerVoice,
        server: Option<&Arc<SpeechServer>>,
        keep: Keep,
        place: Place,
        progress: &Progress,
    ) -> Result<(), Failed> {
        let mut missing = Vec::new();
        for sentence in sentences {
            let key = key(voice, self.language, sentence);
            let file = self.cache.file(&key);
            let measures =
                keep == Keep::Measures && self.cache.has(&key.measured_file(&self.cache.folder))?;
            if !self.cache.has(&file)? && !measures {
                missing.push((file, key));
            }
        }
        progress.to_speak(missing.len());
        let spoken = in_order(missing.into_iter().enumerate().map(async |(at, (file, key))| {
            let place = Place { sentence: at, ..place };
            if keep == Keep::Measures {
                self.narrator.measures(place, &key.sentence).await?;
            } else if key.voice == live_voice(self.language).id {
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

    /// Each of `cues` measured in the speech of its sentences, after [`Self::speak`]. A cue has no file. `place` is that of the
    /// chapter.
    pub async fn measured(
        &self,
        cues: &[ScriptCue],
        place: Place,
    ) -> Result<Vec<MeasuredCue>, Failed> {
        in_order(cues.iter().map(async |cue| {
            let sentences = cue.spoken_sentences()?;
            let measures = sentences.iter().map(|one| self.narrator.measures(place, one));
            Ok(measured(in_order(measures).await?, cue.sentence_pause))
        }))
        .await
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
    /// has no word times: they come from the speech of the voice of this computer.
    async fn save(self, busy: Duration) -> Result<Option<(Self, Later)>, Failed> {
        let SpeechKey { sentence, voice, .. } = &self.key;
        let sound = match self.server.sound(voice, sentence, busy).await? {
            Answer::Sound(sound) => sound,
            Answer::Later(later) => return Ok(Some((self, later))),
        };
        let own = self.narrator.sentence(self.place, sentence).await?;
        let speech = of_server(&sound, sentence, &own)?;
        self.making.keep(&bytes(&speech))?;
        // The sentence has its turn until its speech is there.
        drop(self.turn);
        Ok(None)
    }
}

/// The errors of `failed` are those of the speech.
pub(super) fn unspoken(failed: Failed) -> Failed {
    match failed {
        Failed::Problems(problems) => Failed::Unspoken(problems),
        failed => failed,
    }
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File, FileTimes};
    use std::time::{Duration, SystemTime};

    use aula_contract::asset_cache::SPEECH_FOLDER;
    use cached_dag::clean;

    use super::*;
    use crate::daemon::ComputerSettings;
    use cached_dag::Disk;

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
        clean(&ComputerSettings::default().folders(asset_cache.path()), SystemTime::now()).unwrap();
        assert!(cache.folder.join("found").exists());
        assert!(!cache.folder.join("other").exists());
    }
}
