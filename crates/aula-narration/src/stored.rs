//! The stored speech of a sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)): what its name
//! comes from, and its bytes. The measured speech of a cue is in the cache too. The samples of the audio that a
//! speech server gives are read here too.

use aula_contract::{NarrationLanguage, SPEECH_START, SpeechClock, SpokenSentence};
use aula_diagnostic::Diagnostic;
use aula_sound::resample::resampled;
use aula_timing::SAMPLE_RATE;
use aula_voices::live_voice;
use serde::Serialize;

use crate::cue::MeasuredCue;
use crate::speech::SentenceSpeech;

/// The value of a sample of 1 in a stored speech.
const FULL: f32 = 32_767.0;

/// All that decides the speech of one sentence, and nothing else ([ADR 59]). The name of its file comes from it.
///
/// [ADR 59]: ../../../docs/adr/59-speech-is-one-sentence.md
#[derive(Clone, Serialize)]
pub struct SpeechKey {
    /// The samples a second of the speech: releases with another rate can use the same cache.
    rate: u32,
    /// The language of the project.
    pub language: NarrationLanguage,
    /// The sentence.
    pub sentence: SpokenSentence,
    /// The version of the voice. Another text gives all the speech of the voice a new name, so it is made again.
    pub version: String,
    /// The id of the voice.
    pub voice: String,
}

impl SpeechKey {
    /// That of `sentence` in `language` by the voice `voice` of the version `version`.
    #[must_use]
    pub fn new(
        language: NarrationLanguage,
        sentence: &SpokenSentence,
        version: String,
        voice: String,
    ) -> Self {
        Self { rate: SAMPLE_RATE as u32, language, sentence: sentence.clone(), version, voice }
    }

    /// That of `sentence` by the live voice of `language`.
    #[must_use]
    pub fn live(language: NarrationLanguage, sentence: &SpokenSentence) -> Self {
        let voice = live_voice(language);
        Self::new(language, sentence, voice.version.to_owned(), voice.id.to_owned())
    }
}

/// The bytes of a stored speech: the form is at [`SPEECH_START`].
#[must_use]
pub fn bytes(speech: &SentenceSpeech) -> Vec<u8> {
    let clock = SpeechClock { samples: speech.samples.len() as u32, words: speech.words.clone() };
    let head = serde_json::to_vec(&clock).unwrap_or_default();
    let mut out = Vec::with_capacity(12 + head.len() + 2 * speech.samples.len());
    out.extend_from_slice(SPEECH_START);
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    out.extend(pcm(speech).flat_map(i16::to_le_bytes));
    out
}

/// The samples of `speech` as its file has them.
fn pcm(speech: &SentenceSpeech) -> impl Iterator<Item = i16> {
    speech.samples.iter().map(|sample| (sample.clamp(-1.0, 1.0) * FULL).round() as i16)
}

/// The WAV file of `speech`, with the samples of its stored speech ([`bytes`]).
#[must_use]
pub fn wav(speech: &SentenceSpeech) -> Vec<u8> {
    aula_media::pcm_wav(&pcm(speech).collect::<Vec<_>>(), SAMPLE_RATE as u32, 1)
}

/// The speech of `bytes` ([`bytes`]).
///
/// # Errors
///
/// `bytes` is not a stored speech.
pub fn read(bytes: &[u8]) -> Result<SentenceSpeech, Diagnostic> {
    let bad =
        |why: &str| Diagnostic::error(format!("the bytes are not the speech of a sentence: {why}"));
    let mut data = bytes;
    let clock = SpeechClock::read(&mut data).map_err(|error| bad(&error.to_string()))?;
    let pcm = data.as_chunks::<2>().0;
    let samples: Vec<f32> =
        pcm.iter().map(|sample| f32::from(i16::from_le_bytes(*sample)) / FULL).collect();
    if clock.samples as usize != samples.len() {
        return Err(bad("the clock and the samples differ"));
    }
    Ok(SentenceSpeech { samples, words: clock.words })
}

/// The file of a measured cue is the JSON of its value.
impl MeasuredCue {
    /// The bytes of its file.
    #[must_use]
    pub fn to_bytes(&self) -> Vec<u8> {
        serde_json::to_vec(self).expect("a measured cue is JSON")
    }

    /// The value of the bytes of a file.
    ///
    /// # Errors
    ///
    /// The bytes are not such a file.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Diagnostic> {
        serde_json::from_slice(bytes).map_err(|error| Diagnostic::error(error.to_string()))
    }
}

/// The samples of the speech `wav` of a voice service, mono, at the rate of the video: resampled
/// when the file has another rate.
///
/// # Errors
///
/// `wav` is not a WAV file of speech.
pub fn speech_wav(wav: &[u8]) -> Result<Vec<f32>, Diagnostic> {
    let (rate, samples) = aula_media::speech_samples(wav).map_err(Diagnostic::error)?;
    resampled(samples, rate, SAMPLE_RATE as u32).map_err(Diagnostic::error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_speech_at_another_rate_comes_back_at_the_rate_of_the_video() {
        let samples: Vec<f32> = (0..1000).map(|i| (i as f32 / 10.0).sin() / 4.0).collect();
        assert_eq!(speech_wav(&aula_media::float_wav(&samples, 24_000)).unwrap().len(), 2000);
        let same = aula_media::float_wav(&samples, SAMPLE_RATE as u32);
        assert_eq!(speech_wav(&same).unwrap(), samples);
        assert!(speech_wav(&[0; 10]).is_err());
    }
}
