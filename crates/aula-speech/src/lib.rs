//! The voices of aula in native code ([ADR 21](../../docs/adr/21-every-boundary-is-chosen.md)): their models, the speech and
//! the times of a sentence, and the file that keeps the speech in the asset cache.
//!
//! It is a separate crate because two programs speak: the `aula` program (`crates/aula-runtime`), and the git + build server of
//! aula-cloud (`crates/aula-cloud-git-build`), which does not have the runtime of the commands. So a sentence has the same
//! samples and the same file in the two.
//!
//! It starts no thread, gets no file from the network, and does not decide how many sentences run at the same time. The
//! caller does this:
//!
//! 1. It gets `g2p_file` and `weight_file` of the language, and puts them in the asset cache.
//! 2. It keeps one `Models`. The first sentence reads a model, and all the sentences of the process use the same weights. Each
//!    sentence that runs at the same time as another one has a work space of its own.
//! 3. It calls `Voice::speech` for each sentence, with `SENTENCE_MEMORY` of free memory.

use std::collections::HashMap;
use std::hash::Hash;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_cdn::{HostedFile, hosted_file};
use aula_contract::{NarrationLanguage, PinnedFile, SpokenSentence};
use aula_diagnostic::Diagnostic;
use aula_narration::lexicon::FrontEnd;
use aula_narration::speech::{self, Call, Frames, Said, SentenceTime, SpokenSpeech, g2p_name};
use aula_narration::stored::SpeechKey;
use aula_narration::text::{Reader, check_symbols};
use aula_script::pace::speech_by_level;
use aula_voice_g2p::neural::NeuralG2p;
use aula_voice_tts::Engine;
use aula_voices::text_models::text_model;
use aula_voices::voice_files;
use cached_dag::results::SPEECH_FOLDER;
use cached_dag::{LockFiles, kept_file};

/// The memory of the voice for one sentence, or for a part of the script: the models are there already.
pub const SENTENCE_MEMORY: u64 = 120 << 20;

/// The first one of `files`, which each language has. `cloud` is the origin of the aula-cloud install that has it.
fn first(mut files: Vec<PinnedFile>, cloud: Option<&str>) -> HostedFile {
    hosted_file(&files.swap_remove(0), cloud)
}

/// The model file of the G2P of `language`. The other files of a text model are its licenses.
#[must_use]
pub fn g2p_file(language: NarrationLanguage, cloud: Option<&str>) -> HostedFile {
    first(text_model(language), cloud)
}

/// The weight file of the voice of `language`.
#[must_use]
pub fn weight_file(language: NarrationLanguage, cloud: Option<&str>) -> HostedFile {
    first(voice_files(language), cloud)
}

/// No code panics while it has the lock of a value that is half changed.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The models of a process.
#[derive(Default)]
pub struct Models {
    /// By the path of the file in its asset cache, which has the SHA-256 of the content: two asset caches use one model.
    voices: ByKey<String, Engine>,
    g2ps: ByKey<NarrationLanguage, NeuralG2p>,
}

/// The place of each model. It is empty until a call read the model.
type ByKey<K, M> = Mutex<HashMap<K, Arc<Mutex<Option<Arc<Pool<M>>>>>>>;

/// A model with its work space.
trait Model: Sized {
    /// One with the same weights in memory and a work space of its own.
    fn another(&self) -> Self;
}

impl Model for Engine {
    fn another(&self) -> Self {
        self.another()
    }
}

impl Model for NeuralG2p {
    fn another(&self) -> Self {
        self.another()
    }
}

/// One model, and the work spaces of the calls that ran at the same time.
struct Pool<M> {
    first: M,
    free: Mutex<Vec<M>>,
}

impl<M: Model> Pool<M> {
    /// Does `call` in a work space.
    fn with<T>(&self, call: impl FnOnce(&mut M) -> T) -> T {
        let free = lock(&self.free).pop();
        let mut model = free.unwrap_or_else(|| self.first.another());
        let made = call(&mut model);
        lock(&self.free).push(model);
        made
    }
}

/// Does `call` with the model `key` of `models`, which `load` reads the first time. The other calls wait for it. After an
/// error of `load`, the next call reads the model again.
fn with<K: Eq + Hash, M: Model, T, E>(
    models: &ByKey<K, M>,
    key: K,
    load: impl FnOnce() -> Result<M, E>,
    call: impl FnOnce(&mut M) -> Result<T, E>,
) -> Result<T, E> {
    let place = Arc::clone(lock(models).entry(key).or_default());
    let mut place = lock(&place);
    let pool = match &*place {
        Some(pool) => Arc::clone(pool),
        None => {
            let first = load()?;
            Arc::clone(place.insert(Arc::new(Pool { first, free: Mutex::default() })))
        }
    };
    drop(place);
    pool.with(call)
}

/// Drops the work spaces of the models that are loaded.
fn trim<K, M>(models: &ByKey<K, M>) {
    for place in lock(models).values() {
        if let Some(pool) = &*lock(place) {
            lock(&pool.free).clear();
        }
    }
}

impl Models {
    /// Drops the work spaces that no call uses.
    pub fn trim(&self) {
        trim(&self.voices);
        trim(&self.g2ps);
    }
}

fn failed(error: &impl ToString) -> Diagnostic {
    Diagnostic::error(error.to_string())
}

/// The bytes of the model file `file`.
fn read(files: &dyn LockFiles, file: &Path) -> Result<Vec<u8>, Diagnostic> {
    files.read(file).map_err(|error| failed(&format!("cannot read {}: {error}", file.display())))
}

/// The G2P of `language` in the model file `file`.
///
/// # Errors
///
/// The file is not there, or it is not a G2P of the language.
pub fn new_g2p(
    files: &dyn LockFiles,
    language: NarrationLanguage,
    file: &Path,
) -> Result<NeuralG2p, Diagnostic> {
    let front_end = FrontEnd::of(language);
    let g2p = NeuralG2p::new(front_end.language(), &read(files, file)?);
    let g2p = g2p.map_err(|error| failed(&error))?;
    check_symbols(front_end, g2p.symbols()).map_err(|error| failed(&error.message))?;
    Ok(g2p)
}

/// The live voice of a language, for a thread.
pub struct Voice {
    /// The language.
    pub language: NarrationLanguage,
    /// The paths of the model files of the G2P and of the voice in the asset cache.
    g2p: String,
    weights: String,
    /// The asset cache.
    cache: PathBuf,
    models: Arc<Models>,
    /// Those of the asset cache.
    files: Arc<dyn LockFiles>,
}

impl Voice {
    /// That of `language`, whose model files are in the asset cache `cache`. `files` reaches this folder.
    #[must_use]
    pub fn new(
        language: NarrationLanguage,
        cache: PathBuf,
        models: Arc<Models>,
        files: Arc<dyn LockFiles>,
    ) -> Self {
        let g2p = g2p_file(language, None).path;
        let weights = weight_file(language, None).path;
        Self { language, g2p, weights, cache, models, files }
    }

    /// The file of the speech of `sentence`.
    #[must_use]
    pub fn speech_file(&self, sentence: &SpokenSentence) -> PathBuf {
        kept_file(&self.cache.join(SPEECH_FOLDER), &SpeechKey::live(self.language, sentence))
    }

    /// Does `work` with the G2P of the language.
    ///
    /// # Errors
    ///
    /// That of `work`, or the G2P cannot be read.
    pub fn reads<T>(
        &self,
        work: impl FnOnce(&mut Reader<'_>) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        let load = || new_g2p(&*self.files, self.language, &self.cache.join(&self.g2p));
        with(&self.models.g2ps, self.language, load, |g2p| {
            work(&mut Reader { front_end: FrontEnd::of(self.language), g2p })
        })
    }

    /// Does `work` with the voice model.
    fn runs<T>(
        &self,
        work: impl FnOnce(&mut Engine) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        let load = || {
            let weights = read(&*self.files, &self.cache.join(&self.weights))?;
            let engine = Engine::new(&weights).map_err(|error| failed(&error))?;
            engine.check_g2p(g2p_name(self.language)).map_err(|error| failed(&error))?;
            Ok(engine)
        };
        with(&self.models.voices, self.weights.clone(), load, work)
    }

    /// The speech of `sentence`, which the model speaks.
    ///
    /// # Errors
    ///
    /// The model cannot be read, or it cannot speak the sentence.
    pub fn speech(&self, sentence: &SpokenSentence) -> Result<SpokenSpeech, Diagnostic> {
        let model = |call: &Call| {
            self.runs(|engine| {
                let spoken = engine.speak(&call.tokens, &call.options());
                let spoken = spoken.map_err(|error| failed(&error))?;
                let equalize = |samples: &mut [f32]| engine.equalize(samples);
                let rate = engine.rate();
                let hertz = rate.hertz().into();
                let (samples, sound) =
                    speech_by_level(&spoken.audio, &sentence.plain, hertz, equalize)
                        .map_err(|error| failed(&error))?;
                Ok(Said { samples, sound, frames: Frames { tokens: spoken.durations, rate } })
            })
        };
        self.reads(|reader| speech::speak(reader, sentence, model))
    }

    /// The predicted time of `sentence`, which the model gives.
    ///
    /// # Errors
    ///
    /// As [`Self::speech`].
    pub fn time(&self, sentence: &SpokenSentence) -> Result<SentenceTime, Diagnostic> {
        let model = |call: &Call| {
            self.runs(|engine| {
                let rate = engine.rate();
                let frames = engine.durations(&call.tokens, &call.options());
                let tokens = frames.map_err(|error| failed(&error))?.to_vec();
                Ok(Frames { tokens, rate })
            })
        };
        self.reads(|reader| speech::predict(reader, sentence, model))
    }
}

#[cfg(test)]
mod tests {
    use std::env;

    use super::*;

    #[test]
    fn two_asset_caches_use_one_model() {
        let own = env::var_os("AULA_CACHE").map_or_else(
            || {
                PathBuf::from(env::var_os("HOME").expect("a home folder"))
                    .join(".cache/aula/assets")
            },
            PathBuf::from,
        );
        let models = Arc::<Models>::default();
        let time = |cache: PathBuf| {
            let files = Arc::new(cached_dag::Disk);
            let voice = Voice::new(NarrationLanguage::En, cache, Arc::clone(&models), files);
            let words = vec!["Go.".to_owned()];
            let sentence = SpokenSentence { ipa: vec![], plain: "Go.".to_owned(), words };
            voice.time(&sentence).map(|time| format!("{time:?}")).expect("the model is there")
        };
        // The second cache has no file: a voice that reads a model again gives an error.
        assert_eq!(time(own), time("/nonexistent".into()));
    }
}
