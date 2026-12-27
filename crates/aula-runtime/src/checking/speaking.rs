//! The speech of the videos of a build and of an export: each sentence one time, in the asset cache. The voice of this
//! computer speaks here, and the speech server of `--speech-server` speaks each other voice.

use std::collections::HashSet;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

use aula_command::Command;
use aula_contract::{
    NarrationLanguage, SPEECH_FOLDER, ServerVoice, SpeechKey, SpokenSentence, speech_hash,
};
use aula_diagnostic::plural;
use aula_narration::script::Cue;
use aula_narration::speech::warped;
use aula_narration::stored::{bytes, speech_wav};
use aula_site::catalog::{cloud_voices, default_voice, needs_speech_server, not_on_server};

use super::{Checking, Written, ended};
use crate::Files;
use crate::chapters::{Failed, guarded};
use crate::host::{Failure, write_first};
use crate::run::State;
use crate::speech_server::SpeechServer;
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
    pub(super) fn speech_server(&self, command: &Command) -> Result<Option<SpeechServer>, Failed> {
        let url = command.speech_server.as_deref();
        url.map(|url| SpeechServer::new(url, self.first.clone(), self.own.clone())).transpose()
    }

    /// The voices that speak the language of the project: that of aula, and those of `server` when one of `ids` is not of
    /// aula.
    pub(super) fn voices<'a>(
        &self,
        ids: impl IntoIterator<Item = &'a String>,
        server: Option<&SpeechServer>,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = match server {
            Some(server) if needs_speech_server(ids) => server.voices()?,
            _ => vec![],
        };
        Ok(cloud_voices(self.project.declared.json.language, voices))
    }

    /// Makes the speech of `videos` by their prebuilt voices that `cache` does not have: the voices. It stops before the first
    /// sentence when a voice is not there.
    pub(super) fn speak_videos(
        &self,
        videos: &[Written],
        server: Option<&SpeechServer>,
        cache: &SpeechCache,
    ) -> Result<Vec<ServerVoice>, Failed> {
        let voices = self.voices(videos.iter().flat_map(|one| one.listed.voices()), server)?;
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
        self.speak(said, &voices, server, cache)?;
        Ok(voices)
    }

    pub(super) fn speech_cache(&self) -> Result<SpeechCache, Failed> {
        let cache = self.first.ask(|scope| {
            let hosted = &State::of(scope).hosted;
            SpeechCache {
                files: Arc::clone(&hosted.files),
                folder: hosted.folder.join(SPEECH_FOLDER),
            }
        });
        cache.ok_or_else(ended)
    }

    /// Makes the speech of `said` that `cache` does not have. `voices` has each voice of it. A sentence is in the cache when it
    /// is complete, so an error or a stop loses no other one. With no `server`, each voice is that of this computer.
    pub(super) fn speak<'a>(
        &self,
        said: impl IntoIterator<Item = Said<'a>>,
        voices: &[ServerVoice],
        server: Option<&SpeechServer>,
        cache: &SpeechCache,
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
        let narrator = self.narrator.another();
        let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let work = || {
            while let Some(one) = missing.get(next.fetch_add(1, Ordering::Relaxed)) {
                speak_one(&narrator, server, cache, one)?;
                let done = done.fetch_add(1, Ordering::Relaxed) + 1;
                self.told(narrated_line(done, count), false);
            }
            Ok(())
        };
        // After an error, the sentences that run end, and no other one starts.
        let work = || work().inspect_err(|_| next.store(count, Ordering::Relaxed));
        let own = |(_, key): &(String, SpeechKey)| key.voice == default_voice(language);
        let most = if missing.iter().all(own) {
            self.kept.gate.places()
        } else {
            self.own.speech_requests_at_once.get() as usize
        };
        thread::scope(|scope| {
            let threads: Vec<_> =
                (0..most.min(count)).map(|_| scope.spawn(|| guarded(work))).collect();
            let end = |thread: thread::ScopedJoinHandle<'_, _>| {
                thread.join().unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            };
            threads.into_iter().map(end).collect::<Vec<_>>().into_iter().collect()
        })
    }
}

/// Puts the speech `hash` into `cache`. The speech server gives a sound with no word times: they come from the speech of the
/// voice of this computer.
fn speak_one(
    narrator: &Narrator,
    server: Option<&SpeechServer>,
    cache: &SpeechCache,
    (hash, key): &(String, SpeechKey),
) -> Result<(), Failed> {
    let SpeechKey { language, sentence, voice, .. } = key;
    if voice == default_voice(*language) {
        narrator.sentence(sentence)?;
        return Ok(());
    }
    let server =
        server.ok_or_else(|| Failed::Isolate(format!("this computer cannot speak {voice}")))?;
    let sound = server.sound(voice, &sentence.plain)?;
    let speech = warped(&speech_wav(&sound)?, &sentence.plain, &narrator.sentence(sentence)?)?;
    write_first(&*cache.files, &cache.folder.join(hash), &bytes(&speech))?;
    Ok(())
}

pub(super) fn narrated_line(done: usize, count: usize) -> String {
    format!("narrated {done}/{count} sentences")
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File, FileTimes};
    use std::time::{Duration, SystemTime};

    use aula_results::{BUILT_IN, clean, storage};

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
        clean(&storage(asset_cache.path(), &BUILT_IN), SystemTime::now(), &aula_results::Disk)
            .unwrap();
        assert!(cache.folder.join("found").exists());
        assert!(!cache.folder.join("other").exists());
    }
}
