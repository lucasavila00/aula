//! The `tts` interface: the narrator's inference engine (crates/aula-voice-tts) as a resource, and
//! the speech of a sentence (`speech.rs`). This file only converts types.

use std::cell::RefCell;

use aula_script::pace::{self, SentenceClock};
use aula_script::sentences;
use aula_stage::Clock;
use aula_stage::chapter::FPS;
use aula_voice_tts::{Engine, G2p, Options, SAMPLE_RATE};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::LexiconEntry;
use crate::bindings::exports::aula::engine::tts::{
    CueSpeech, CueTime, CueTiming, Encoding, Guest, GuestTtsModel, MeasuredCue, MissingSpeech,
    NoSpeech, Sentence, SentenceSpeech, SentenceTime, SpeakOptions, SpokenTime, TimedSpeech,
    TokenBatch, TtsModel, TtsOutput,
};
use crate::lexicon::FrontEnd;
use crate::speech::{self, Readings};
use crate::{Component, run};

/// A loaded model.
pub(crate) struct TtsModelRes(RefCell<Engine>);

fn fail(e: aula_voice_tts::Error) -> Diagnostic {
    crate::convert::err_code(e.to_string(), None, "tts-error")
}

/// Calls `f` with the engine's options for `o`.
fn with_options<T>(o: &SpeakOptions, f: impl FnOnce(&Options) -> T) -> T {
    f(&Options { voice: o.voice, durations: o.durations.as_deref() })
}

/// The model of the speech of a sentence: the first voice, with the predicted durations.
struct Model<'a>(&'a mut Engine);

impl<'a> Model<'a> {
    /// The model of `engine` for the text of `front_end`: an error when the model reads the phonemes
    /// of another G2P.
    fn of(engine: &'a mut Engine, front_end: FrontEnd) -> Result<Model<'a>, Diagnostic> {
        let writes = match front_end {
            FrontEnd::British => G2p::AulaEn,
            FrontEnd::Portuguese => G2p::AulaPt,
            FrontEnd::Spanish => G2p::AulaEs,
        };
        let reads = engine.g2p();
        if reads != writes {
            return Err(crate::convert::err_code(
                format!(
                    "the model of the voice reads the phonemes of {reads:?}, and the text has those of {writes:?}"
                ),
                None,
                "tts-g2p",
            ));
        }
        Ok(Model(engine))
    }
}

impl speech::Voice for Model<'_> {
    fn hop(&self) -> i64 {
        self.0.hop() as i64
    }
    fn speak(&mut self, ids: &[u32]) -> Result<(Vec<f32>, Vec<u32>), Diagnostic> {
        let s = self.0.speak(ids, &Options::default()).map_err(fail)?;
        Ok((s.audio, s.durations))
    }
    fn durations(&mut self, ids: &[u32]) -> Result<Vec<u32>, Diagnostic> {
        self.0.durations(ids, &Options::default()).map(<[u32]>::to_vec).map_err(fail)
    }
    fn equalize(&self, samples: &mut [f32]) {
        self.0.equalize(samples);
    }
}

/// Samples a second of the speech.
const RATE: f64 = SAMPLE_RATE as f64;

fn sentence(sentence: Sentence) -> sentences::Sentence {
    sentences::Sentence { words: sentence.words, plain: sentence.plain }
}

/// Samples as WIT has them.
fn places(samples: Option<Vec<i64>>) -> Vec<u32> {
    samples.into_iter().flatten().map(|at| at as u32).collect()
}

fn clock(samples: usize, words: &[u32]) -> SentenceClock {
    SentenceClock { samples: samples as i64, words: words.iter().map(|&w| i64::from(w)).collect() }
}

fn no_speech(n: speech::NoSpeech) -> NoSpeech {
    match n {
        speech::NoSpeech::Phonemes => NoSpeech::NoPhonemes,
        speech::NoSpeech::Spoken => NoSpeech::NoSpoken,
    }
}

impl Guest for Component {
    type TtsModel = TtsModelRes;

    fn cue_sentences(
        words: Vec<String>,
        plain: Vec<String>,
        starts: Vec<u32>,
    ) -> Result<Vec<Sentence>, Diagnostic> {
        let sentences = sentences::cue_sentences(&words, &plain, &starts)
            .map_err(|message| crate::convert::err_code(message, None, "speech-sentences"))?;
        Ok(sentences.into_iter().map(|s| Sentence { words: s.words, plain: s.plain }).collect())
    }
    fn join_speech(sentences: Vec<SentenceSpeech>, pause: f64) -> CueSpeech {
        let clocks: Vec<_> = sentences.iter().map(|s| clock(s.samples.len(), &s.words)).collect();
        let sounds: Vec<_> = sentences.into_iter().map(|s| s.samples).collect();
        let samples = pace::join_sentences(&sounds, pause, RATE);
        let seconds = Clock { rate: RATE, fps: FPS }.seconds(samples.len() as i64);
        let clock = pace::pace_cue(&clocks, pause, RATE);
        CueSpeech {
            samples,
            sample_rate: RATE,
            seconds,
            words: places(clock.words),
            sentences: places(clock.sentences),
        }
    }
    fn join_times(times: Vec<SentenceTime>, pause: f64) -> CueTime {
        if times.is_empty() {
            return CueTime::NoSpeech(NoSpeech::NoPhonemes);
        }
        let (mut clocks, mut spoken, mut guesses) = (vec![], 0, vec![]);
        for time in times {
            match time {
                SentenceTime::NoSpeech(no) => return CueTime::NoSpeech(no),
                SentenceTime::Time(time) => {
                    clocks.push(clock(time.samples as usize, &time.words));
                    spoken += time.spoken;
                    guesses.extend(time.guesses);
                }
            }
        }
        let clock = pace::pace_cue(&clocks, pause, RATE);
        CueTime::Timing(CueTiming {
            samples: clock.samples as u32,
            sample_rate: RATE,
            words: places(clock.words),
            sentences: places(clock.sentences),
            spoken,
            guesses,
        })
    }
    fn warped_speech(
        audio: Vec<f32>,
        text: String,
        reference: SentenceSpeech,
    ) -> Result<SentenceSpeech, Diagnostic> {
        run(|| speech::warped(&audio, &text, &reference.into()).map(Into::into))
    }
    fn token_batches(
        text: String,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Vec<LexiconEntry>,
    ) -> Result<Vec<TokenBatch>, Diagnostic> {
        run(|| {
            let mut reader = Readings::new(lexicon, FrontEnd::of(language.into()));
            let batches = speech::token_batches(&mut reader, &text)?;
            Ok(batches.into_iter().map(|(phonemes, ids)| TokenBatch { phonemes, ids }).collect())
        })
    }
    fn weight_file(model: Vec<u8>, config: Vec<u8>) -> Result<Vec<u8>, Diagnostic> {
        run(|| aula_voice_tts::weight_file(&model, &config).map_err(fail))
    }
    fn speech_hash(
        voice: String,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        sentence: Sentence,
    ) -> Result<String, Diagnostic> {
        let sentence =
            aula_contract::SpokenSentence { plain: sentence.plain, words: sentence.words };
        run(|| crate::stored::hash(&voice, language, sentence))
    }
    fn cue_hash(
        voice: String,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        sentences: Vec<Sentence>,
        pause: f64,
    ) -> Result<String, Diagnostic> {
        run(|| crate::stored::cue_hash(&voice, language, sentences, pause))
    }
    fn site_speech(
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        prebuilt_voices: Vec<(String, Vec<String>)>,
        cues: Vec<(String, Vec<Sentence>)>,
    ) -> Result<Vec<MissingSpeech>, Diagnostic> {
        run(|| crate::stored::site_speech(language, &prebuilt_voices, cues))
    }
    fn speech_bytes(speech: SentenceSpeech) -> Vec<u8> {
        crate::stored::bytes(&speech)
    }
    fn read_speech(bytes: Vec<u8>) -> Result<SentenceSpeech, Diagnostic> {
        run(|| crate::stored::read(&bytes))
    }
    fn kept_speech(cache: String, hash: String) -> Result<Option<SentenceSpeech>, Diagnostic> {
        run(|| crate::stored::kept_speech(&cache, &hash))
    }
    fn keep_speech(
        cache: String,
        hash: String,
        speech: SentenceSpeech,
    ) -> Result<SentenceSpeech, Diagnostic> {
        run(|| crate::stored::keep_speech(&cache, &hash, &speech))
    }
    fn kept_time(
        cache: String,
        version: String,
        hash: String,
    ) -> Result<Option<SentenceTime>, Diagnostic> {
        run(|| crate::stored::kept_time(&cache, &version, &hash))
    }
    fn keep_time(
        cache: String,
        version: String,
        hash: String,
        time: SentenceTime,
    ) -> Result<(), Diagnostic> {
        run(|| crate::stored::keep_time(&cache, &version, &hash, time))
    }
    fn kept_measured(cache: String, hash: String) -> Result<Option<MeasuredCue>, Diagnostic> {
        run(|| crate::stored::kept_measured(&cache, &hash))
    }
    fn keep_measured(cache: String, hash: String, cue: MeasuredCue) -> Result<(), Diagnostic> {
        run(|| crate::stored::keep_measured(&cache, &hash, cue))
    }
    fn speech_wav(wav: Vec<u8>) -> Result<Vec<f32>, Diagnostic> {
        run(|| crate::stored::speech_wav(&wav))
    }
}

impl GuestTtsModel for TtsModelRes {
    fn load(weights: Vec<u8>) -> Result<TtsModel, Diagnostic> {
        run(|| {
            let engine = Engine::new(&weights).map_err(fail)?;
            Ok(TtsModel::new(TtsModelRes(RefCell::new(engine))))
        })
    }
    fn hop(&self) -> u32 {
        self.0.borrow().hop() as u32
    }
    fn set_parity(&self, parity: bool) {
        self.0.borrow_mut().set_parity(parity);
    }
    fn memory_bytes(&self) -> u64 {
        self.0.borrow().memory_bytes() as u64
    }
    fn speak(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<TtsOutput, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let s = with_options(&options, |o| engine.speak(&tokens, o)).map_err(fail)?;
            let spectrum = engine.spectrum(&s);
            Ok(TtsOutput { audio: s.audio, durations: s.durations, spectrum })
        })
    }
    fn durations(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<Vec<u32>, Diagnostic> {
        run(|| {
            with_options(&options, |o| {
                self.0.borrow_mut().durations(&tokens, o).map(|d| d.to_vec())
            })
            .map_err(fail)
        })
    }
    fn encode(&self, tokens: Vec<u32>, options: SpeakOptions) -> Result<Encoding, Diagnostic> {
        run(|| {
            let e =
                with_options(&options, |o| self.0.borrow_mut().encode(&tokens, o)).map_err(fail)?;
            Ok(Encoding { encoder: e.encoder, logits: e.logits })
        })
    }
    fn speak_sentence(
        &self,
        text: Sentence,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
    ) -> Result<Result<SentenceSpeech, NoSpeech>, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let front_end = FrontEnd::of(language.into());
            let mut model = Model::of(&mut engine, front_end)?;
            let mut reader = Readings::new(Vec::new(), front_end);
            let spoken = speech::speak(&mut model, &mut reader, &sentence(text))?;
            Ok(spoken.map(Into::into).map_err(no_speech))
        })
    }
    fn measure_cue(
        &self,
        sentences: Vec<Sentence>,
        pause: f64,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
    ) -> Result<Result<MeasuredCue, NoSpeech>, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let front_end = FrontEnd::of(language.into());
            let mut model = Model::of(&mut engine, front_end)?;
            let mut reader = Readings::new(Vec::new(), front_end);
            let (mut clocks, mut sounds, mut speech) = (vec![], vec![], vec![]);
            for text in sentences {
                let one = match speech::measure(&mut model, &mut reader, &sentence(text))? {
                    Ok(one) => one,
                    Err(no) => return Ok(Err(no_speech(no))),
                };
                let samples = one.speech.samples.len() as u32;
                speech.push(TimedSpeech {
                    samples,
                    sound: (one.sound.start as u32, one.sound.end as u32),
                    tokens: one.tokens,
                    frames: one.frames,
                });
                clocks.push(SentenceClock { samples: samples.into(), words: one.speech.words });
                sounds.push(one.speech.samples);
            }
            let clock = pace::pace_cue(&clocks, pause, RATE);
            let samples = pace::join_sentences(&sounds, pause, RATE);
            Ok(Ok(MeasuredCue {
                samples: clock.samples as u32,
                sample_rate: RATE,
                words: places(clock.words),
                sentences: places(clock.sentences),
                gap: pace::sentence_gap(pause, RATE) as u32,
                // JSON has no infinity: silence is the level of the gate.
                loudness: aula_stage::loudness::loudness(&samples).max(-70.0),
                speech,
            }))
        })
    }
    fn time_sentence(
        &self,
        text: Sentence,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
    ) -> Result<SentenceTime, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let front_end = FrontEnd::of(language.into());
            let mut model = Model::of(&mut engine, front_end)?;
            let mut reader = Readings::new(Vec::new(), front_end);
            let text = sentence(text);
            let (clock, spoken) = match speech::time(&mut model, &mut reader, &text)? {
                Ok(timed) => timed,
                Err(no) => return Ok(SentenceTime::NoSpeech(no_speech(no))),
            };
            Ok(SentenceTime::Time(SpokenTime {
                samples: clock.samples as u32,
                words: clock.words.into_iter().map(|word| word as u32).collect(),
                spoken: spoken as u32,
                guesses: front_end.guesses(&text.words.join(" "))?,
            }))
        })
    }
}
