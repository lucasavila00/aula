//! The stored speech of a sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)): its name, its
//! bytes, and its file in the asset cache. aula-cloud has the same bytes at the same names. The
//! predicted time of a sentence is in the cache too, at the name of its speech by the default voice, and so is the measured
//! speech of a cue. The samples of the audio that a speech server gives are read here too.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use aula_contract::{
    MissingSpeech, NarrationLanguage, SPEECH_FOLDER, SPEECH_START, SpeechClock, SpeechKey,
    SpokenSentence, speech_hash,
};
use aula_diagnostic::Diagnostic;
use aula_site::catalog::{SAMPLE_RATE, default_voice, known_voice};
use serde::Serialize;
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};

use crate::cue::MeasuredCue;
use crate::speech::{SentenceSpeech, SentenceTime};

/// The value of a sample of 1 in a stored speech.
const FULL: f32 = 32_767.0;

/// The name of the speech of `sentence` by `voice`, a voice of aula, in `language`.
///
/// # Errors
///
/// `voice-unknown`: `voice` is not a voice of aula.
pub fn hash(
    voice: &str,
    language: NarrationLanguage,
    sentence: &SpokenSentence,
) -> Result<String, Diagnostic> {
    let voice = known_voice(voice)?;
    Ok(speech_hash(&SpeechKey {
        language,
        sentence: sentence.clone(),
        version: voice.version.to_owned(),
        voice: voice.id.to_owned(),
    }))
}

/// The speech that a site with only voices of aula needs, with the versions of the catalogue ([`aula_contract::site_speech`]).
///
/// # Errors
///
/// `voice-unknown`: one of `prebuilt_voices` is not a voice of aula. Or a cue has a video that is not one of them.
pub fn site_speech(
    language: NarrationLanguage,
    prebuilt_voices: &[(String, Vec<String>)],
    cues: &[(String, Vec<SpokenSentence>)],
) -> Result<Vec<MissingSpeech>, Diagnostic> {
    let ids = prebuilt_voices.iter().flat_map(|(_, voices)| voices);
    let version = |id: &String| Ok((id.clone(), known_voice(id)?.version.to_owned()));
    let versions = ids.map(version).collect::<Result<BTreeMap<_, _>, Diagnostic>>()?;
    let voices = prebuilt_voices.iter().map(|(video, voices)| (&**video, &**voices)).collect();
    let cues = cues.iter().map(|(video, sentences)| (&**video, &**sentences));
    aula_contract::site_speech(language, &versions, &voices, cues).map_err(Diagnostic::error)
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
    let pcm = |sample: &f32| ((sample.clamp(-1.0, 1.0) * FULL).round() as i16).to_le_bytes();
    out.extend(speech.samples.iter().flat_map(pcm));
    out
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

/// A value of the live voice of a language that the asset cache keeps. A next run reads the file, and does not make the value
/// again.
pub trait Stored: Sized {
    /// The bytes of its file.
    fn to_bytes(&self) -> Vec<u8>;
    /// The value of the bytes of a file.
    ///
    /// # Errors
    ///
    /// The bytes are not such a file.
    fn from_bytes(bytes: &[u8]) -> Result<Self, Diagnostic>;
}

impl Stored for SentenceSpeech {
    fn to_bytes(&self) -> Vec<u8> {
        bytes(self)
    }
    fn from_bytes(bytes: &[u8]) -> Result<Self, Diagnostic> {
        read(bytes)
    }
}

/// A file with the JSON of its value.
macro_rules! json {
    ($($stored:ty),*) => {$(
        impl Stored for $stored {
            fn to_bytes(&self) -> Vec<u8> {
                json_bytes(self)
            }
            fn from_bytes(bytes: &[u8]) -> Result<Self, Diagnostic> {
                of_json(bytes)
            }
        }
    )*};
}
json!(SentenceTime, MeasuredCue);

fn json_bytes(value: &impl Serialize) -> Vec<u8> {
    serde_json::to_vec(value).expect("a stored value is JSON")
}

fn of_json<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, Diagnostic> {
    serde_json::from_slice(bytes).map_err(|error| Diagnostic::error(error.to_string()))
}

/// The files of the live voice of a language in the asset cache.
pub struct Cache<'a> {
    /// The folder of the asset cache.
    pub folder: &'a Path,
    /// The version of aula. Only that version reads its predicted times: two versions on one computer can have two forms of
    /// the file.
    pub version: &'a str,
    /// The language.
    pub language: NarrationLanguage,
}

impl Cache<'_> {
    fn name(&self, sentence: &SpokenSentence) -> Result<String, Diagnostic> {
        hash(default_voice(self.language), self.language, sentence)
    }

    /// The file of the speech of `sentence`.
    pub fn speech(&self, sentence: &SpokenSentence) -> Result<PathBuf, Diagnostic> {
        Ok(self.folder.join(SPEECH_FOLDER).join(self.name(sentence)?))
    }

    /// The file of the predicted time of `sentence`.
    pub fn time(&self, sentence: &SpokenSentence) -> Result<PathBuf, Diagnostic> {
        let name = format!("{}.json", self.name(sentence)?);
        Ok(self.folder.join("aula-times").join(self.version).join(name))
    }

    /// The file of the measured cue of `sentences` with `pause` seconds between them. Its name is of the names of the speech
    /// of its sentences.
    pub fn measured(
        &self,
        sentences: &[SpokenSentence],
        pause: f64,
    ) -> Result<PathBuf, Diagnostic> {
        let names = sentences.iter().map(|one| self.name(one)).collect::<Result<Vec<_>, _>>()?;
        let name = Sha256::digest(format!("{} {pause}", names.join(" ")));
        Ok(self.folder.join("aula-measured").join(format!("{name:x}.json")))
    }
}

/// The samples of the speech `wav` of a voice service, mono, at the rate of the voices: resampled
/// by the resampler of the mix when the file has another rate.
///
/// # Errors
///
/// `wav` is not a WAV file of speech.
pub fn speech_wav(wav: &[u8]) -> Result<Vec<f32>, Diagnostic> {
    let (rate, samples) = aula_media::speech_samples(wav).map_err(Diagnostic::error)?;
    if rate == SAMPLE_RATE {
        return Ok(samples);
    }
    let resampler =
        aula_stage::resample::Resampler::new(rate, SAMPLE_RATE).map_err(Diagnostic::error)?;
    let count = resampler.length(samples.len());
    Ok(resampler.resample(&samples, 0, 0, count))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_speech_at_another_rate_comes_back_at_the_rate_of_the_voices() {
        let rate = 2 * SAMPLE_RATE;
        let samples: Vec<f32> = (0..1000).map(|i| (i as f32 / 10.0).sin() / 4.0).collect();
        assert_eq!(speech_wav(&aula_media::float_wav(&samples, rate)).unwrap().len(), 500);
        let same = aula_media::float_wav(&samples, SAMPLE_RATE);
        assert_eq!(speech_wav(&same).unwrap(), samples);
        assert!(speech_wav(&[0; 10]).is_err());
    }
}
