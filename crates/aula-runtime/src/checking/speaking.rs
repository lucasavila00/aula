//! The speech of the videos of a build and of an export: each sentence one time, in the asset cache. The voice of this
//! computer speaks here, and the speech server of `--speech-server` speaks each other voice.

use std::cell::Cell;
use std::collections::HashSet;
use std::io::ErrorKind;
use std::panic::resume_unwind;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use aula_command::Command;
use aula_contract::{
    NarrationLanguage, SPEECH_FOLDER, ServerVoice, SpeechKey, SpokenSentence, speech_hash,
};
use aula_diagnostic::plural;
use aula_narration::script::Cue;
use aula_narration::speech::warped;
use aula_narration::stored::{bytes, speech_wav};
use aula_site::catalog::{cloud_voices, default_voice, needs_speech_server, not_on_server};
use cached_jobs::{Claim, Making, claim, free};
use tokio::time::sleep;

use super::{Checking, Written};
use crate::Files;
use crate::chapters::Failed;
use crate::files::of_results;
use crate::host::Failure;
use crate::order::{Layer, Order};
use crate::run::State;
use crate::runner::{in_order, joined};
use crate::speech_server::{Answer, Later, SpeechServer, Turn};
use crate::voice::Narrator;

/// The folder of the speech in the asset cache.
pub(super) struct SpeechCache {
    pub files: Arc<dyn Files>,
    pub folder: PathBuf,
}

impl SpeechCache {
    /// Whether the speech `hash` is there. The command reads it only later, so this is a use of the file: the job that cleans
    /// the asset cache keeps it until then.
    fn has(&self, hash: &str) -> Result<bool, Failure> {
        let path = self.folder.join(hash);
        match self.files.mark_used(&path) {
            Ok(()) => Ok(true),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
            Err(error) => Err(Failure::of_file(&error, &format!("read {}", path.display()))),
        }
    }
}

/// What the name of the speech of `sentence` by `voice` in `language` is made from.
pub(super) fn key(
    voice: &ServerVoice,
    language: NarrationLanguage,
    sentence: &SpokenSentence,
) -> SpeechKey {
    let ServerVoice { voice, version } = voice;
    let (version, voice) = (version.clone(), voice.id.clone());
    SpeechKey { language, sentence: sentence.clone(), version, voice }
}

/// What is spoken: the cues of each chapter of a video, by each of `voices`.
pub(super) struct Said<'a> {
    pub cues: &'a [Vec<Cue>],
    pub voices: &'a [String],
}

impl Checking {
    /// The speech server of `--speech-server`.
    pub(super) async fn speech_server(
        &self,
        command: &Command,
    ) -> Result<Option<Arc<SpeechServer>>, Failed> {
        let Some(url) = &command.speech_server else { return Ok(None) };
        Ok(Some(Arc::new(SpeechServer::new(url, &self.first).await?)))
    }

    /// The voices that speak the language of the project: that of aula, and those of `server` when one of `ids` is not of
    /// aula.
    pub(super) async fn voices<'a>(
        &self,
        ids: impl IntoIterator<Item = &'a String>,
        server: Option<&Arc<SpeechServer>>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = match server {
            Some(server) if needs_speech_server(ids) => server.voices().await?,
            _ => vec![],
        };
        Ok(cloud_voices(self.project.declared.json.language, voices))
    }

    /// Makes the speech of `videos` by their prebuilt voices that `cache` does not have: the voices. It stops before the first
    /// sentence when a voice is not there.
    pub(super) async fn speak_videos(
        &self,
        videos: &[Written],
        server: Option<&Arc<SpeechServer>>,
        cache: &Arc<SpeechCache>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = self.voices(videos.iter().flat_map(|one| one.listed.voices()), server).await?;
        let wrong: Vec<_> = videos
            .iter()
            .filter_map(|Written { listed, .. }| {
                not_on_server(&listed.id, listed.voices(), &voices)
            })
            .collect();
        if !wrong.is_empty() {
            return Err(Failed::Problems(wrong));
        }
        let said = videos.iter().map(|one| Said { cues: &one.cues, voices: one.listed.voices() });
        self.speak(said, &voices, server, cache).await?;
        Ok(voices)
    }

    pub(super) async fn speech_cache(&self) -> Arc<SpeechCache> {
        let cache = self.first.ask(|scope| {
            let hosted = &State::of(scope).hosted;
            SpeechCache {
                files: Arc::clone(&hosted.files),
                folder: hosted.folder.join(SPEECH_FOLDER),
            }
        });
        Arc::new(cache.await)
    }

    /// Makes the speech of `said` that `cache` does not have. `voices` has each voice of it. A sentence is in the cache when it
    /// is complete, so an error or a stop loses no other one. With no `server`, each voice is that of this computer.
    pub(super) async fn speak<'a>(
        &self,
        said: impl IntoIterator<Item = Said<'a>>,
        voices: &[ServerVoice],
        server: Option<&Arc<SpeechServer>>,
        cache: &Arc<SpeechCache>,
    ) -> Result<(), Failed> {
        let language = self.project.declared.json.language;
        let (mut known, mut missing) = (HashSet::new(), Vec::new());
        for Said { cues, voices: ids } in said {
            for cue in cues.iter().flatten() {
                for sentence in cue.spoken_sentences()? {
                    for id in ids {
                        let voice = voices.iter().find(|one| one.voice.id == *id);
                        let voice =
                            voice.ok_or_else(|| Failed::Isolate(format!("no voice {id}")))?;
                        let key = key(voice, language, &sentence);
                        let hash = speech_hash(&key);
                        if known.insert(hash.clone()) && !cache.has(&hash)? {
                            missing.push((hash, key));
                        }
                    }
                }
            }
        }
        let count = missing.len();
        if count == 0 {
            return Ok(());
        }
        let sentences = plural(count, "sentence", "sentences");
        self.told(format!("speaking {sentences}"), false);
        let done = Cell::new(0);
        let spoken = in_order(missing.into_iter().enumerate().map(async |(at, (hash, key))| {
            let order = Order { sentence: at, ..Order::first(Layer::Speech) };
            if key.voice == default_voice(language) {
                self.narrator.sentence(order, &key.sentence).await?;
            } else {
                let server = server.ok_or_else(|| {
                    Failed::Isolate(format!("this computer cannot speak {}", key.voice))
                })?;
                self.ask(server, cache, order, hash, key).await?;
            }
            done.set(done.get() + 1);
            self.told(narrated_line(done.get(), count), false);
            Ok(())
        }));
        let spoken = spoken.await;
        // After an error, the requests that run end, and their sounds are saved: the provider of a voice can have taken the
        // money.
        if let Some(server) = server {
            server.quiet().await;
        }
        spoken.map(drop)
    }

    /// Puts the speech `hash` of `server` into `cache`.
    async fn ask(
        &self,
        server: &Arc<SpeechServer>,
        cache: &Arc<SpeechCache>,
        order: Order,
        hash: String,
        key: SpeechKey,
    ) -> Result<(), Failed> {
        let path = cache.folder.join(hash);
        let (turn, making) = loop {
            let turn = server.turn().await?;
            match claim(&of_results(&cache.files), &path).map_err(Failure::from)? {
                Claim::Here(_) => return Ok(()),
                Claim::Own(making) => break (turn, making),
                // The other sentences do not wait for it.
                Claim::Taken => {
                    drop(turn);
                    free(&of_results(&cache.files), &path).await.map_err(Failure::from)?;
                }
            }
        };
        let (server, narrator) = (Arc::clone(server), self.narrator.clone());
        let mut one = Asked { making, turn, server, narrator, order, key };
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
    order: Order,
    key: SpeechKey,
}

impl Asked {
    /// Asks for the sound one time, and saves the speech. With a `Later`, ask again. `busy` is that of the last one. The sound
    /// has no word times: they come from the speech of the voice of this computer.
    async fn save(self, busy: Duration) -> Result<Option<(Self, Later)>, Failed> {
        let SpeechKey { sentence, voice, .. } = &self.key;
        let sound = match self.server.sound(voice, &sentence.plain, busy).await? {
            Answer::Sound(sound) => sound,
            Answer::Later(later) => return Ok(Some((self, later))),
        };
        let own = self.narrator.sentence(self.order, sentence).await?;
        let speech = warped(&speech_wav(&sound)?, &sentence.plain, &own)?;
        self.making.keep(&bytes(&speech)).map_err(Failure::from)?;
        // The sentence has its turn until its speech is there.
        drop(self.turn);
        Ok(None)
    }
}

pub(super) fn narrated_line(done: usize, count: usize) -> String {
    format!("narrated {done}/{count} sentences")
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File, FileTimes};
    use std::time::{Duration, SystemTime};

    use aula_results::{BUILT_IN, folders};
    use cached_jobs::clean;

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
        assert!(cache.has("found").unwrap());
        assert!(!cache.has("none").unwrap());
        clean(&folders(asset_cache.path(), &BUILT_IN), SystemTime::now(), &cached_jobs::Disk)
            .unwrap();
        assert!(cache.folder.join("found").exists());
        assert!(!cache.folder.join("other").exists());
    }
}
