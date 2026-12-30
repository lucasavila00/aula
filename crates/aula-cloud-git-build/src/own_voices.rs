//! The voices of aula, for a program that knows only the contract of the speech server (`docs/contracts/speech-server.md`).
//! This server speaks them itself, with the code of a build (`voice` of `crates/aula-narration`), in the asset cache of the builds. So a
//! sentence has the sound and the file that a build of this version gives it.
//!
//! The sentences that run at the same time are those that the cores and the free memory of the server permit
//! (`crates/cached-dag`). They cost nothing, so no row has them.
//!
//! Each sentence is a task of the server, so it is spoken also when nobody waits for it. A request for a sentence that has a
//! task waits for that task. At a stop of the server, the tasks end.
//!
//! The first sentence of a voice gets its model files from the web app, as a build does. They stay in the volume `builds`.

use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Write as _};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::runner::Install;
use aula_cdn::HostedFile;
use aula_contract::{NarrationLanguage, SpokenSentence, WordSounds};
use aula_diagnostic::{Diagnostic, causes};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::one_sentence;
use aula_narration::speech::SentenceSpeech;
use aula_narration::stored;
use aula_narration::voice::{Models, SENTENCE_MEMORY, Voice, g2p_file, weight_file};
use cached_dag::{Claim, Disk, Error, LockFiles, Node, Queue, Runner, claim_as, machine};
use futures_util::FutureExt as _;
use futures_util::future::{BoxFuture, Shared};
use reqwest::Client;
use sha2::{Digest as _, Sha256};
use tokio::sync::watch;

use crate::config::Limits;

/// The memory of this server with no sentence: the server, and the models of all the voices of aula.
const NO_WORK: u64 = 400 << 20;

/// The WAV file of a sentence, or why there is none.
type Spoken = Result<Vec<u8>, Failed>;

/// What speaks the voices of aula.
pub struct OwnVoices {
    http: Client,
    /// The origin of the web app, which has the model files.
    app: String,
    /// The asset cache of the builds.
    cache: PathBuf,
    models: Arc<Models>,
    runner: Runner<Sentence>,
    /// The sentences that have a task, by their file.
    coming: Mutex<HashMap<PathBuf, Shared<BoxFuture<'static, Spoken>>>>,
    /// Whether the server stops.
    stopping: watch::Receiver<bool>,
}

/// A sentence in `coming`. The drop, at the end of its task, removes it.
struct Coming {
    voices: Arc<OwnVoices>,
    file: PathBuf,
}

impl Drop for Coming {
    fn drop(&mut self) {
        self.voices.coming().remove(&self.file);
    }
}

/// Why there is no speech.
#[derive(Clone)]
pub enum Failed {
    /// The voice cannot speak this text.
    Refused(Diagnostic),
    /// The web app did not give the model files.
    NoModel(String),
    /// A defect of aula, or an error of the disk.
    Broken(String),
    /// The server stops.
    Stopped,
}

impl From<Error> for Failed {
    fn from(error: Error) -> Self {
        Self::Broken(match error {
            Error::TooLarge(large) => format!("no memory for {}", large.what),
            // The panic is in the log.
            Error::Panic(_) => "a defect of aula: a sentence panicked".to_owned(),
            Error::File(why) => why,
        })
    }
}

/// A sentence to speak: the one node of the graph.
struct Sentence {
    voice: Voice,
    sentence: SpokenSentence,
}

impl Node for Sentence {
    type Context = Arc<Models>;
    /// They start in the order in which they came.
    type Place = ();
    type Output = SentenceSpeech;
    type Failed = Failed;

    fn name(&self) -> &'static str {
        "a sentence"
    }

    fn layer(&self) -> u8 {
        0
    }

    fn memory(&self) -> u64 {
        SENTENCE_MEMORY
    }

    fn file(&self, _: &Arc<Models>) -> Option<PathBuf> {
        Some(self.voice.speech_file(&self.sentence))
    }

    fn bytes(speech: &SentenceSpeech) -> Result<Option<Vec<u8>>, Failed> {
        Ok(Some(stored::bytes(speech)))
    }

    fn read(&self, bytes: &[u8]) -> Result<SentenceSpeech, Failed> {
        stored::read(bytes).map_err(|error| Failed::Broken(error.message))
    }

    fn run(&mut self, models: &Arc<Models>) -> Result<SentenceSpeech, Failed> {
        // The model files are there, so an error is of the text.
        let spoken = self.voice.speech(&self.sentence).map_err(Failed::Refused);
        // Most of the time, no other sentence comes: this server does not keep the memory of this one.
        models.trim();
        Ok(spoken?.speech)
    }
}

impl OwnVoices {
    /// Those of the builds of `install`, on the memory that its builds and exports do not use. `stopping` says when the server
    /// stops.
    pub fn open(
        install: &Install,
        limits: &Limits,
        stopping: watch::Receiver<bool>,
    ) -> io::Result<Self> {
        let of_builds =
            u64::from(limits.builds_at_once.get()) * limits.max_memory_gigabytes.bytes();
        let free = machine::most_memory().saturating_sub(of_builds);
        // One sentence at a time always has a place.
        let memory = free.max(NO_WORK + SENTENCE_MEMORY);
        let queue = Arc::new(Queue::new(machine::cores()? as usize, memory, NO_WORK));
        let models = Arc::<Models>::default();
        Ok(Self {
            http: install.http.clone(),
            app: install.app.origin().ascii_serialization(),
            cache: install.cache.clone(),
            runner: Runner::new(&queue, 0, Arc::new(Disk), Arc::clone(&models)),
            models,
            coming: Mutex::default(),
            stopping,
        })
    }

    /// Each change of the map is one statement, so a panic leaves it whole.
    fn coming(&self) -> MutexGuard<'_, HashMap<PathBuf, Shared<BoxFuture<'static, Spoken>>>> {
        self.coming.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The WAV file of `text`, with the sounds `ipa`, by the voice of `language`. A drop of the future ends only this wait: the sentence keeps its
    /// place in the queue, and the next request finds its task or its file.
    pub async fn speech(
        self: &Arc<Self>,
        language: NarrationLanguage,
        text: &str,
        ipa: &[WordSounds],
    ) -> Spoken {
        let sentence = one_sentence(text, ipa, FrontEnd::of(language));
        let sentence = sentence.map_err(Failed::Refused)?;
        let (models, files) = (Arc::clone(&self.models), Arc::new(Disk));
        let voice = Voice::new(language, self.cache.clone(), models, files);
        let file = voice.speech_file(&sentence);
        let task = || {
            let coming = Coming { voices: Arc::clone(self), file: file.clone() };
            let task = tokio::spawn(async move {
                let voices = &coming.voices;
                let mut stopping = voices.stopping.clone();
                tokio::select! {
                    biased;
                    _ = stopping.wait_for(|stops| *stops) => Err(Failed::Stopped),
                    spoken = voices.speak(language, Sentence { voice, sentence }) => spoken,
                }
            });
            let spoken = task
                .map(|done| done.unwrap_or_else(|panic| Err(Failed::Broken(panic.to_string()))));
            spoken.boxed().shared()
        };
        // The task needs the map to remove its sentence, so it cannot do that before this puts it there.
        let spoken = self.coming().entry(file.clone()).or_insert_with(task).clone();
        spoken.await
    }

    /// Speaks `sentence`, of the voice of `language`, in its turn. The drop of the future ends the wait and a download. A
    /// sentence that runs then goes on to its end, and its file stays.
    async fn speak(&self, language: NarrationLanguage, sentence: Sentence) -> Spoken {
        for file in [g2p_file, weight_file] {
            self.get(file(language, Some(&self.app))).await?;
        }
        Ok(stored::wav(&self.runner.run((), sentence).await?))
    }

    /// Puts the model file `file` in the asset cache when it is not there.
    async fn get(&self, file: HostedFile) -> Result<(), Failed> {
        let path = self.cache.join(file.cache_path());
        let files: Arc<dyn LockFiles> = Arc::new(Disk);
        let free = async || Ok::<_, Failed>(());
        let making = match claim_as(&files, &path, || File::open(&path), free).await? {
            Claim::Here(_) => return Ok(()),
            Claim::Own(making, ()) => making,
        };
        let url = file.url();
        let lost = |why: String| Failed::NoModel(format!("no file {url}: {why}"));
        let answer = self.http.get(&url).send().await;
        let mut answer = answer
            .and_then(reqwest::Response::error_for_status)
            .map_err(|error| lost(causes(&error.without_url())))?;
        let (mut hash, mut written) = (Sha256::new(), making.file()?);
        while let Some(bytes) =
            answer.chunk().await.map_err(|error| lost(causes(&error.without_url())))?
        {
            hash.update(&bytes);
            written.write_all(&bytes).map_err(|error| Failed::Broken(error.to_string()))?;
        }
        if format!("{:x}", hash.finalize()) != file.sha256 {
            return Err(lost("it has the wrong SHA-256".to_owned()));
        }
        Ok(making.finish()?)
    }
}
