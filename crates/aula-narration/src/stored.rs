//! The stored speech of a sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)): what its name
//! comes from, and its bytes.

use std::io::{self, Read};

use aula_contract::{NarrationLanguage, SpeechSentence};
use aula_diagnostic::Diagnostic;
use aula_timing::SAMPLE_RATE;
use aula_voices::live_voice;
use serde::{Deserialize, Serialize};

use crate::script::SpokenSentence;
use crate::speech::{SentenceSpeech, SentenceTime};

/// The first bytes of a stored speech: [`bytes`] has the form.
const SPEECH_START: &[u8; 8] = b"aulaspk1";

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

/// All of a stored speech but its samples.
#[derive(Serialize, Deserialize)]
struct SpeechClock {
    /// The number of its samples.
    samples: u32,
    /// The sample where each word of its sentence starts: one for each of `SpokenSentence::words`.
    words: Vec<u32>,
    /// What the voice of the browser needs to speak it: none for the speech of a server.
    browser: Option<SpeechSentence>,
}

impl SpeechClock {
    /// The clock at the start of the stored speech `file`. After it, `file` is at the samples.
    fn read(file: &mut impl Read) -> io::Result<Self> {
        let mut head = [0; 12];
        file.read_exact(&mut head)?;
        let size = head.strip_prefix(SPEECH_START).and_then(|size| size.try_into().ok());
        let size =
            size.ok_or_else(|| io::Error::other("the file is not the speech of a sentence"))?;
        let mut clock = Vec::new();
        file.take(u32::from_le_bytes(size).into()).read_to_end(&mut clock)?;
        Ok(serde_json::from_slice(&clock)?)
    }
}

/// The bytes of a stored speech:
///
/// 1. `aulaspk1`.
/// 2. The length of the clock in bytes: 4 bytes, little-endian.
/// 3. The clock in JSON: `samples`, the number of the samples, `words`, the sample where each word of the sentence starts, and
///    `browser`, what the voice of the browser needs to speak the sentence. The speech of a server does not have the last one.
/// 4. The samples: mono, 48,000 a second, as signed 16-bit PCM, little-endian. A sample from -1 to 1 is multiplied by 32,767
///    and rounded. A reader divides by 32,767.
///
/// Each release reads the speech that another one stored, so from aula v1 this form never changes.
#[must_use]
pub fn bytes(speech: &SentenceSpeech) -> Vec<u8> {
    let clock = SpeechClock {
        samples: speech.samples.len() as u32,
        words: speech.words.clone(),
        browser: speech.browser.clone(),
    };
    let head = serde_json::to_vec(&clock).unwrap_or_default();
    let mut out = Vec::with_capacity(12 + head.len() + 2 * speech.samples.len());
    out.extend_from_slice(SPEECH_START);
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    out.extend(pcm(&speech.samples).flat_map(i16::to_le_bytes));
    out
}

/// The samples `samples` of a speech as its file has them.
fn pcm(samples: &[f32]) -> impl Iterator<Item = i16> {
    samples.iter().map(|sample| (sample.clamp(-1.0, 1.0) * FULL).round() as i16)
}

/// The sample that a reader makes of `sample`, one of a file.
fn read_sample(sample: i16) -> f32 {
    f32::from(sample) / FULL
}

/// The samples `samples` of a speech as a reader of its file has them.
pub(crate) fn rounded(samples: &[f32]) -> Vec<f32> {
    pcm(samples).map(read_sample).collect()
}

/// The WAV file of `speech`, with the samples of its stored speech ([`bytes`]).
#[must_use]
pub fn wav(speech: &SentenceSpeech) -> Vec<u8> {
    aula_media::pcm_wav(&pcm(&speech.samples).collect::<Vec<_>>(), SAMPLE_RATE as u32)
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
        pcm.iter().map(|sample| read_sample(i16::from_le_bytes(*sample))).collect();
    if clock.samples as usize != samples.len() {
        return Err(bad("the clock and the samples differ"));
    }
    Ok(SentenceSpeech { samples, words: clock.words, browser: clock.browser })
}

/// The time of the speech of `bytes` ([`bytes`]): it reads no sample.
///
/// # Errors
///
/// `bytes` does not start as a stored speech.
pub fn time(bytes: &[u8]) -> Result<SentenceTime, Diagnostic> {
    let SpeechClock { samples, words, .. } =
        SpeechClock::read(&mut &*bytes).map_err(|error| Diagnostic::error(error.to_string()))?;
    Ok(SentenceTime::Spoken { samples, words, spoken: None })
}
