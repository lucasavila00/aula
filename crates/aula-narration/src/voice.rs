//! The voices of aula in a program ([ADR 21](../../docs/adr/21-every-boundary-is-chosen.md)): the readings of a text, the
//! speech and the times of a sentence, and the files that keep them in the asset cache. A caller sees no model.
//!
//! Two programs speak: the `aula` program (`crates/aula-runtime`), and the git + build server of aula-cloud
//! (`crates/aula-cloud-git-build`). A sentence has the same samples and the same file in the two.
//!
//! It starts no thread, gets no file from the network, and does not decide how many sentences run at the same time. The
//! caller does this:
//!
//! 1. It gets `g2p_file` and `weight_file` of the language, and puts them in the asset cache.
//! 2. It keeps one `Models`. The first sentence reads a model, and all the sentences of the process use the same weights. Each
//!    sentence that runs at the same time as another one has a work space of its own.
//! 3. It calls `LiveVoice::read` for each part of a text and `LiveVoice::speech` for each sentence, with `SENTENCE_MEMORY` of free memory.

use std::collections::HashMap;
use std::hash::Hash;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_contract::NarrationLanguage;
use aula_contract::asset_cache::{MEASURED_FOLDER, SPEECH_FOLDER};
use aula_diagnostic::Diagnostic;
use cached_dag::{LockFiles, kept_file};

use crate::models::{TextModel, VoiceModel, failed, g2p_file, weight_file};
use crate::script::{ChapterScript, SpokenSentence, VideoText};
use crate::speech::{Frames, MeasuredSentence, ModelInput, SentenceSpeech, SentenceTime, predict};
use crate::stored::{self, SpeechKey};

/// The memory of the voice for one sentence, or for a part of the script: the models are there already.
pub const SENTENCE_MEMORY: u64 = 150 << 20;

/// No code panics while it has the lock of a value that is half changed.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl SpeechKey {
    /// The file of the speech in the asset cache `cache`.
    #[must_use]
    pub fn speech_file(&self, cache: &Path) -> PathBuf {
        kept_file(&cache.join(SPEECH_FOLDER), self)
    }

    /// The file of the measures of the speech in the asset cache `cache`. It has the name of the file of the speech, in another
    /// folder.
    #[must_use]
    pub fn measured_file(&self, cache: &Path) -> PathBuf {
        kept_file(&cache.join(MEASURED_FOLDER), self)
    }
}

/// The models of a process.
#[derive(Default)]
pub struct Models {
    /// By the path of the file in its asset cache, which has the SHA-256 of the content: two asset caches use one model.
    voices: ByKey<String, VoiceModel>,
    g2ps: ByKey<NarrationLanguage, TextModel>,
}

/// The place of each model. It is empty until a call read the model.
type ByKey<K, M> = Mutex<HashMap<K, Arc<Mutex<Option<Arc<Pool<M>>>>>>>;

/// A model with its work space.
trait Model: Sized {
    /// One with the same weights in memory and a work space of its own.
    fn another(&self) -> Self;
}

impl Model for VoiceModel {
    fn another(&self) -> Self {
        Self(self.0.another())
    }
}

impl Model for TextModel {
    fn another(&self) -> Self {
        Self { front_end: self.front_end, g2p: self.g2p.another() }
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

/// The live voice of a language, for a thread.
pub struct LiveVoice {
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

impl LiveVoice {
    /// That of `language`, whose model files are in the asset cache `cache`. `files` reaches this folder.
    #[must_use]
    pub fn new(
        language: NarrationLanguage,
        cache: PathBuf,
        models: Arc<Models>,
        files: Arc<dyn LockFiles>,
    ) -> Self {
        let g2p = g2p_file(language, None).cache_path();
        let weights = weight_file(language, None).cache_path();
        Self { language, g2p, weights, cache, models, files }
    }

    /// The file of the speech of `sentence`.
    #[must_use]
    pub fn speech_file(&self, sentence: &SpokenSentence) -> PathBuf {
        SpeechKey::live(self.language, sentence).speech_file(&self.cache)
    }

    /// The file of the measures of the speech of `sentence`.
    #[must_use]
    pub fn measured_file(&self, sentence: &SpokenSentence) -> PathBuf {
        SpeechKey::live(self.language, sentence).measured_file(&self.cache)
    }

    /// Reads the part `part` of `text`: 0 is the title. [`VideoText::script`] makes the script of all of them.
    ///
    /// # Errors
    ///
    /// The G2P cannot be read, or the voice when nobody speaks the card of the part. A problem of the text is in the part.
    pub fn read(&self, text: &VideoText, part: usize) -> Result<ChapterScript, Diagnostic> {
        self.reads(|model| text.read(part, &mut model.reader(), &mut |call| self.frames(call)))
    }

    /// Does `work` with the text model.
    pub(crate) fn reads<T>(
        &self,
        work: impl FnOnce(&mut TextModel) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        let load = || TextModel::new(self.language, &self.file(&self.g2p)?);
        with(&self.models.g2ps, self.language, load, work)
    }

    /// Does `work` with the voice model.
    fn runs<T>(
        &self,
        work: impl FnOnce(&mut VoiceModel) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        let load = || VoiceModel::new(self.language, &self.file(&self.weights)?);
        with(&self.models.voices, self.weights.clone(), load, work)
    }

    /// The bytes of the model file `file` of the asset cache.
    fn file(&self, file: &str) -> Result<Vec<u8>, Diagnostic> {
        let file = self.cache.join(file);
        let failed = |error| failed(&format!("cannot read {}: {error}", file.display()));
        self.files.read(&file).map_err(failed)
    }

    /// The speech of `sentence`, which the model speaks.
    ///
    /// # Errors
    ///
    /// The model cannot be read, or it cannot speak the sentence.
    pub fn speech(&self, sentence: &SpokenSentence) -> Result<SentenceSpeech, Diagnostic> {
        self.reads(|text| {
            text.speech(sentence, |call| self.runs(|voice| voice.speak(call, sentence)))
        })
    }

    /// The measures of the speech of `sentence`: of its stored speech, or else of one that the model speaks now.
    ///
    /// # Errors
    ///
    /// The stored speech cannot be read, or as [`Self::speech`].
    pub fn measures(&self, sentence: &SpokenSentence) -> Result<MeasuredSentence, Diagnostic> {
        let file = self.speech_file(sentence);
        let stored = match self.files.read(&file) {
            Ok(bytes) => MeasuredSentence::of(stored::read(&bytes)?),
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => return Err(failed(&format!("cannot read {}: {error}", file.display()))),
        };
        if let Some(measures) = stored {
            return Ok(measures);
        }
        let spoken = MeasuredSentence::of(self.speech(sentence)?);
        Ok(spoken.expect("the speech of a model has what the browser needs"))
    }

    /// The predicted time of `sentence`, which the model gives.
    ///
    /// # Errors
    ///
    /// As [`Self::speech`].
    pub fn time(&self, sentence: &SpokenSentence) -> Result<SentenceTime, Diagnostic> {
        self.reads(|text| predict(&mut text.reader(), sentence, |call| self.frames(call)))
    }

    /// The frames of the tokens of `call`, with no sound.
    fn frames(&self, call: &ModelInput) -> Result<Frames, Diagnostic> {
        self.runs(|VoiceModel(engine)| {
            let rate = engine.rate();
            let frames = engine.durations(&call.tokens, &call.options());
            let tokens = frames.map_err(|error| failed(&error))?.to_vec();
            Ok(Frames { tokens, rate })
        })
    }
}
