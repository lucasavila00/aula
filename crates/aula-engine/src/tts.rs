//! The `tts` interface: the text, the sounds and the times of the speech of a sentence (`speech.rs`). A host runs the
//! model of the voice. This file only converts types.

use aula_contract::SpokenSentence;
use aula_narration::{cue, speech, stored};
use aula_script::sentences;
use aula_stage::Clock;
use aula_stage::chapter::FPS;
use aula_voice_tts::SAMPLE_RATE;

use crate::bindings::aula::engine::types::{Diagnostic, NarrationLanguage};
use crate::bindings::exports::aula::engine::tts::{
    CueSpeech, Guest, MissingSpeech, Sentence, SentenceSpeech, SpeechKey,
};
use crate::convert::diagnostic;
use crate::{Component, run};

/// Samples a second of the speech.
const RATE: f64 = SAMPLE_RATE as f64;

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
        let sentences = sentences.into_iter().map(own_speech).collect();
        let cue::CueSpeech { samples, words, sentences } = cue::joined(sentences, pause);
        let seconds = Clock { rate: RATE, fps: FPS }.seconds(samples.len() as i64);
        CueSpeech { samples, sample_rate: RATE, seconds, words, sentences }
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
        versions: Vec<(String, String)>,
        prebuilt_voices: Vec<(String, Vec<String>)>,
        cues: Vec<(String, Vec<Sentence>)>,
    ) -> Result<Vec<MissingSpeech>, Diagnostic> {
        let cues: Vec<(String, Vec<SpokenSentence>)> = cues
            .into_iter()
            .map(|(video, sentences)| (video, sentences.into_iter().map(spoken).collect()))
            .collect();
        let versions = versions.into_iter().collect();
        let voices = prebuilt_voices.iter().map(|(video, ids)| (&**video, &**ids)).collect();
        let cues = cues.iter().map(|(video, sentences)| (&**video, &**sentences));
        let speech = answer(|| {
            aula_contract::site_speech(language.into(), &versions, &voices, cues)
                .map_err(aula_diagnostic::Diagnostic::error)
        })?;
        let missing = |aula_contract::MissingSpeech { hash, key }| {
            let aula_contract::SpeechKey { sentence, version, voice, .. } = key;
            let SpokenSentence { plain, words } = sentence;
            let sentence = Sentence { words, plain };
            MissingSpeech { hash, key: SpeechKey { language, sentence, version, voice } }
        };
        Ok(speech.into_iter().map(missing).collect())
    }
    fn speech_bytes(speech: SentenceSpeech) -> Vec<u8> {
        stored::bytes(&own_speech(speech))
    }
    fn read_speech(bytes: Vec<u8>) -> Result<SentenceSpeech, Diagnostic> {
        answer(|| stored::read(&bytes).map(wit_speech))
    }
}
