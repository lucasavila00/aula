//! The stored speech of a sentence ([ADR 59](../../../docs/adr/59-speech-is-one-sentence.md)): its name, its
//! bytes, and its file in the cache of the command. aula-cloud has the same bytes at the same names. The
//! predicted time of a sentence is in the cache too, at the name of its speech by the default voice. The
//! samples of the audio that a speech server gives are read here too.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use aula_contract::{
    SPEECH_FOLDER, SPEECH_START, SpeechClock, SpeechKey, SpeechSentence, SpokenSentence,
    speech_hash,
};
use aula_diagnostic as d;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::bindings::aula::engine::types::{Diagnostic, NarrationLanguage};
use crate::bindings::exports::aula::engine::engine::{UnclearKind, UnclearWord};
use crate::bindings::exports::aula::engine::tts::{
    MeasuredCue, MissingSpeech, NoSpeech, Sentence, SentenceSpeech, SentenceTime,
    SpeechKey as WitKey, SpokenTime, TimedSpeech,
};
use crate::speech::Speech;

/// The folder of the predicted times in the cache. It has one folder for each version of aula, which only that
/// version reads: two versions on one computer can have two forms of the file.
const TIMES_FOLDER: &str = "aula-times/";
/// The folder of the measured cues in the cache.
const MEASURED_FOLDER: &str = "aula-measured/";
/// The value of a sample of 1 in a stored speech.
const FULL: f32 = 32_767.0;

fn failure(message: String) -> Diagnostic {
    crate::convert::diagnostic(&d::Diagnostic::error(message))
}

/// The name of the speech of `sentence` by `voice` in `language`.
pub(crate) fn hash(
    voice: &str,
    language: NarrationLanguage,
    sentence: SpokenSentence,
) -> Result<String, Diagnostic> {
    let voice = aula_site::catalog::known_voice(voice)
        .map_err(|error| crate::convert::diagnostic(&error))?;
    Ok(speech_hash(&SpeechKey {
        cache: voice.cache,
        language: language.into(),
        sentence,
        voice: voice.id.to_owned(),
    }))
}

/// The cache number of each voice of `prebuilt_voices`, from the catalogue.
fn cache_numbers(
    prebuilt_voices: &[(String, Vec<String>)],
) -> Result<BTreeMap<String, u32>, Diagnostic> {
    let voices = prebuilt_voices.iter().flat_map(|(_, voices)| voices);
    let number = |id: &String| {
        let voice = aula_site::catalog::known_voice(id)
            .map_err(|error| crate::convert::diagnostic(&error))?;
        Ok((id.clone(), voice.cache))
    };
    voices.map(number).collect()
}

/// The voices of each video, as the contract takes them.
fn voices(prebuilt_voices: &[(String, Vec<String>)]) -> BTreeMap<&str, &[String]> {
    prebuilt_voices.iter().map(|(video, voices)| (&**video, &**voices)).collect()
}

/// The sentences of each cue, as the contract takes them.
fn spoken_cues(cues: Vec<(String, Vec<Sentence>)>) -> Vec<(String, Vec<SpokenSentence>)> {
    let spoken = |Sentence { words, plain }| SpokenSentence { plain, words };
    cues.into_iter()
        .map(|(video, sentences)| (video, sentences.into_iter().map(spoken).collect()))
        .collect()
}

/// The speech that a site needs, with the cache numbers of the catalogue ([`aula_contract::site_speech`]).
pub(crate) fn site_speech(
    language: NarrationLanguage,
    prebuilt_voices: &[(String, Vec<String>)],
    cues: Vec<(String, Vec<Sentence>)>,
) -> Result<Vec<MissingSpeech>, Diagnostic> {
    let numbers = cache_numbers(prebuilt_voices)?;
    let cues = spoken_cues(cues);
    let cues = cues.iter().map(|(video, sentences)| (&**video, &**sentences));
    let speech =
        aula_contract::site_speech(language.into(), &numbers, &voices(prebuilt_voices), cues)
            .map_err(failure)?;
    Ok(speech
        .into_iter()
        .map(|aula_contract::MissingSpeech { hash, key }| MissingSpeech {
            hash,
            key: speech_key(language, key),
        })
        .collect())
}

fn speech_key(language: NarrationLanguage, key: SpeechKey) -> WitKey {
    let SpeechKey { cache, sentence: SpokenSentence { plain, words }, voice, .. } = key;
    WitKey { cache, language, sentence: Sentence { words, plain }, voice }
}

/// The bytes of a stored speech: the form is at [`SPEECH_START`].
pub(crate) fn bytes(speech: &SentenceSpeech) -> Vec<u8> {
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

/// The speech of `bytes` ([`bytes`]). Other bytes are an error.
pub(crate) fn read(bytes: &[u8]) -> Result<SentenceSpeech, Diagnostic> {
    let bad = |why: &str| failure(format!("the bytes are not the speech of a sentence: {why}"));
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

/// The speech of the name `hash` in the cache `cache`, or none when it is not there.
pub(crate) fn kept_speech(cache: &str, hash: &str) -> Result<Option<SentenceSpeech>, Diagnostic> {
    kept(&Path::new(cache).join(SPEECH_FOLDER).join(hash), read)
}

/// Writes the speech `speech` of the name `hash` in the cache `cache`, and gives it as it is there: the
/// first run and the next runs have the same samples.
pub(crate) fn keep_speech(
    cache: &str,
    hash: &str,
    speech: &SentenceSpeech,
) -> Result<SentenceSpeech, Diagnostic> {
    let bytes = bytes(speech);
    write(&Path::new(cache).join(SPEECH_FOLDER).join(hash), &bytes)?;
    read(&bytes)
}

/// The content `parse` of `file`, or none when there is no such file. A file that does not parse is the
/// error `read <file> failed: …`.
fn kept<T>(
    file: &Path,
    parse: impl Fn(&[u8]) -> Result<T, Diagnostic>,
) -> Result<Option<T>, Diagnostic> {
    let Some(bytes) = crate::files::read(&file.to_string_lossy()).map_err(failure)? else {
        return Ok(None);
    };
    parse(&bytes)
        .map(Some)
        .map_err(|error| failure(format!("read {} failed: {}", file.display(), error.message)))
}

fn write(file: &Path, bytes: &[u8]) -> Result<(), Diagnostic> {
    crate::files::write_atomic(&file.to_string_lossy(), bytes).map_err(failure)
}

/// The content of the file of a predicted time.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum KeptTime {
    NoPhonemes,
    NoSpoken,
    Spoken { samples: u32, words: Vec<u32>, spoken: u32, guesses: Vec<Guess> },
}

/// A word that the G2P guesses: `unsure` is true for a word that it knows.
#[derive(Serialize, Deserialize)]
struct Guess {
    word: String,
    unsure: bool,
}

fn time_file(cache: &str, version: &str, hash: &str) -> PathBuf {
    Path::new(cache).join(TIMES_FOLDER).join(version).join(format!("{hash}.json"))
}

/// The predicted time that aula `version` has at the name `hash` in the cache `cache`, or none when it is not there.
pub(crate) fn kept_time(
    cache: &str,
    version: &str,
    hash: &str,
) -> Result<Option<SentenceTime>, Diagnostic> {
    kept(&time_file(cache, version, hash), |bytes| {
        let time = serde_json::from_slice(bytes).map_err(|error| failure(error.to_string()))?;
        Ok(match time {
            KeptTime::NoPhonemes => SentenceTime::NoSpeech(NoSpeech::NoPhonemes),
            KeptTime::NoSpoken => SentenceTime::NoSpeech(NoSpeech::NoSpoken),
            KeptTime::Spoken { samples, words, spoken, guesses } => {
                let guess = |guess: Guess| UnclearWord {
                    word: guess.word,
                    kind: if guess.unsure { UnclearKind::Unsure } else { UnclearKind::Unknown },
                    reading: None,
                };
                let guesses = guesses.into_iter().map(guess).collect();
                SentenceTime::Time(SpokenTime { samples, words, spoken, guesses })
            }
        })
    })
}

/// Writes the predicted time `time` of the name `hash` in the cache `cache`, for aula `version`.
pub(crate) fn keep_time(
    cache: &str,
    version: &str,
    hash: &str,
    time: SentenceTime,
) -> Result<(), Diagnostic> {
    let time = match time {
        SentenceTime::NoSpeech(NoSpeech::NoPhonemes) => KeptTime::NoPhonemes,
        SentenceTime::NoSpeech(NoSpeech::NoSpoken) => KeptTime::NoSpoken,
        SentenceTime::Time(SpokenTime { samples, words, spoken, guesses }) => {
            let guess = |guess: UnclearWord| Guess {
                word: guess.word,
                unsure: guess.kind == UnclearKind::Unsure,
            };
            let guesses = guesses.into_iter().map(guess).collect();
            KeptTime::Spoken { samples, words, spoken, guesses }
        }
    };
    let bytes = serde_json::to_vec(&time).map_err(|error| failure(error.to_string()))?;
    write(&time_file(cache, version, hash), &bytes)
}

/// The content of the file of a measured cue ([`MeasuredCue`]).
#[derive(Serialize, Deserialize)]
struct KeptMeasured {
    samples: u32,
    words: Vec<u32>,
    sentences: Vec<u32>,
    gap: u32,
    loudness: f64,
    speech: Vec<SpeechSentence>,
}

/// The name of a cue in the cache of the measured cues: of the names of the speech of its sentences, and of the pause.
pub(crate) fn cue_hash(
    voice: &str,
    language: NarrationLanguage,
    sentences: Vec<Sentence>,
    pause: f64,
) -> Result<String, Diagnostic> {
    let name = |Sentence { words, plain }| hash(voice, language, SpokenSentence { plain, words });
    let names = sentences.into_iter().map(name).collect::<Result<Vec<_>, _>>()?;
    Ok(format!("{:x}", Sha256::digest(format!("{} {pause}", names.join(" ")))))
}

fn measured_file(cache: &str, hash: &str) -> PathBuf {
    Path::new(cache).join(MEASURED_FOLDER).join(format!("{hash}.json"))
}

/// The measured cue of the name `hash` in the cache `cache`, or none when it is not there.
pub(crate) fn kept_measured(cache: &str, hash: &str) -> Result<Option<MeasuredCue>, Diagnostic> {
    kept(&measured_file(cache, hash), |bytes| {
        let KeptMeasured { samples, words, sentences, gap, loudness, speech } =
            serde_json::from_slice(bytes).map_err(|error| failure(error.to_string()))?;
        let sentence = |SpeechSentence { samples, sound, tokens, frames }| TimedSpeech {
            samples,
            sound,
            tokens,
            frames,
        };
        Ok(MeasuredCue {
            samples,
            sample_rate: aula_site::catalog::SAMPLE_RATE.into(),
            words,
            sentences,
            gap,
            loudness,
            speech: speech.into_iter().map(sentence).collect(),
        })
    })
}

/// Writes the measured cue of the name `hash` in the cache `cache`.
pub(crate) fn keep_measured(cache: &str, hash: &str, cue: MeasuredCue) -> Result<(), Diagnostic> {
    let MeasuredCue { samples, words, sentences, gap, loudness, speech, .. } = cue;
    let sentence = |TimedSpeech { samples, sound, tokens, frames }| SpeechSentence {
        samples,
        sound,
        tokens,
        frames,
    };
    let speech = speech.into_iter().map(sentence).collect();
    let kept = KeptMeasured { samples, words, sentences, gap, loudness, speech };
    let bytes = serde_json::to_vec(&kept).map_err(|error| failure(error.to_string()))?;
    write(&measured_file(cache, hash), &bytes)
}

impl From<Speech> for SentenceSpeech {
    fn from(Speech { samples, words }: Speech) -> Self {
        Self { samples, words: words.into_iter().map(|word| word as u32).collect() }
    }
}

impl From<SentenceSpeech> for Speech {
    fn from(SentenceSpeech { samples, words }: SentenceSpeech) -> Self {
        Self { samples, words: words.into_iter().map(i64::from).collect() }
    }
}

/// The samples of the speech `wav` of a voice service, mono, at the rate of the voices: resampled
/// by the resampler of the mix when the file has another rate.
pub(crate) fn speech_wav(wav: &[u8]) -> Result<Vec<f32>, Diagnostic> {
    let (rate, samples) = aula_media::speech_samples(wav).map_err(failure)?;
    let target = aula_site::catalog::SAMPLE_RATE;
    if rate == target {
        return Ok(samples);
    }
    let resampler = aula_stage::resample::Resampler::new(rate, target).map_err(failure)?;
    let count = resampler.length(samples.len());
    Ok(resampler.resample(&samples, 0, 0, count))
}

#[cfg(test)]
mod tests {
    use super::speech_wav;

    #[test]
    fn a_speech_at_another_rate_comes_back_at_the_rate_of_the_voices() {
        let rate = 2 * aula_site::catalog::SAMPLE_RATE;
        let samples: Vec<f32> = (0..1000).map(|i| (i as f32 / 10.0).sin() / 4.0).collect();
        assert_eq!(speech_wav(&aula_media::float_wav(&samples, rate)).unwrap().len(), 500);
        let same = aula_media::float_wav(&samples, aula_site::catalog::SAMPLE_RATE);
        assert_eq!(speech_wav(&same).unwrap(), samples);
        assert!(speech_wav(&[0; 10]).is_err());
    }
}
