//! The kept cue times (#1755): the SHA-256 of a build, the hash, the file name and JSON record of
//! a cue, and the checks of a kept file. The finished cues of the cloud voice on aula-cloud: their
//! bytes, and the samples of the speech that the speech server gives. The voice runs on a worker, so the TypeScript side keeps only
//! the `once` wrapper and the `make` of a cue; these rules live in the engine.

use std::path::{Path, PathBuf};

use aula_diagnostic as d;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::SpokenCue;
use crate::bindings::exports::aula::engine::engine::{UnclearKind, UnclearWord};
use crate::bindings::exports::aula::engine::tts::{
    CueKey, CuePhonemes, CueSpeech, KeptClock, KeptReference, KeptTiming, NoSpeech,
};

/// The error of a kept file with no stable code, as the TypeScript side's `inStep` gave it.
fn failure(message: String) -> Diagnostic {
    crate::convert::diagnostic(&d::Diagnostic::error(message))
}

/// `bytes` in lowercase hexadecimal.
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(char::from(DIGITS[usize::from(byte >> 4)]));
        out.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    out
}

/// The build key of a cue time: the SHA-256 of the core wasm bytes, then of the weight pins of
/// the catalog (`getCueBuildMemoized` of `aula-voice/program.ts`).
pub(crate) fn build(core: &[Vec<u8>]) -> String {
    let mut hash = Sha256::new();
    for bytes in core {
        hash.update(bytes);
    }
    for voice in aula_site::catalog::voices() {
        if voice.provider != aula_site::catalog::Provider::Aula {
            continue;
        }
        for file in voice.all_files() {
            hash.update(file.sha256.as_bytes());
        }
    }
    let digest = hash.finalize();
    hex(&digest)
}

/// Contract 1. Sort object properties and print the pause as JSON.stringify does.
pub(crate) fn hash(build: &str, key: &CueKey) -> String {
    let language = aula_site::catalog::NarrationLanguage::from(key.language);
    let canonical = format!(
        r#"{{"key":{{"build":{},"language":{},"plain":{},"sentencePause":{},"sentences":{},"words":{}}},"voice":{}}}"#,
        json!(build),
        json!(language.info().id),
        json!(&key.plain),
        ryu_js::Buffer::new().format(key.sentence_pause),
        json!(&key.sentences),
        json!(&key.words),
        json!(&key.voice)
    );
    hex(&Sha256::digest(canonical.as_bytes()))
}

/// The file of the cue `key` for the build `build` in the folder `cues`: its hash and `.json`.
fn cue_file(cues: &str, build: &str, key: &CueKey) -> PathBuf {
    Path::new(cues).join(format!("{}.json", hash(build, key)))
}

/// The first bytes of a finished cue.
const FINISHED: &[u8; 8] = b"aulacue1";

/// The bytes of a finished cue of the cloud voice: `aulacue1`, the length of the JSON of its clock
/// (4 bytes, little-endian), that JSON, and its samples as 16-bit PCM, little-endian.
pub(crate) fn finished(speech: &CueSpeech) -> Vec<u8> {
    let clock = &speech.clock;
    let value = json!({
        "samples": clock.samples,
        "words": &clock.words,
        "sentences": &clock.sentences,
        "sounds": &clock.sounds,
        "spoken": clock.spoken,
    });
    let head = serde_json::to_vec(&value).unwrap_or_default();
    let mut out = Vec::with_capacity(12 + head.len() + 2 * speech.samples.len());
    out.extend_from_slice(FINISHED);
    out.extend_from_slice(&(head.len() as u32).to_le_bytes());
    out.extend_from_slice(&head);
    for &sample in &speech.samples {
        let pcm = (sample.clamp(-1.0, 1.0) * 32_767.0).round() as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

/// The finished cue of `bytes` (`finished`). Other bytes are an error.
pub(crate) fn read_finished(bytes: &[u8]) -> Result<CueSpeech, Diagnostic> {
    let bad = |why: &str| failure(format!("the bytes are not a finished cue: {why}"));
    if bytes.len() < 12 || &bytes[..8] != FINISHED {
        return Err(bad("no header"));
    }
    let length = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
    let Some(head) = bytes.get(12..12 + length) else {
        return Err(bad("the clock is cut"));
    };
    let value: Value = serde_json::from_slice(head).map_err(|error| bad(&error.to_string()))?;
    let map = object(&value, "clock").map_err(|why| bad(&why))?;
    let data = &bytes[12 + length..];
    let samples: Vec<f32> = data
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pcm| f32::from(i16::from_le_bytes(*pcm)) / 32_767.0)
        .collect();
    let clock = SpokenCue {
        samples: required_u32(map, "samples").map_err(|why| bad(&why))?,
        words: optional_u32_list(map, "words").map_err(|why| bad(&why))?,
        sentences: optional_u32_list(map, "sentences").map_err(|why| bad(&why))?,
        sounds: optional_u32_list(map, "sounds").map_err(|why| bad(&why))?,
        spoken: optional_u32(map, "spoken").map_err(|why| bad(&why))?,
    };
    if clock.samples as usize != samples.len() {
        return Err(bad("the clock and the samples differ"));
    }
    Ok(CueSpeech { samples, clock })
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

/// The JSON name of a no-speech error.
fn no_speech_name(no: &NoSpeech) -> &'static str {
    match no {
        NoSpeech::NoPhonemes => "no-phonemes",
        NoSpeech::NoSpoken => "no-spoken",
    }
}

/// A list of samples as JSON, or null when absent.
fn list_json(list: &Option<Vec<u32>>) -> Value {
    match list {
        Some(values) => json!(values),
        None => Value::Null,
    }
}

/// A kept clock as JSON (`Timing` of `aula-voice`).
fn clock_json(clock: &KeptClock) -> Value {
    let mut map = Map::new();
    map.insert("samples".into(), json!(clock.samples));
    map.insert("sampleRate".into(), json!(clock.sample_rate));
    map.insert("words".into(), list_json(&clock.words));
    map.insert("sentences".into(), list_json(&clock.sentences));
    if let Some(sounds) = &clock.sounds {
        map.insert("sounds".into(), json!(sounds));
    }
    if let Some(spoken) = clock.spoken {
        map.insert("spoken".into(), json!(spoken));
    }
    if let Some(cue) = &clock.cue {
        map.insert(
            "cue".into(),
            json!({
                "phonemes": &cue.phonemes,
                "alone": &cue.alone,
                "guesses": cue.guesses.iter().map(guess_json).collect::<Vec<_>>(),
            }),
        );
    }
    if let Some(reference) = &clock.reference {
        map.insert("reference".into(), reference_json(reference));
    }
    Value::Object(map)
}

/// The aula-voice reference clock as JSON.
fn reference_json(reference: &KeptReference) -> Value {
    let mut map = Map::new();
    map.insert("samples".into(), json!(reference.samples));
    map.insert("sampleRate".into(), json!(reference.sample_rate));
    map.insert("words".into(), list_json(&reference.words));
    map.insert("sentences".into(), list_json(&reference.sentences));
    if let Some(sounds) = &reference.sounds {
        map.insert("sounds".into(), json!(sounds));
    }
    if let Some(spoken) = reference.spoken {
        map.insert("spoken".into(), json!(spoken));
    }
    Value::Object(map)
}

/// A kept cue time as the `Either` JSON of `aula-voice/program.ts`.
fn timing_json(timing: &KeptTiming) -> Value {
    match timing {
        KeptTiming::Timing(clock) => json!({"_tag": "Right", "right": clock_json(clock)}),
        KeptTiming::NoSpeech(no) => json!({"_tag": "Left", "left": no_speech_name(no)}),
    }
}

fn object<'a>(value: &'a Value, what: &str) -> Result<&'a Map<String, Value>, String> {
    value.as_object().ok_or_else(|| format!("{what}: expected an object"))
}

fn required_string<'a>(map: &'a Map<String, Value>, field: &str) -> Result<&'a str, String> {
    let value = map.get(field).ok_or_else(|| format!("missing field `{field}`"))?;
    value.as_str().ok_or_else(|| format!("{field}: expected a string"))
}

fn required_u32(map: &Map<String, Value>, field: &str) -> Result<u32, String> {
    let value = map.get(field).ok_or_else(|| format!("missing field `{field}`"))?;
    value
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .ok_or_else(|| format!("{field}: expected a number"))
}

fn required_number(map: &Map<String, Value>, field: &str) -> Result<f64, String> {
    let value = map.get(field).ok_or_else(|| format!("missing field `{field}`"))?;
    value.as_f64().ok_or_else(|| format!("{field}: expected a number"))
}

fn optional_u32(map: &Map<String, Value>, field: &str) -> Result<Option<u32>, String> {
    match map.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .map(Some)
            .ok_or_else(|| format!("{field}: expected a number")),
    }
}

fn u32_list(value: &Value, field: &str) -> Result<Vec<u32>, String> {
    let items = value.as_array().ok_or_else(|| format!("{field}: expected an array"))?;
    items
        .iter()
        .enumerate()
        .map(|(index, item)| {
            item.as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .ok_or_else(|| format!("{field}[{index}]: expected a number"))
        })
        .collect()
}

fn optional_u32_list(map: &Map<String, Value>, field: &str) -> Result<Option<Vec<u32>>, String> {
    match map.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => u32_list(value, field).map(Some),
    }
}

fn list<'a>(map: &'a Map<String, Value>, field: &str) -> Result<&'a Vec<Value>, String> {
    let value = map.get(field).ok_or_else(|| format!("missing field `{field}`"))?;
    value.as_array().ok_or_else(|| format!("{field}: expected an array"))
}

fn string_list(map: &Map<String, Value>, field: &str) -> Result<Vec<String>, String> {
    list(map, field)?
        .iter()
        .enumerate()
        .map(|(index, item)| {
            item.as_str()
                .map(str::to_string)
                .ok_or_else(|| format!("{field}[{index}]: expected a string"))
        })
        .collect()
}

/// A word that the G2P guesses, as JSON: `unsure` is true for a word that it knows.
fn guess_json(guess: &UnclearWord) -> Value {
    json!({
        "word": &guess.word,
        "unsure": guess.kind == UnclearKind::Unsure,
        "reading": &guess.reading,
    })
}

fn parse_guess(value: &Value) -> Result<UnclearWord, String> {
    let map = object(value, "guess")?;
    let unsure = map.get("unsure").and_then(Value::as_bool);
    let unsure = unsure.ok_or_else(|| "unsure: expected true or false".to_string())?;
    Ok(UnclearWord {
        word: required_string(map, "word")?.to_string(),
        kind: if unsure { UnclearKind::Unsure } else { UnclearKind::Unknown },
        reading: required_string(map, "reading")?.to_string(),
    })
}

fn parse_cue(value: &Value) -> Result<CuePhonemes, String> {
    let map = object(value, "cue")?;
    Ok(CuePhonemes {
        phonemes: required_string(map, "phonemes")?.to_string(),
        alone: string_list(map, "alone")?,
        guesses: list(map, "guesses")?.iter().map(parse_guess).collect::<Result<_, _>>()?,
    })
}

fn parse_reference(value: &Value) -> Result<KeptReference, String> {
    let map = object(value, "reference")?;
    Ok(KeptReference {
        samples: required_u32(map, "samples")?,
        sample_rate: required_number(map, "sampleRate")?,
        words: optional_u32_list(map, "words")?,
        sentences: optional_u32_list(map, "sentences")?,
        sounds: optional_u32_list(map, "sounds")?,
        spoken: optional_u32(map, "spoken")?,
    })
}

fn parse_clock(value: &Value) -> Result<KeptClock, String> {
    let map = object(value, "right")?;
    let cue = match map.get("cue") {
        None | Some(Value::Null) => None,
        Some(value) => Some(parse_cue(value)?),
    };
    let reference = match map.get("reference") {
        None | Some(Value::Null) => None,
        Some(value) => Some(parse_reference(value)?),
    };
    Ok(KeptClock {
        samples: required_u32(map, "samples")?,
        sample_rate: required_number(map, "sampleRate")?,
        words: optional_u32_list(map, "words")?,
        sentences: optional_u32_list(map, "sentences")?,
        sounds: optional_u32_list(map, "sounds")?,
        spoken: optional_u32(map, "spoken")?,
        cue,
        reference,
    })
}

fn parse_timing(value: &Value) -> Result<KeptTiming, String> {
    let map = object(value, "kept timing")?;
    match required_string(map, "_tag")? {
        "Left" => {
            let left = required_string(map, "left")?;
            let no = match left {
                "no-phonemes" => NoSpeech::NoPhonemes,
                "no-spoken" => NoSpeech::NoSpoken,
                other => return Err(format!("left: unknown value {other:?}")),
            };
            Ok(KeptTiming::NoSpeech(no))
        }
        "Right" => {
            let right = map.get("right").ok_or_else(|| "missing field `right`".to_string())?;
            parse_clock(right).map(KeptTiming::Timing)
        }
        other => Err(format!("_tag: unknown value {other:?}")),
    }
}

/// The kept cue time of `key` for `build` in `cues`, or none when its file is not there. A file
/// that does not parse is the error `read <file> failed: …`.
pub(crate) fn kept(
    cues: &str,
    build: &str,
    key: &CueKey,
) -> Result<Option<KeptTiming>, Diagnostic> {
    let file = cue_file(cues, build, key);
    let shown = file.display().to_string();
    let path = file.to_string_lossy().into_owned();
    let Some(bytes) = crate::files::read(&path).map_err(failure)? else {
        return Ok(None);
    };
    let value: Value = serde_json::from_slice(&bytes)
        .map_err(|error| failure(format!("read {shown} failed: {error}")))?;
    parse_timing(&value).map(Some).map_err(|error| failure(format!("read {shown} failed: {error}")))
}

/// Writes the kept cue time of `key` for `build` in `cues`, atomically.
pub(crate) fn keep(
    cues: &str,
    build: &str,
    key: &CueKey,
    timing: &KeptTiming,
) -> Result<(), Diagnostic> {
    let file = cue_file(cues, build, key);
    let bytes =
        serde_json::to_vec(&timing_json(timing)).map_err(|error| failure(error.to_string()))?;
    let path = file.to_string_lossy().into_owned();
    crate::files::write_atomic(&path, &bytes).map_err(failure)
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
