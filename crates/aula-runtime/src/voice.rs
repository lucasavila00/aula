//! The voice of aula and its G2P in native code (ADR 21): the speech and the times of a text (`aula-narration`), with the
//! files of the asset cache. The code of a run gives the paths of the model files, which are in
//! the files of the run. The first call reads a model, and all the runs of the process use the same weights. Each call
//! that runs at the same time as another one has a work space of its own.

use std::collections::HashMap;
use std::hash::Hash;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_contract::{NarrationLanguage, SpokenSentence};
use aula_diagnostic::Diagnostic;
use aula_narration::cue::{MeasuredCue, measured, time};
use aula_narration::lexicon::FrontEnd;
use aula_narration::script::{Lexicon, Script, VideoText};
use aula_narration::speech::{self, Said, SentenceTime, SpokenSpeech, g2p_name};
use aula_narration::stored::{Cache, Stored};
use aula_narration::text::{Reader, check_symbols};
use aula_script::pace::speech_by_level;
use aula_voice_g2p::neural::NeuralG2p;
use aula_voice_tts::{Engine, Options, SAMPLE_RATE};
use serde::{Deserialize, Serialize};

use crate::Files;
use crate::host::{Args, Either, Failure, Return, Scope, from_json, json, read, write_whole};
use crate::jobs::{self, Done};
use crate::kept::Kept;
use crate::limits::Own;
use crate::run::State;

/// The models of a process.
#[derive(Default)]
pub struct Models {
    /// By the path of the file.
    voices: ByKey<String, Engine>,
    g2ps: ByKey<NarrationLanguage, NeuralG2p>,
}

/// The place of each model. It is empty until a call read the model.
type ByKey<K, M> = Mutex<HashMap<K, Arc<Mutex<Option<Arc<Pool<M>>>>>>>;

/// A model with its work space.
trait Model: Sized {
    /// One with the same weights in memory and a work space of its own.
    fn another(&self) -> Self;
    /// The bytes of the weights.
    fn weight_bytes(&self) -> usize;
    /// The bytes of the work space.
    fn work_bytes(&self) -> usize;
}

impl Model for Engine {
    fn another(&self) -> Self {
        self.another()
    }
    fn weight_bytes(&self) -> usize {
        self.weight_bytes()
    }
    fn work_bytes(&self) -> usize {
        self.work_bytes()
    }
}

impl Model for NeuralG2p {
    fn another(&self) -> Self {
        self.another()
    }
    fn weight_bytes(&self) -> usize {
        self.weight_bytes()
    }
    fn work_bytes(&self) -> usize {
        self.work_bytes()
    }
}

/// One model, and the work spaces of the calls that ran at the same time.
struct Pool<M> {
    first: M,
    free: Mutex<Vec<M>>,
}

impl<M: Model> Pool<M> {
    /// Does `call` in a work space. The run of `own` has the memory by which the work space grows.
    fn with<T>(&self, own: &Own, call: impl FnOnce(&mut M) -> T) -> T {
        let free = lock(&self.free).pop();
        let (mut model, before) = match free {
            Some(model) => {
                let before = model.work_bytes();
                (model, before)
            }
            None => (self.first.another(), 0),
        };
        let made = call(&mut model);
        own.hold_native(before, model.work_bytes());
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
    own: &Own,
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
            own.hold_native(0, first.weight_bytes() + first.work_bytes());
            Arc::clone(place.insert(Arc::new(Pool { first, free: Mutex::default() })))
        }
    };
    drop(place);
    pool.with(own, call)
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
    file: &str,
) -> Result<NeuralG2p, Failure> {
    let front_end = FrontEnd::of(language);
    let g2p = NeuralG2p::new(front_end.language(), &read(files, file)?)?;
    check_symbols(front_end, g2p.symbols()).map_err(|error| error.message)?;
    Ok(g2p)
}

/// The G2P of a language: the first argument of `voice.script`.
#[derive(Clone, Deserialize)]
pub(crate) struct G2pCall {
    language: NarrationLanguage,
    /// The path of the model file of the G2P.
    g2p: String,
}

/// The live voice of a language: the first argument of the other functions of `voice`.
#[derive(Clone, Deserialize)]
struct VoiceCall {
    #[serde(flatten)]
    g2p: G2pCall,
    /// The path of the weight file of the voice.
    voice: String,
    /// The folder of the asset cache.
    cache: PathBuf,
    /// The version of aula.
    version: String,
}

/// The live voice of a language, for a thread.
#[derive(Clone)]
struct Voice {
    call: Arc<VoiceCall>,
    own: Own,
    kept: Arc<Kept>,
    files: Arc<dyn Files>,
}

fn problem(failure: Failure) -> Diagnostic {
    Diagnostic::error(failure.message)
}

/// Does `work` with the G2P of `call`.
fn reads<T>(
    G2pCall { language, g2p }: &G2pCall,
    models: &Models,
    own: &Own,
    files: &dyn Files,
    work: impl FnOnce(&mut Reader<'_>) -> Result<T, Diagnostic>,
) -> Result<T, Diagnostic> {
    let load = || new_g2p(files, *language, g2p).map_err(problem);
    with(&models.g2ps, own, *language, load, |g2p| {
        work(&mut Reader { front_end: FrontEnd::of(*language), g2p })
    })
}

impl Voice {
    /// The voice of the first argument of the function `name`. `None`: V8 has the exception.
    fn of(scope: Scope<'_, '_, '_>, args: &Args<'_>, name: &str) -> Option<Self> {
        let call = Arc::new(json::<VoiceCall>(scope, args, name)?);
        let State { own, kept, files, .. } = State::of(scope);
        Some(Self { call, own: own.clone(), kept: Arc::clone(kept), files: Arc::clone(files) })
    }

    fn cache(&self) -> Cache<'_> {
        let VoiceCall { cache, version, g2p, .. } = &*self.call;
        Cache { folder: cache, version, language: g2p.language }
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
    fn reads<T>(
        &self,
        work: impl FnOnce(&mut Reader<'_>) -> Result<T, Diagnostic>,
    ) -> Result<T, Diagnostic> {
        reads(&self.call.g2p, &self.kept.models, &self.own, &*self.files, work)
    }

    /// Does `work` with the voice model.
    fn runs<T>(
        &self,
        work: impl FnOnce(&mut Engine) -> Result<T, Failure>,
    ) -> Result<T, Diagnostic> {
        let VoiceCall { g2p, voice, .. } = &*self.call;
        let load = || {
            let engine =
                Engine::new(&read(&*self.files, voice)?).map_err(|error| failed(&error))?;
            engine.check_g2p(g2p_name(g2p.language)).map_err(|error| failed(&error))?;
            Ok(engine)
        };
        with(&self.kept.models.voices, &self.own, voice.clone(), load, work).map_err(problem)
    }

    /// The speech of `sentence`, which the model speaks.
    fn speech(&self, sentence: &SpokenSentence) -> Result<SpokenSpeech, Diagnostic> {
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

    /// The predicted time of `sentence`: the kept one, or that of the model.
    fn time(&self, sentence: &SpokenSentence) -> Result<SentenceTime, Diagnostic> {
        let file = self.cache().time(sentence)?;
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

/// The `Either` of `result` for JavaScript.
fn answer<T: Serialize>(result: Result<T, Diagnostic>) -> Result<Done, Failure> {
    serde_json::to_string(&Either::from(result)).map(Done::Json).map_err(|error| failed(&error))
}

/// The second argument of `measure` and `predict`, the sentences of a cue, and the third one, the pause between them.
/// `None`: V8 has the exception.
fn cue(
    scope: Scope<'_, '_, '_>,
    args: &Args<'_>,
    name: &str,
) -> Option<(Vec<SpokenSentence>, f64)> {
    let sentences = from_json(scope, args.get(1), name)?;
    Some((sentences, from_json(scope, args.get(2), name)?))
}

/// `voice.speak(call, sentence)`: a promise of the speech of a sentence. It is in the asset cache after the first call.
pub fn speak(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(voice) = Voice::of(scope, &args, "voice.speak") else { return };
    let Some(sentence) = from_json::<SpokenSentence>(scope, args.get(1), "voice.speak") else {
        return;
    };
    jobs::start(scope, given, move |_| {
        let speech = || {
            let file = voice.cache().speech(&sentence)?;
            match voice.kept(&file)? {
                Some(kept) => Ok(kept),
                None => voice.keep(&file, &voice.speech(&sentence)?.speech),
            }
        };
        speech().map_or_else(|error| answer::<()>(Err(error)), |speech| Ok(Done::Speech(speech)))
    });
}

/// `voice.measure(call, sentences, pause)`: a promise of the measured cue of the speech of its sentences, which run at the
/// same time. It is in the asset cache after the first call.
pub fn measure(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(voice) = Voice::of(scope, &args, "voice.measure") else { return };
    let Some((sentences, pause)) = cue(scope, &args, "voice.measure") else { return };
    let file = voice.cache().measured(&sentences, pause);
    let kept = file.and_then(|file| voice.kept::<MeasuredCue>(&file).map(|kept| (file, kept)));
    let file = match kept {
        Ok((file, None)) => file,
        Ok((_, Some(kept))) => return jobs::start(scope, given, |_| answer(Ok(kept))),
        Err(error) => return jobs::start(scope, given, |_| answer::<()>(Err(error))),
    };
    let speech = |sentence| {
        let voice = voice.clone();
        move || voice.speech(&sentence)
    };
    let pieces: Vec<_> = sentences.into_iter().map(speech).collect();
    jobs::start_all(scope, given, pieces, move |spoken| {
        let spoken = spoken.into_iter().collect::<Result<Vec<_>, _>>();
        answer(spoken.and_then(|spoken| voice.keep(&file, &measured(spoken, pause))))
    });
}

/// `voice.predict(call, sentences, pause)`: a promise of the predicted time of a cue, or of null when a sentence has nothing
/// to say. The time of each sentence is in the asset cache after the first call.
pub fn predict(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(voice) = Voice::of(scope, &args, "voice.predict") else { return };
    let Some((sentences, pause)) = cue(scope, &args, "voice.predict") else { return };
    let predict = |sentence: SpokenSentence| {
        let voice = voice.clone();
        move || voice.time(&sentence)
    };
    let pieces: Vec<_> = sentences.into_iter().map(predict).collect();
    jobs::start_all(scope, given, pieces, move |times| {
        let times = times.into_iter().collect::<Result<Vec<_>, _>>();
        answer(times.map(|times| time(times, pause)))
    });
}

/// `voice.script(call, text)`: a promise of the narration script of a video from its written text, with the problems of the
/// text. The title and the chapters are read at the same time.
pub fn script(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(call) = json::<G2pCall>(scope, &args, "voice.script") else { return };
    let Some(text) = from_json::<VideoText>(scope, args.get(1), "voice.script") else { return };
    let State { own, kept, files, .. } = State::of(scope);
    let front_end = FrontEnd::of(call.language);
    let parts = text.parts();
    let all = Arc::new((call, text, Lexicon::default()));
    let read = |part| {
        let (all, own) = (Arc::clone(&all), own.clone());
        let (kept, files) = (Arc::clone(kept), Arc::clone(files));
        move || {
            let (call, text, lexicon) = &*all;
            reads(call, &kept.models, &own, &*files, |reader| Ok(text.read(part, lexicon, reader)))
        }
    };
    let pieces: Vec<_> = (0..parts).map(read).collect();
    jobs::start_all(scope, given, pieces, move |parts| {
        let parts = parts.into_iter().collect::<Result<Vec<_>, _>>();
        let (_, text, lexicon) = &*all;
        answer(parts.map(|parts| text.script(parts, lexicon, front_end)))
    });
}

/// What `voice.script` gives, with no isolate.
pub(crate) fn script_alone(
    files: &dyn Files,
    G2pCall { language, g2p }: &G2pCall,
    text: &VideoText,
) -> Result<Script, Diagnostic> {
    let front_end = FrontEnd::of(*language);
    let mut g2p = new_g2p(files, *language, g2p).map_err(problem)?;
    let mut reader = Reader { front_end, g2p: &mut g2p };
    let lexicon = Lexicon::default();
    let parts = (0..text.parts()).map(|part| text.read(part, &lexicon, &mut reader)).collect();
    Ok(text.script(parts, &lexicon, front_end))
}
