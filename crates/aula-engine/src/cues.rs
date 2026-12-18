//! The kept cue times (#1755): the SHA-256 of a build, the file name and JSON record of a cue,
//! and the checks of a kept file. The voice runs on a worker, so the TypeScript side keeps only
//! the `once` wrapper and the `make` of a cue; these rules live in the engine.

use std::path::{Path, PathBuf};

use aula_diagnostic as d;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::tts::{
    CueKey, CuePhonemes, KeptClock, KeptReference, KeptTiming, NoSpeech,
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
/// the catalog (`getCueBuildMemoized` of `aula-voice/node.ts`).
pub(crate) fn build(core: &[Vec<u8>]) -> String {
    let mut hash = Sha256::new();
    for bytes in core {
        hash.update(bytes);
    }
    for language in aula_site::catalog::languages() {
        hash.update(language.aula_voice.sha256.as_bytes());
    }
    let digest = hash.finalize();
    hex(&digest)
}

/// The JSON form of the key of a cue: Rust makes the key from its fields.
fn key_json(key: &CueKey) -> String {
    let language = aula_site::catalog::NarrationLanguage::from(key.language);
    let value = json!({
        "voice": &key.voice,
        "language": language.info().id,
        "words": &key.words,
        "plain": &key.plain,
        "sentences": &key.sentences,
        "sentencePause": key.sentence_pause,
    });
    serde_json::to_string(&value).unwrap_or_default()
}

/// The file of the cue `key` for the build `build` in the folder `cues`: the SHA-256 of
/// `<build>\n<key>` and `.json`.
fn cue_file(cues: &str, build: &str, key: &CueKey) -> PathBuf {
    let key = key_json(key);
    let mut hash = Sha256::new();
    hash.update(build.as_bytes());
    hash.update(b"\n");
    hash.update(key.as_bytes());
    let digest = hash.finalize();
    Path::new(cues).join(format!("{}.json", hex(&digest)))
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
                "unknowns": &cue.unknowns,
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

/// A kept cue time as the `Either` JSON of `aula-voice/node.ts`.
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

fn string_list(map: &Map<String, Value>, field: &str) -> Result<Vec<String>, String> {
    let value = map.get(field).ok_or_else(|| format!("missing field `{field}`"))?;
    let items = value.as_array().ok_or_else(|| format!("{field}: expected an array"))?;
    items
        .iter()
        .enumerate()
        .map(|(index, item)| {
            item.as_str()
                .map(str::to_string)
                .ok_or_else(|| format!("{field}[{index}]: expected a string"))
        })
        .collect()
}

fn parse_cue(value: &Value) -> Result<CuePhonemes, String> {
    let map = object(value, "cue")?;
    Ok(CuePhonemes {
        phonemes: required_string(map, "phonemes")?.to_string(),
        alone: string_list(map, "alone")?,
        unknowns: string_list(map, "unknowns")?,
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
    parse_timing(&value)
        .map(Some)
        .map_err(|error| failure(format!("read {shown} failed: {error}")))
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
