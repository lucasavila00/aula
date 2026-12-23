//! The `tts` interface: the narrator's inference engine (crates/aula-voice-tts) as a resource, and
//! the speech of a cue (`speech.rs`). This file only converts types.

use std::cell::RefCell;

use aula_stage::Clock;
use aula_stage::chapter::FPS;
use aula_voice_tts::{Engine, G2p, Options, SAMPLE_RATE};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::LexiconEntry;
use crate::bindings::exports::aula::engine::tts::{
    CueKey, CuePhonemes, CueSpeech, CueText, CueTiming, Encoding, Guest, GuestTtsModel, KeptTiming,
    MadeSpeech, NoSpeech, SpeakOptions, TokenBatch, TtsModel, TtsOutput,
};
use crate::lexicon::FrontEnd;
use crate::speech::{self, Readings};
use crate::text::{spoken_cue, spoken_record};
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

/// The model of the speech of a cue: the first voice, with the predicted durations.
struct Model<'a>(&'a mut Engine);

impl<'a> Model<'a> {
    /// The model of `engine` for the text of `front_end`: an error when the model reads the phonemes
    /// of another G2P.
    fn of(engine: &'a mut Engine, front_end: FrontEnd) -> Result<Model<'a>, Diagnostic> {
        let writes = match front_end {
            FrontEnd::British => G2p::AulaEn,
            FrontEnd::Portuguese => G2p::AulaPt,
            FrontEnd::Spanish => G2p::Misaki,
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
}

fn cue(c: CueText) -> speech::Cue {
    speech::Cue { words: c.words, sentences: c.sentences, pause: c.sentence_pause }
}

/// `speech` with its length in seconds.
fn made(speech: CueSpeech) -> MadeSpeech {
    let CueSpeech { samples, clock } = speech;
    let seconds = Clock { rate: f64::from(SAMPLE_RATE), fps: FPS }.seconds(samples.len() as i64);
    MadeSpeech { samples, seconds, clock }
}

fn no_speech(n: speech::NoSpeech) -> NoSpeech {
    match n {
        speech::NoSpeech::Phonemes => NoSpeech::NoPhonemes,
        speech::NoSpeech::Spoken => NoSpeech::NoSpoken,
    }
}

impl Guest for Component {
    type TtsModel = TtsModelRes;

    fn warped_speech(
        sounds: Vec<Vec<f32>>,
        c: CueText,
        reference: CueSpeech,
    ) -> Result<MadeSpeech, Diagnostic> {
        run(|| {
            let clock = spoken_cue(reference.clock);
            let (samples, clock) = speech::warped(&sounds, &cue(c), &reference.samples, &clock)?;
            Ok(made(CueSpeech { samples, clock: spoken_record(clock) }))
        })
    }
    fn sentence_texts(c: CueText) -> Result<Vec<String>, Diagnostic> {
        run(|| speech::sentence_texts(&cue(c)))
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
    fn cue_build(core: Vec<Vec<u8>>) -> String {
        crate::cues::build(&core)
    }
    fn kept_cue(
        cues: String,
        build: String,
        key: CueKey,
    ) -> Result<Option<KeptTiming>, Diagnostic> {
        run(|| crate::cues::kept(&cues, &build, &key))
    }
    fn keep_cue(
        cues: String,
        build: String,
        key: CueKey,
        timing: KeptTiming,
    ) -> Result<(), Diagnostic> {
        run(|| crate::cues::keep(&cues, &build, &key, &timing))
    }
    fn cue_hash(build: String, key: CueKey) -> String {
        crate::cues::hash(&build, &key)
    }
    fn finished_cue(speech: CueSpeech) -> Vec<u8> {
        crate::cues::finished(&speech)
    }
    fn read_finished_cue(bytes: Vec<u8>) -> Result<MadeSpeech, Diagnostic> {
        run(|| crate::cues::read_finished(&bytes).map(made))
    }
    fn speech_wav(wav: Vec<u8>) -> Result<Vec<f32>, Diagnostic> {
        run(|| crate::cues::speech_wav(&wav))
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
    fn speak_cue(
        &self,
        c: CueText,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Vec<LexiconEntry>,
    ) -> Result<Result<MadeSpeech, NoSpeech>, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let front_end = FrontEnd::of(language.into());
            let mut model = Model::of(&mut engine, front_end)?;
            let mut reader = Readings::new(lexicon, front_end);
            let spoken = speech::speak(&mut model, &mut reader, &cue(c))?;
            Ok(spoken
                .map(|(samples, clock)| made(CueSpeech { samples, clock: spoken_record(clock) }))
                .map_err(no_speech))
        })
    }
    fn time_cue(
        &self,
        c: CueText,
        language: crate::bindings::aula::engine::types::NarrationLanguage,
        lexicon: Vec<LexiconEntry>,
    ) -> Result<Result<CueTiming, NoSpeech>, Diagnostic> {
        run(|| {
            let mut engine = self.0.borrow_mut();
            let front_end = FrontEnd::of(language.into());
            let mut model = Model::of(&mut engine, front_end)?;
            let mut reader = Readings::new(lexicon, front_end);
            let c = cue(c);
            let clock = match speech::time(&mut model, &mut reader, &c)? {
                Ok(clock) => clock,
                Err(no) => return Ok(Err(no_speech(no))),
            };
            let (phonemes, alone, guesses) = speech::cue_phonemes(&mut reader, &c.words)?;
            Ok(Ok(CueTiming {
                clock: spoken_record(clock),
                phonemes: CuePhonemes { phonemes, alone, guesses },
            }))
        })
    }
}
