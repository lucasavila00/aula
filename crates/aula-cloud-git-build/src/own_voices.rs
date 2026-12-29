//! The voices of aula, for a program that knows only the contract of the speech server (`docs/contracts/speech-server.md`).
//! This server speaks them itself, with the code of a build (`crates/aula-speech`), in the asset cache of the builds. So a
//! sentence has the sound and the file that a build of this version gives it.
//!
//! The sentences that run at the same time are those that the cores and the free memory of the server permit
//! (`crates/cached-dag`). They cost nothing, so no row has them.
//!
//! The first sentence of a voice gets its model files from the web app, as a build does. They stay in the volume `builds`.

use std::fs::File;
use std::io::{self, Write as _};
use std::path::PathBuf;
use std::sync::Arc;

use aula_cloud_build::Install;
use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_diagnostic::{Diagnostic, causes};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::one_sentence;
use aula_narration::speech::SentenceSpeech;
use aula_narration::stored;
use aula_site::HostedFile;
use aula_speech::{Models, SENTENCE_MEMORY, Voice, g2p_file, weight_file};
use cached_dag::{Claim, Disk, Error, LockFiles, Node, Queue, Runner, claim_as};
use reqwest::Client;
use sha2::{Digest as _, Sha256};

use crate::settings::Limits;

/// The memory of this server with no sentence: the server, and the models of all the voices of aula.
const NO_WORK: u64 = 400 << 20;

/// What speaks the voices of aula.
pub struct OwnVoices {
    http: Client,
    /// The origin of the web app, which has the model files.
    app: String,
    /// The asset cache of the builds.
    cache: PathBuf,
    models: Arc<Models>,
    runner: Runner<Sentence>,
}

/// Why there is no speech.
pub enum Failed {
    /// The voice cannot speak this text.
    Refused(Diagnostic),
    /// The web app did not give the model files.
    NoModel(String),
    /// A defect of aula, or an error of the disk.
    Broken(String),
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
    /// Those of the builds of `install`, on the memory that its builds and exports do not use.
    pub fn open(install: &Install, limits: &Limits) -> io::Result<Self> {
        let of_builds =
            u64::from(limits.builds_at_once.get()) * limits.max_memory_gigabytes.bytes();
        let free = aula_machine::most_memory().saturating_sub(of_builds);
        // One sentence at a time always has a place.
        let memory = free.max(NO_WORK + SENTENCE_MEMORY);
        let queue = Arc::new(Queue::new(aula_machine::cores()? as usize, memory, NO_WORK));
        let models = Arc::<Models>::default();
        Ok(Self {
            http: install.http.clone(),
            app: install.app.origin().ascii_serialization(),
            cache: install.cache.clone(),
            runner: Runner::new(&queue, 0, Arc::new(Disk), Arc::clone(&models)),
            models,
        })
    }

    /// The WAV file of `text` by the voice of `language`. A drop of the future ends the wait of the sentence. A sentence that
    /// runs then, and a download, go on to their end: the next request finds the file.
    pub async fn speech(&self, language: NarrationLanguage, text: &str) -> Result<Vec<u8>, Failed> {
        let sentence = one_sentence(text, FrontEnd::of(language)).map_err(Failed::Refused)?;
        for file in [g2p_file, weight_file] {
            self.get(file(language, Some(&self.app))).await?;
        }
        let (models, files) = (Arc::clone(&self.models), Arc::new(Disk));
        let voice = Voice::new(language, self.cache.clone(), models, files);
        let speech = self.runner.run((), Sentence { voice, sentence }).await?;
        Ok(stored::wav(&speech))
    }

    /// Puts the model file `file` in the asset cache when it is not there.
    async fn get(&self, file: HostedFile) -> Result<(), Failed> {
        let path = self.cache.join(&file.path);
        let files: Arc<dyn LockFiles> = Arc::new(Disk);
        let free = async || Ok::<_, Failed>(());
        let making = match claim_as(&files, &path, || File::open(&path), free).await? {
            Claim::Here(_) => return Ok(()),
            Claim::Own(making, ()) => making,
        };
        let http = self.http.clone();
        let download = tokio::spawn(async move {
            let lost = |why: String| Failed::NoModel(format!("no file {}: {why}", file.url));
            let answer = http.get(&file.url).send().await;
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
        });
        download.await.map_err(|panic| Failed::Broken(panic.to_string()))?
    }
}
