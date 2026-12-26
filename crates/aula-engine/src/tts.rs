//! The `tts` interface: the text, the sounds and the times of the speech of a sentence (`speech.rs`). A host runs the
//! model of the voice. This file only converts types.

use aula_contract::SpokenSentence;
use aula_narration::lexicon::FrontEnd;
use aula_narration::{speech, stored};
use aula_script::pace::{self, SentenceClock};
use aula_script::sentences;
use aula_stage::Clock;
use aula_stage::chapter::FPS;
use aula_voice_tts::SAMPLE_RATE;

use crate::bindings::aula::engine::types::{Diagnostic, NarrationLanguage};
use crate::bindings::exports::aula::engine::engine::LexiconEntry;
use crate::bindings::exports::aula::engine::tts::{
    CueSpeech, Guest, MissingSpeech, Sentence, SentenceSpeech, SpeechKey, TokenBatch,
};
use crate::convert::diagnostic;
use crate::{Component, run};

/// Samples a second of the speech.
const RATE: f64 = SAMPLE_RATE as f64;

/// Samples as WIT has them.
fn places(samples: Option<Vec<i64>>) -> Vec<u32> {
    samples.into_iter().flatten().map(|at| at as u32).collect()
}

fn clock(samples: usize, words: &[u32]) -> SentenceClock {
    SentenceClock { samples: samples as i64, words: words.iter().map(|&w| i64::from(w)).collect() }
}

fn spoken(Sentence { words, plain }: Sentence) -> SpokenSentence {
    SpokenSentence { plain, words }
}

fn own_speech(SentenceSpeech { samples, words }: SentenceSpeech) -> speech::SentenceSpeech {
    speech::SentenceSpeech { samples, words }
}

fn wit_speech(speech::SentenceSpeech { samples, words }: speech::SentenceSpeech) -> SentenceSpeech {
    SentenceSpeech { samples, words }
}

/// Runs `work`, and gives its error in the WIT form.
fn answer<T>(
    work: impl FnOnce() -> Result<T, aula_diagnostic::Diagnostic>,
) -> Result<T, Diagnostic> {
    run(|| work().map_err(|error| diagnostic(&error)))
}

impl Guest for Component {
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
    fn warped_speech(
        audio: Vec<f32>,
        text: String,
        reference: SentenceSpeech,
    ) -> Result<SentenceSpeech, Diagnostic> {
        answer(|| speech::warped(&audio, &text, &own_speech(reference)).map(wit_speech))
    }
    fn token_batches(
        text: String,
        language: NarrationLanguage,
        lexicon: Vec<LexiconEntry>,
    ) -> Result<Vec<TokenBatch>, Diagnostic> {
        run(|| {
            let batches =
                crate::text::token_batches(&text, lexicon, FrontEnd::of(language.into()))?;
            Ok(batches.into_iter().map(|(phonemes, ids)| TokenBatch { phonemes, ids }).collect())
        })
    }
    fn speech_hash(
        voice: String,
        language: NarrationLanguage,
        sentence: Sentence,
    ) -> Result<String, Diagnostic> {
        answer(|| stored::hash(&voice, language.into(), &spoken(sentence)))
    }
    fn site_speech(
        language: NarrationLanguage,
        prebuilt_voices: Vec<(String, Vec<String>)>,
        cues: Vec<(String, Vec<Sentence>)>,
    ) -> Result<Vec<MissingSpeech>, Diagnostic> {
        let cues: Vec<(String, Vec<SpokenSentence>)> = cues
            .into_iter()
            .map(|(video, sentences)| (video, sentences.into_iter().map(spoken).collect()))
            .collect();
        let speech = answer(|| stored::site_speech(language.into(), &prebuilt_voices, &cues))?;
        let missing = |aula_contract::MissingSpeech { hash, key }| {
            let aula_contract::SpeechKey { cache, sentence, voice, .. } = key;
            let SpokenSentence { plain, words } = sentence;
            let sentence = Sentence { words, plain };
            MissingSpeech { hash, key: SpeechKey { cache, language, sentence, voice } }
        };
        Ok(speech.into_iter().map(missing).collect())
    }
    fn speech_bytes(speech: SentenceSpeech) -> Vec<u8> {
        stored::bytes(&own_speech(speech))
    }
    fn read_speech(bytes: Vec<u8>) -> Result<SentenceSpeech, Diagnostic> {
        answer(|| stored::read(&bytes).map(wit_speech))
    }
    fn speech_wav(wav: Vec<u8>) -> Result<Vec<f32>, Diagnostic> {
        answer(|| stored::speech_wav(&wav))
    }
}
