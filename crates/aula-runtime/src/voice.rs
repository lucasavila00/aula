//! The voice of aula and its G2P in native code (ADR 21): the speech and the times of a text (`aula-narration`), with the
//! files of the asset cache. A run first gets each model file that is not there (`hosted`). The first call reads a model, and
//! all the runs of the process use the same weights. Each call that runs at the same time as another one has a work space of
//! its own.

use std::collections::HashMap;
use std::hash::Hash;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_contract::{NarrationLanguage, PinnedFile, SpokenSentence};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::cue::{CueSpeech, CueTime, MeasuredCue, joined, measured, time};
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
use serde::{Deserialize, Serialize};

use crate::host::{Args, Either, Failure, Return, Scope, from_json, json, read, write_whole};
use crate::hosted::{self, Failed, Got, get_alone};
use crate::jobs::{self, Done, Work};
use crate::kept::Kept;
use crate::limits::Own;
use crate::run::State;
use crate::{Files, Host};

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

/// The first argument of the functions of `voice`: a language, which has one G2P and one live voice.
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
#[derive(Clone)]
pub struct Voice {
    language: NarrationLanguage,
    /// The paths of the model files of the G2P and of the voice.
    g2p: PathBuf,
    weights: PathBuf,
    /// The asset cache.
    cache: PathBuf,
    /// The version of aula.
    version: Arc<str>,
    kept: Arc<Kept>,
    /// Those of the asset cache.
    files: Arc<dyn Files>,
}

fn problem(failure: Failure) -> Diagnostic {
    Diagnostic::error(failure.message)
}

impl Voice {
    /// The voice of the first argument of the function `name`. `None`: V8 has the exception.
    fn of(scope: Scope<'_, '_, '_>, args: &Args<'_>, name: &str) -> Option<(Self, VoiceCall)> {
        let call = json::<VoiceCall>(scope, args, name)?;
        Some((Self::new(State::of(scope), &call), call))
    }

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
    fn reads<T>(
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

    /// The speech of `sentence`: the kept one, or that of the model.
    fn kept_speech(&self, sentence: &SpokenSentence) -> Result<SentenceSpeech, Diagnostic> {
        let file = self.cache().speech(sentence)?;
        match self.kept(&file)? {
            Some(kept) => Ok(kept),
            None => self.keep(&file, &self.speech(sentence)?.speech),
        }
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

/// Does `work` when each of `models` is in the asset cache, and gives a promise of it to `given`.
fn start(scope: Scope<'_, '_, '_>, given: Return<'_>, models: Vec<HostedFile>, work: Vec<Work>) {
    hosted::get(scope, given, models, |scope, promise, got| match got {
        Ok(()) => jobs::begin(scope, promise, work),
        Err(failed) => jobs::resolve(scope, &promise, answer::<()>(Err(no_model(&failed)))),
    });
}

/// The error of a model file that could not be had.
fn no_model(failed: &Failed) -> Diagnostic {
    let error = Diagnostic::error(failed.diagnostic().message).code("voice-download");
    error.hint("check the network, and try again")
}

/// The error of the weight file of the voice of `language`, which could not be had.
fn no_voice(failed: &Failed, language: NarrationLanguage) -> Diagnostic {
    let Failed { url, status, reason } = failed;
    let message = format!("cannot download the voice of {}: {url}: {reason}", language.tag());
    Diagnostic::error(message).code("voice-download").hint(match status {
        None => "run the command again; if it fails again, report it",
        Some(_) => "check the network, and run the command again",
    })
}

/// `voice.script(call, text)`: a promise of the narration script of a video from its written text, with the problems of the
/// text. The title and the chapters are read at the same time.
pub fn script(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some((voice, call)) = Voice::of(scope, &args, "voice.script") else { return };
    let Some(text) = from_json::<VideoText>(scope, args.get(1), "voice.script") else { return };
    let front_end = FrontEnd::of(call.language);
    let parts = text.parts();
    let all = Arc::new((voice, text, Lexicon::default()));
    let read = |part| {
        let all = Arc::clone(&all);
        move || {
            let (voice, text, lexicon) = &*all;
            voice.reads(|reader| Ok(text.read(part, lexicon, reader)))
        }
    };
    let pieces: Vec<_> = (0..parts).map(read).collect();
    let work = jobs::split(pieces, move |parts| {
        let parts = parts.into_iter().collect::<Result<Vec<_>, _>>();
        let (_, text, lexicon) = &*all;
        answer(parts.map(|parts| text.script(parts, lexicon, front_end)))
    });
    start(scope, given, vec![call.g2p()], work);
}

/// The voice of a run for a thread that is not that of an isolate.
pub struct Narrator {
    voice: Voice,
    own: Own,
    /// No one waits for the times.
    stopped: AtomicBool,
    g2p: Arc<Arrival>,
    weights: Arc<Arrival>,
}

/// A model file that can still be on its way, and what came of it.
struct Arrival(Mutex<(Receiver<Got>, Option<Got>)>);

impl Arrival {
    fn new(got: Receiver<Got>) -> Arc<Self> {
        Arc::new(Self(Mutex::new((got, None))))
    }
}

/// The error of work that the end of the run stopped.
fn ended() -> Diagnostic {
    Diagnostic::error("the run ended")
}

impl Narrator {
    /// Starts to get the model files that are not there.
    pub fn new(state: &mut State, call: &VoiceCall) -> Result<Self, Failure> {
        Ok(Self {
            voice: Voice::new(state, call),
            own: state.own.clone(),
            stopped: AtomicBool::new(false),
            g2p: Arrival::new(hosted::begin(state, call.g2p())?),
            weights: Arrival::new(hosted::begin(state, call.weights())?),
        })
    }

    /// The same voice, for the work on another video.
    pub fn another(&self) -> Self {
        Self {
            voice: self.voice.clone(),
            own: self.own.clone(),
            stopped: AtomicBool::new(false),
            g2p: Arc::clone(&self.g2p),
            weights: Arc::clone(&self.weights),
        }
    }

    fn ended(&self) -> bool {
        self.stopped.load(Ordering::Relaxed) || self.own.ended()
    }

    /// Ends the work of another thread: its value has no use.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::Relaxed);
        self.voice.kept.jobs.wake();
    }

    /// Waits for a model file.
    fn wait(&self, Arrival(file): &Arrival) -> Result<Got, Diagnostic> {
        let (file, kept) = &mut *lock(file);
        if let Some(got) = kept {
            return Ok(got.clone());
        }
        let got = hosted::wait(file, || self.ended()).ok_or_else(ended)?;
        Ok(kept.insert(got).clone())
    }

    /// Does `pieces` at the same time, at most `most`, as far as the cores hold them.
    fn at_once<T: Send>(
        &self,
        most: usize,
        pieces: Vec<impl FnOnce() -> Result<T, Diagnostic> + Send>,
    ) -> Result<Vec<T>, Diagnostic> {
        let made = jobs::at_once(&self.voice.kept, self.own.run, most, || self.ended(), pieces);
        made.ok_or_else(ended)?.into_iter().collect()
    }

    /// The narration script of `text`. The title and the chapters are read at the same time.
    pub fn script(&self, text: &VideoText) -> Result<Script, Diagnostic> {
        self.wait(&self.g2p)?.map_err(|failed| no_model(&failed))?;
        let (lexicon, voice) = (Lexicon::default(), &self.voice);
        let read = |part| {
            let lexicon = &lexicon;
            move || voice.reads(|reader| Ok(text.read(part, lexicon, reader)))
        };
        let parts = self.at_once(text.parts(), (0..text.parts()).map(read).collect())?;
        Ok(text.script(parts, &lexicon, FrontEnd::of(voice.language)))
    }

    /// Waits for the model files of the speech.
    fn ready(&self) -> Result<(), Diagnostic> {
        self.wait(&self.g2p)?.map_err(|failed| no_model(&failed))?;
        self.wait(&self.weights)?.map_err(|failed| no_voice(&failed, self.voice.language))
    }

    /// The speech of `sentence`. It is in the asset cache after the first call.
    pub fn sentence(&self, sentence: &SpokenSentence) -> Result<SentenceSpeech, Diagnostic> {
        self.ready()?;
        let jobs = &self.voice.kept.jobs;
        let _place = jobs.enter(self.own.run, || self.ended()).ok_or_else(ended)?;
        self.voice.kept_speech(sentence)
    }

    /// Puts the speech of each of `sentences` into the asset cache. At most `most` sentences run at the same time. `done` gets
    /// the number of the ones that ended.
    pub fn keep_all(
        &self,
        sentences: &[SpokenSentence],
        most: usize,
        done: impl Fn(usize) + Sync,
    ) -> Result<(), Diagnostic> {
        self.ready()?;
        let ends = AtomicUsize::new(0);
        let keep = |sentence: &SpokenSentence| {
            self.voice.kept_speech(sentence)?;
            done(ends.fetch_add(1, Ordering::Relaxed) + 1);
            Ok(())
        };
        self.at_once(most, sentences.iter().map(|one| || keep(one)).collect())?;
        Ok(())
    }

    /// Each of `cues` measured in its speech. It is in the asset cache after the first call. At most `most` sentences run at the
    /// same time. `done` gets the number of the sentences that ended, and of those that are not in the cache.
    pub fn measure(
        &self,
        cues: &[&Cue],
        most: usize,
        done: impl Fn(usize, usize) + Sync,
    ) -> Result<Vec<MeasuredCue>, Diagnostic> {
        self.ready()?;
        let voice = &self.voice;
        let kept = |cue: &&Cue| {
            let sentences = cue.spoken_sentences()?;
            let file = voice.cache().measured(&sentences, cue.sentence_pause)?;
            let kept = voice.kept::<MeasuredCue>(&file)?;
            Ok((cue.sentence_pause, sentences, file, kept))
        };
        let all = cues.iter().map(kept).collect::<Result<Vec<_>, Diagnostic>>()?;
        let new = all.iter().filter(|(.., kept)| kept.is_none());
        let new: Vec<_> = new.flat_map(|(_, sentences, ..)| sentences).collect();
        let ends = AtomicUsize::new(0);
        let count = new.len();
        let speech = |sentence: &SpokenSentence| {
            let speech = voice.speech(sentence)?;
            done(ends.fetch_add(1, Ordering::Relaxed) + 1, count);
            Ok(speech)
        };
        let speech = self.at_once(most, new.into_iter().map(|one| || speech(one)).collect())?;
        let mut speech = speech.into_iter();
        let cue = |(pause, sentences, file, kept): (f64, Vec<_>, PathBuf, _)| match kept {
            Some(kept) => Ok(kept),
            None => {
                let own = speech.by_ref().take(sentences.len()).collect();
                voice.keep(&file, &measured(own, pause))
            }
        };
        all.into_iter().map(cue).collect()
    }

    /// The predicted time of each of `cues`: `None` for one with nothing to say. The times of the sentences are in the asset
    /// cache after the first call. `place` is that of an error of the voice file. `done` gets the number of the cues that have
    /// their time.
    pub fn times(
        &self,
        cues: &[&Cue],
        place: &Location,
        done: impl Fn(usize) + Sync,
    ) -> Result<Vec<Option<CueTime>>, Diagnostic> {
        if cues.is_empty() {
            return Ok(Vec::new());
        }
        let got = self.wait(&self.weights)?;
        got.map_err(|failed| no_voice(&failed, self.voice.language).at(place.clone()))?;
        let ends = AtomicUsize::new(0);
        let time_of = |cue: &Cue| {
            let sentences = cue.spoken_sentences()?.into_iter();
            let times = sentences.map(|one| self.voice.time(&one)).collect::<Result<_, _>>()?;
            done(ends.fetch_add(1, Ordering::Relaxed) + 1);
            Ok(time(times, cue.sentence_pause))
        };
        self.at_once(cues.len(), cues.iter().map(|cue| || time_of(cue)).collect())
    }

    /// The speech of each of `cues`, of which each one has something to say, after `times`. At most `most` sentences run at the
    /// same time. The speech of the sentences is in the asset cache after the first call. `speaking` gets the index of each
    /// cue, in their order, when each cue before it has its speech.
    pub fn speak(
        &self,
        cues: &[&Cue],
        most: usize,
        speaking: impl Fn(usize) + Sync,
    ) -> Result<Vec<CueSpeech>, Diagnostic> {
        let sentences = cues.iter().map(|cue| cue.spoken_sentences());
        let sentences = sentences.collect::<Result<Vec<_>, _>>()?;
        // The number of the sentences of each cue with no speech yet, and the first cue that has one.
        let open: Vec<_> = sentences.iter().map(Vec::len).collect();
        let open = Mutex::new((open, 0));
        speaking(0);
        let ends = |cue: usize| {
            let (open, first) = &mut *lock(&open);
            open[cue] -= 1;
            while open.get(*first) == Some(&0) {
                *first += 1;
                if *first < cues.len() {
                    speaking(*first);
                }
            }
        };
        let speech_of = |(cue, sentence): (usize, &SpokenSentence)| {
            let speech = self.voice.kept_speech(sentence)?;
            ends(cue);
            Ok(speech)
        };
        let all = sentences.iter().enumerate();
        let all = all.flat_map(|(cue, own)| own.iter().map(move |sentence| (cue, sentence)));
        let speech_of = &speech_of;
        let pieces = all.map(|one| move || speech_of(one)).collect();
        let mut speech = self.at_once(most, pieces)?.into_iter();
        let cue = |(cue, own): (&&Cue, &Vec<_>)| {
            joined(speech.by_ref().take(own.len()).collect(), cue.sentence_pause)
        };
        Ok(cues.iter().zip(&sentences).map(cue).collect())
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
    let mut g2p = new_g2p(&*host.cache_files(), call.language, &file).map_err(problem)?;
    let mut reader = Reader { front_end, g2p: &mut g2p };
    let lexicon = Lexicon::default();
    let parts = (0..text.parts()).map(|part| text.read(part, &lexicon, &mut reader)).collect();
    Ok(text.script(parts, &lexicon, front_end))
}
