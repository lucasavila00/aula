//! The voice of aula and its G2P in native code (ADR 21). The code of a run gives the path of a model file, which is in
//! the files of the run. The first call reads the model, and all the runs of the process use the same weights. Each call
//! that runs at the same time as another one has a work space of its own.

use std::collections::HashMap;
use std::hash::Hash;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_contract::NarrationLanguage;
use aula_script::pace::speech_by_level;
use aula_voice_g2p::neural::{Doubt, NeuralG2p};
use aula_voice_g2p::spoken::Language;
use aula_voice_tts::{Engine, Options, SAMPLE_RATE};
use serde::{Deserialize, Serialize};

use crate::Files;
use crate::host::{Args, Failure, Return, Scope, json, read, settled, text};
use crate::jobs::{self, Done};
use crate::limits::Own;
use crate::run::{State, string};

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
fn with<K: Eq + Hash, M: Model, T>(
    models: &ByKey<K, M>,
    own: &Own,
    key: K,
    load: impl FnOnce() -> Result<M, Failure>,
    call: impl FnOnce(&mut M) -> Result<T, Failure>,
) -> Result<T, Failure> {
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

/// The argument of `voice.speak` and `voice.durations`.
#[derive(Deserialize)]
struct Call {
    /// The path of the weight file.
    file: String,
    /// The token ids, with the pads.
    tokens: Vec<u32>,
    /// The name of the G2P that wrote them.
    g2p: String,
    /// The text of the sentence, for a message.
    text: String,
}

/// The answer of `voice.speak`, with its samples (`voice-answer` of the engine).
#[derive(Serialize)]
struct Said {
    sound: (i64, i64),
    frames: Vec<u32>,
}

#[derive(Serialize)]
struct Reading {
    phonemes: String,
    guesses: Vec<Guess>,
}

#[derive(Serialize)]
struct Guess {
    word: String,
    phonemes: String,
    doubt: &'static str,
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

    fn voice<T>(
        &self,
        own: &Own,
        files: &dyn Files,
        call: &Call,
        work: impl FnOnce(&mut Engine) -> Result<T, Failure>,
    ) -> Result<T, Failure> {
        let load = || Engine::new(&read(files, &call.file)?).map_err(|error| failed(&error));
        with(&self.voices, own, call.file.clone(), load, |engine| {
            engine.check_g2p(&call.g2p).map_err(|error| failed(&error))?;
            work(engine)
        })
    }

    fn g2p<T>(
        &self,
        own: &Own,
        language: NarrationLanguage,
        load: impl FnOnce() -> Result<NeuralG2p, Failure>,
        work: impl FnOnce(&mut NeuralG2p) -> Result<T, Failure>,
    ) -> Result<T, Failure> {
        with(&self.g2ps, own, language, load, work)
    }
}

/// `voice.speak(call)`: a promise of the samples of a sentence, cut to its sound and equalized, with the place of that
/// sound and the frames of each token.
pub fn speak(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(call) = json::<Call>(scope, &args, "voice.speak") else { return };
    let State { own, kept, files, .. } = State::of(scope);
    let (own, kept, files) = (own.clone(), Arc::clone(kept), Arc::clone(files));
    jobs::start(scope, given, move |_| {
        kept.models.voice(&own, &*files, &call, |engine| {
            let spoken = engine.speak(&call.tokens, &Options::default());
            let spoken = spoken.map_err(|error| failed(&error))?;
            let equalize = |samples: &mut [f32]| engine.equalize(samples);
            let (samples, sound) =
                speech_by_level(&spoken.audio, &call.text, SAMPLE_RATE.into(), equalize)?;
            let said = Said { sound: (sound.start, sound.end), frames: spoken.durations };
            let rest = serde_json::to_string(&said).map_err(|error| failed(&error))?;
            Ok(Done::Sound { samples, rest })
        })
    });
}

/// `voice.durations(call)`: a promise of the frames of each token, with no sound.
pub fn durations(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(call) = json::<Call>(scope, &args, "voice.durations") else { return };
    let State { own, kept, files, .. } = State::of(scope);
    let (own, kept, files) = (own.clone(), Arc::clone(kept), Arc::clone(files));
    jobs::start(scope, given, move |_| {
        kept.models.voice(&own, &*files, &call, |engine| {
            let frames = engine.durations(&call.tokens, &Options::default());
            let frames = frames.map_err(|error| failed(&error))?;
            serde_json::to_string(frames).map(Done::Json).map_err(|error| failed(&error))
        })
    });
}

/// The language of the first argument. `None`: V8 has the exception.
fn language(scope: Scope<'_, '_, '_>, args: &Args<'_>) -> Option<NarrationLanguage> {
    json(scope, args, "voice: the language")
}

/// `voice.loadG2p(language, file)`: a promise of the symbols that the G2P in the model file `file` writes.
pub fn load_g2p(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let (Some(spoken), Some(file)) = (language(scope, &args), text(scope, &args, 1)) else {
        return;
    };
    let State { own, kept, files, .. } = State::of(scope);
    let (own, kept, files) = (own.clone(), Arc::clone(kept), Arc::clone(files));
    jobs::start(scope, given, move |_| {
        let language = match spoken {
            NarrationLanguage::En => Language::English,
            NarrationLanguage::PtBr => Language::Portuguese,
            NarrationLanguage::Es => Language::Spanish,
        };
        let load = || Ok(NeuralG2p::new(language, &read(&*files, &file)?)?);
        kept.models.g2p(&own, spoken, load, |g2p| {
            serde_json::to_string(g2p.symbols()).map(Done::Json).map_err(|error| failed(&error))
        })
    });
}

/// `voice.readG2p(language, text)`: the reading of `text`, after `loadG2p` of the language. The code waits for it.
pub fn read_g2p(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let (Some(spoken), Some(text)) = (language(scope, &args), text(scope, &args, 1)) else {
        return;
    };
    let State { own, kept, .. } = State::of(scope);
    let (own, kept) = (own.clone(), Arc::clone(kept));
    let load = || Err("voice.readG2p: call voice.loadG2p first".to_owned().into());
    let reading = kept.models.g2p(&own, spoken, load, |g2p| {
        let reading = g2p.read(&text)?;
        let guesses = reading.guesses.into_iter().map(|guess| Guess {
            word: guess.word,
            phonemes: guess.phonemes,
            doubt: match guess.doubt {
                Doubt::New => "new-word",
                Doubt::Unsure => "unsure",
            },
        });
        let reading = Reading { phonemes: reading.phonemes, guesses: guesses.collect() };
        serde_json::to_string(&reading).map_err(|error| failed(&error))
    });
    let reading = settled(scope, reading);
    if let Some(reading) = reading.and_then(|json| v8::json::parse(scope, string(scope, &json))) {
        given.set(reading);
    }
}
