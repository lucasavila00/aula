//! The voice of aula and its G2P in native code (ADR 21): the speech and the times of a text (`aula-narration`), with the
//! files of the asset cache. A run first gets each model file that is not there (`hosted`). The first call reads a model, and
//! all the runs of the process use the same weights. Each call that runs at the same time as another one has a work space of
//! its own.

use std::cell::Cell;
use std::collections::HashMap;
use std::hash::Hash;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_contract::{NarrationLanguage, PinnedFile, SpokenSentence};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::cue::{CueTime, MeasuredCue, measured, time};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::{Cue, Lexicon, Script, VideoText};
use aula_narration::speech::{self, Said, SentenceSpeech, SentenceTime, SpokenSpeech, g2p_name};
use aula_narration::stored::{Cache, Stored};
use aula_narration::text::{Reader, check_symbols};
use aula_script::pace::speech_by_level;
use aula_site::catalog::voice_files;
use aula_site::text_models::text_model;
use aula_site::{HostedFile, hosted_file};
use aula_voice_g2p::neural::NeuralG2p;
use aula_voice_tts::{Engine, Options, SAMPLE_RATE};
use serde::Deserialize;

use crate::chapters::Failed;
use crate::host::{Failure, read, write_whole};
use crate::hosted::{self, Arrival, get_alone};
use crate::kept::Kept;
use crate::order::Order;
use crate::run::State;
use crate::runner::{Runner, in_order};
use crate::{Files, Host};

/// The memory of the voice for one sentence, or for a part of the script: the models are there already.
pub const SENTENCE_MEMORY: u64 = 56 << 20;

/// The models of a process.
#[derive(Default)]
pub struct Models {
    /// By the path of the file.
    voices: ByKey<PathBuf, Engine>,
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

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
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

fn failed(error: &impl ToString) -> Failure {
    error.to_string().into()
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

/// The G2P of `language` in the model file `file`.
fn new_g2p(
    files: &dyn Files,
    language: NarrationLanguage,
    file: &Path,
) -> Result<NeuralG2p, Failure> {
    let front_end = FrontEnd::of(language);
    let g2p = NeuralG2p::new(front_end.language(), &read(files, &file.to_string_lossy())?)?;
    check_symbols(front_end, g2p.symbols()).map_err(|error| error.message)?;
    Ok(g2p)
}

/// A language, which has one G2P and one live voice.
#[derive(Deserialize)]
pub(crate) struct VoiceCall {
    pub language: NarrationLanguage,
    /// The origin of the aula-cloud install that has the model files.
    pub cloud: Option<String>,
}

impl VoiceCall {
    /// The first one of `files`, which each language has.
    fn first(&self, mut files: Vec<PinnedFile>) -> HostedFile {
        hosted_file(&files.swap_remove(0), self.cloud.as_deref())
    }

    /// The model file of the G2P. The other files of a text model are its licenses.
    pub fn g2p(&self) -> HostedFile {
        self.first(text_model(self.language))
    }

    /// The weight file of the voice.
    fn weights(&self) -> HostedFile {
        self.first(voice_files(self.language))
    }
}

/// The live voice of a language, for a thread.
pub struct Voice {
    pub language: NarrationLanguage,
    /// The paths of the model files of the G2P and of the voice.
    pub g2p: PathBuf,
    pub weights: PathBuf,
    /// The asset cache.
    pub cache: PathBuf,
    /// The version of aula.
    pub version: Arc<str>,
    pub kept: Arc<Kept>,
    /// Those of the asset cache.
    pub files: Arc<dyn Files>,
}

fn problem(failure: Failure) -> Diagnostic {
    Diagnostic::error(failure.message)
}

impl Voice {
    fn new(State { hosted, version, kept, .. }: &State, call: &VoiceCall) -> Self {
        Self {
            language: call.language,
            g2p: hosted.path(&call.g2p()),
            weights: hosted.path(&call.weights()),
            cache: hosted.folder.clone(),
            version: Arc::clone(version),
            kept: Arc::clone(kept),
            files: Arc::clone(&hosted.files),
        }
    }

    fn cache(&self) -> Cache<'_> {
        Cache { folder: &self.cache, version: &self.version, language: self.language }
    }

    /// The value of the file `path`, or `None` when it is not there.
    fn kept<T: Stored>(&self, path: &Path) -> Result<Option<T>, Diagnostic> {
        let failed =
            |why: &str| Diagnostic::error(format!("read {} failed: {why}", path.display()));
        match self.files.read(path) {
            Ok(bytes) => T::from_bytes(&bytes).map(Some).map_err(|error| failed(&error.message)),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(failed(&error.to_string())),
        }
    }

    /// Writes `made` to the file `path`, and gives it as the file has it: the first run and the next ones have the same
    /// value.
    fn keep<T: Stored>(&self, path: &Path, made: &T) -> Result<T, Diagnostic> {
        let bytes = made.to_bytes();
        write_whole(&*self.files, path, &bytes).map_err(problem)?;
        T::from_bytes(&bytes)
    }

    /// Does `work` with the G2P of the language.
    pub fn reads<T>(
        &self,
        work: impl FnOnce(&mut Reader<'_>) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        let load = || new_g2p(&*self.files, self.language, &self.g2p).map_err(problem);
        with(&self.kept.models.g2ps, self.language, load, |g2p| {
            work(&mut Reader { front_end: FrontEnd::of(self.language), g2p })
        })
    }

    /// Does `work` with the voice model.
    fn runs<T>(
        &self,
        work: impl FnOnce(&mut Engine) -> Result<T, Failure>,
    ) -> Result<T, Diagnostic> {
        let load = || {
            let engine = Engine::new(&read(&*self.files, &self.weights.to_string_lossy())?)
                .map_err(|error| failed(&error))?;
            engine.check_g2p(g2p_name(self.language)).map_err(|error| failed(&error))?;
            Ok(engine)
        };
        with(&self.kept.models.voices, self.weights.clone(), load, work).map_err(problem)
    }

    /// The speech of `sentence`, which the model speaks.
    pub fn speech(&self, sentence: &SpokenSentence) -> Result<SpokenSpeech, Diagnostic> {
        let model = |tokens: &[u32]| {
            self.runs(|engine| {
                let spoken = engine.speak(tokens, &Options::default());
                let spoken = spoken.map_err(|error| failed(&error))?;
                let equalize = |samples: &mut [f32]| engine.equalize(samples);
                let (samples, sound) =
                    speech_by_level(&spoken.audio, &sentence.plain, SAMPLE_RATE.into(), equalize)?;
                Ok(Said { samples, sound, frames: spoken.durations })
            })
        };
        self.reads(|reader| speech::speak(reader, sentence, model))
    }

    /// The speech of `sentence`: the kept one, or that of the model.
    fn kept_speech(&self, sentence: &SpokenSentence) -> Result<SentenceSpeech, Diagnostic> {
        let file = self.cache().speech(sentence);
        match self.kept(&file)? {
            Some(kept) => Ok(kept),
            None => self.keep(&file, &self.speech(sentence)?.speech),
        }
    }

    /// The predicted time of `sentence`: the kept one, or that of the model.
    fn time(&self, sentence: &SpokenSentence) -> Result<SentenceTime, Diagnostic> {
        let file = self.cache().time(sentence);
        if let Some(kept) = self.kept(&file)? {
            return Ok(kept);
        }
        let model = |tokens: &[u32]| {
            self.runs(|engine| {
                let frames = engine.durations(tokens, &Options::default());
                frames.map(<[u32]>::to_vec).map_err(|error| failed(&error))
            })
        };
        let made = self.reads(|reader| speech::predict(reader, sentence, model))?;
        self.keep(&file, &made)
    }
}

/// The error of a model file that could not be had.
fn no_file(failed: &hosted::Failed) -> Diagnostic {
    failed.diagnostic().code("voice-download")
}

/// The voice of a run, for the future of its command.
#[derive(Clone)]
pub struct Narrator {
    voice: Arc<Voice>,
    runner: Runner,
    g2p: Arrival,
    weights: Arrival,
}

impl Narrator {
    /// Starts to get the model files that are not there.
    pub fn new(state: &mut State, call: &VoiceCall) -> Result<Self, Failure> {
        Ok(Self {
            voice: Arc::new(Voice::new(state, call)),
            runner: Runner::new(&state.kept, state.own.run),
            g2p: hosted::begin(state, call.g2p())?,
            weights: hosted::begin(state, call.weights())?,
        })
    }

    /// Does `work` on a sentence or on a part of the script.
    async fn run<T: Send + 'static>(
        &self,
        order: Order,
        work: impl FnOnce(&Voice) -> Result<T, Diagnostic> + Send + 'static,
    ) -> Result<T, Failed> {
        let voice = Arc::clone(&self.voice);
        self.runner.run(order, SENTENCE_MEMORY, move || Ok(work(&voice)?)).await
    }

    /// The narration script of `text`. The title and the chapters are read at the same time. `order` is that of the video.
    pub async fn script(&self, order: Order, text: &Arc<VideoText>) -> Result<Script, Failed> {
        self.g2p.clone().await.map_err(|failed| no_file(&failed))?;
        let lexicon = Arc::new(Lexicon::default());
        let read = |part| {
            let (text, lexicon) = (Arc::clone(text), Arc::clone(&lexicon));
            let order = Order { chapter: part, ..order };
            self.run(order, move |voice| {
                voice.reads(|reader| Ok(text.read(part, &lexicon, reader)))
            })
        };
        let parts = in_order((0..text.parts()).map(read)).await?;
        Ok(text.script(parts, &lexicon, FrontEnd::of(self.voice.language)))
    }

    /// Waits for the model files of the speech.
    async fn ready(&self) -> Result<(), Diagnostic> {
        self.g2p.clone().await.map_err(|failed| no_file(&failed))?;
        self.weights.clone().await.map_err(|failed| no_file(&failed))
    }

    /// The speech of `sentence`. It is in the asset cache after the first call.
    pub async fn sentence(
        &self,
        order: Order,
        sentence: &SpokenSentence,
    ) -> Result<SentenceSpeech, Failed> {
        self.ready().await?;
        let sentence = sentence.clone();
        self.run(order, move |voice| voice.kept_speech(&sentence)).await
    }

    /// Each of `cues` measured in its speech. It is in the asset cache after the first call. `new` gets the number of the
    /// sentences that are not in the cache, and `done` is called at the end of each one. `order` is that of the chapter.
    pub async fn measure(
        &self,
        order: Order,
        cues: &[Cue],
        new: impl Fn(usize),
        done: impl Fn(),
    ) -> Result<Vec<MeasuredCue>, Failed> {
        self.ready().await?;
        let voice = &self.voice;
        let kept = |cue: &Cue| {
            let sentences = cue.spoken_sentences()?;
            let file = voice.cache().measured(&sentences, cue.sentence_pause);
            let kept = voice.kept::<MeasuredCue>(&file)?;
            Ok((cue.sentence_pause, sentences, file, kept))
        };
        let all = cues.iter().map(kept).collect::<Result<Vec<_>, Diagnostic>>()?;
        let missing = all.iter().filter(|(.., kept)| kept.is_none());
        let missing: Vec<_> = missing.flat_map(|(_, sentences, ..)| sentences).collect();
        new(missing.len());
        let speech = missing.into_iter().enumerate().map(async |(at, sentence)| {
            let (order, sentence) = (Order { sentence: at, ..order }, sentence.clone());
            let speech = self.run(order, move |voice| voice.speech(&sentence)).await?;
            done();
            Ok(speech)
        });
        let mut speech = in_order(speech).await?.into_iter();
        let cue = |(pause, sentences, file, kept): (f64, Vec<_>, PathBuf, _)| match kept {
            Some(kept) => Ok(kept),
            None => {
                let own = speech.by_ref().take(sentences.len()).collect();
                Ok(voice.keep(&file, &measured(own, pause))?)
            }
        };
        all.into_iter().map(cue).collect()
    }

    /// The predicted time of each of `cues`: `None` for one with nothing to say. The times of the sentences are in the asset
    /// cache after the first call. `place` is that of an error of the voice file. `done` gets the number of the cues that have
    /// their time. `order` is that of the video.
    pub async fn times(
        &self,
        order: Order,
        cues: &[&Cue],
        place: &Location,
        done: impl Fn(usize),
    ) -> Result<Vec<Option<CueTime>>, Failed> {
        if cues.is_empty() {
            return Ok(Vec::new());
        }
        let got = self.weights.clone().await;
        got.map_err(|failed| no_file(&failed).at(place.clone()))?;
        let ends = Cell::new(0);
        let times = cues.iter().enumerate().map(async |(at, cue)| {
            let (sentences, pause) = (cue.spoken_sentences()?, cue.sentence_pause);
            let time = self.run(Order { sentence: at, ..order }, move |voice| {
                let times = sentences.iter().map(|one| voice.time(one));
                Ok(time(times.collect::<Result<_, _>>()?, pause))
            });
            let time = time.await?;
            ends.set(ends.get() + 1);
            done(ends.get());
            Ok(time)
        });
        in_order(times).await
    }
}

/// What `voice.script` gives, with no isolate.
pub(crate) fn script_alone(
    host: &mut dyn Host,
    call: &VoiceCall,
    text: &VideoText,
) -> Result<Script, Diagnostic> {
    let front_end = FrontEnd::of(call.language);
    let file = get_alone(host, call.g2p())?;
    let mut g2p = new_g2p(&*host.own_files(), call.language, &file).map_err(problem)?;
    let mut reader = Reader { front_end, g2p: &mut g2p };
    let lexicon = Lexicon::default();
    let parts = (0..text.parts()).map(|part| text.read(part, &lexicon, &mut reader)).collect();
    Ok(text.script(parts, &lexicon, front_end))
}
