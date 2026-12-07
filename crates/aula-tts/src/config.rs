//! The model's settings against the engine's constants (aula issue #792).
//!
//! The engine has the settings of the aula-voice model as constants, so it stays fast and simple.
//! The release's `config.json` has the same settings in `student_config`, and the weight file keeps
//! that object in its header (avw.ts). When the engine loads a model, it checks each setting that it
//! relies on against its constant. A model of another release with other settings would run with the
//! wrong values and give wrong sound, so a difference is an error that names the key, the value of
//! config.json and the value of the engine. Every checked key must be in config.json: a missing key
//! is an error too, because the engine does not guess a default.

use crate::Error;
use crate::json::Value;
use crate::kernels::HEADS;
use crate::model::{F0_MAX, F0_MIN, FFT, HARMONIC_LIMIT, HOP, PITCH_REF, SAMPLE_RATE};
use crate::weights::{
    ACOUSTIC_LAYERS, CHANNELS, ENCODER_LAYERS, FEEDFORWARD, HEAD, HEAD_INNER, HEAD_KERNEL, KERNEL,
    PREDICTOR, PROSODY_LAYERS,
};

/// The value of a key that the engine supports.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Setting {
    Number(f64),
    Text(&'static str),
    Flag(bool),
}

impl core::fmt::Display for Setting {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Setting::Number(n) => write!(f, "{n}"),
            Setting::Text(s) => write!(f, "{s:?}"),
            Setting::Flag(b) => write!(f, "{b}"),
        }
    }
}

impl Setting {
    fn matches(self, value: &Value) -> bool {
        match self {
            Setting::Number(n) => value.as_f64() == Some(n),
            Setting::Text(s) => value.as_str() == Some(s),
            Setting::Flag(b) => value.as_bool() == Some(b),
        }
    }
}

/// The keys of config.json's `student_config` that the engine has as constants, with the engine's
/// value. `vocab_size` and `head_blocks` are not here: the engine takes them from the tensors, and
/// [`check`] checks them against the weight file's header.
pub(crate) const SETTINGS: &[(&str, Setting)] = &[
    ("sample_rate", Setting::Number(SAMPLE_RATE)),
    ("hop", Setting::Number(HOP as f64)),
    // The window of the head's STFT and inverse STFT. 0 would mean n_fft (1200).
    ("head_fft", Setting::Number(FFT as f64)),
    ("channels", Setting::Number(CHANNELS as f64)),
    ("heads", Setting::Number(HEADS as f64)),
    ("feedforward", Setting::Number(FEEDFORWARD as f64)),
    ("kernel", Setting::Number(KERNEL as f64)),
    ("encoder_layers", Setting::Number(ENCODER_LAYERS as f64)),
    ("prosody_layers", Setting::Number(PROSODY_LAYERS as f64)),
    ("acoustic_layers", Setting::Number(ACOUSTIC_LAYERS as f64)),
    ("predictor_channels", Setting::Number(PREDICTOR as f64)),
    ("head_channels", Setting::Number(HEAD as f64)),
    ("head_inner", Setting::Number(HEAD_INNER as f64)),
    ("head_kernel", Setting::Number(HEAD_KERNEL as f64)),
    ("f0_min", Setting::Number(F0_MIN as f64)),
    ("f0_max", Setting::Number(F0_MAX as f64)),
    ("pitch_reference_hz", Setting::Number(PITCH_REF as f64)),
    // The head: ConvNeXt with the STFT of a seeded harmonic source as input, and an aperiodic part.
    ("head", Setting::Text("convnext-src")),
    ("source_phase", Setting::Text("seeded")),
    ("src_features", Setting::Text("phase")),
    ("source_aperiodic", Setting::Flag(true)),
    ("harmonic_limit", Setting::Number(HARMONIC_LIMIT)),
    // The soft edge of the source above the harmonic limit (aula-voice PR #139): the engine has none.
    ("source_fade", Setting::Number(0.0)),
];

/// Checks the model's settings (`student_config` of its config.json) against the engine's
/// constants, and its `vocab_size` and `head_blocks` against the weight file's header.
pub(crate) fn check(settings: &Value, vocab: usize, head_blocks: usize) -> Result<(), Error> {
    if !matches!(settings, Value::Object(_)) {
        return Err(Error::new("the model's config.json: student_config is not an object"));
    }
    let header = [("vocab_size", vocab), ("head_blocks", head_blocks)];
    let all = SETTINGS
        .iter()
        .copied()
        .chain(header.iter().map(|&(key, n)| (key, Setting::Number(n as f64))));
    for (key, want) in all {
        let message = match settings.get(key) {
            None => format!("the model's config.json has no {key}; the engine has {want}"),
            Some(got) if !want.matches(got) => {
                format!("the model's config.json has {key} {got}; the engine has {want}")
            }
            Some(_) => continue,
        };
        return Err(Error::new(message));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    use crate::weights::STUDENT_CONFIG as FITS;

    /// FITS with `key` set to the JSON `value`, or removed if `value` is None.
    fn with(key: &str, value: Option<&str>) -> Value {
        let Value::Object(mut fields) = json::parse(FITS.as_bytes()).unwrap() else { panic!() };
        fields.retain(|(k, _)| k != key);
        if let Some(v) = value {
            fields.push((key.to_string(), json::parse(v.as_bytes()).unwrap()));
        }
        Value::Object(fields)
    }

    fn message(settings: &Value) -> String {
        check(settings, 178, 8).unwrap_err().message().to_string()
    }

    #[test]
    fn a_model_with_the_engine_values_loads() {
        check(&json::parse(FITS.as_bytes()).unwrap(), 178, 8).unwrap();
        // 600.0 and 600 are the same number.
        check(&with("head_fft", Some("600.0")), 178, 8).unwrap();
    }

    #[test]
    fn each_key_must_be_present_and_equal() {
        let keys = SETTINGS
            .iter()
            .copied()
            .chain([("vocab_size", Setting::Number(178.0)), ("head_blocks", Setting::Number(8.0))]);
        for (key, want) in keys {
            assert_eq!(
                message(&with(key, None)),
                format!("the model's config.json has no {key}; the engine has {want}"),
            );
            let other = match want {
                Setting::Number(n) => format!("{}", n + 1.0),
                Setting::Text(_) => "\"other\"".to_string(),
                Setting::Flag(b) => format!("{}", !b),
            };
            let shown = json::parse(other.as_bytes()).unwrap();
            assert_eq!(
                message(&with(key, Some(&other))),
                format!("the model's config.json has {key} {shown}; the engine has {want}"),
            );
            // A value of another type is an error too.
            let wrong_type = if matches!(want, Setting::Text(_)) { "1" } else { "\"1\"" };
            assert!(message(&with(key, Some(wrong_type))).contains(&format!("has {key} ")));
        }
    }

    #[test]
    fn the_messages_name_the_key_and_both_values() {
        assert_eq!(
            message(&with("harmonic_limit", Some("0.2083"))),
            "the model's config.json has harmonic_limit 0.2083; the engine has 0.1042"
        );
        assert_eq!(
            message(&with("head_fft", Some("0"))),
            "the model's config.json has head_fft 0; the engine has 600"
        );
        assert_eq!(
            message(&with("source_fade", Some("1"))),
            "the model's config.json has source_fade 1; the engine has 0"
        );
        assert_eq!(
            message(&with("head", Some("\"convnext\""))),
            "the model's config.json has head \"convnext\"; the engine has \"convnext-src\""
        );
        assert_eq!(
            message(&with("src_features", None)),
            "the model's config.json has no src_features; the engine has \"phase\""
        );
        assert_eq!(
            check(&json::parse(b"[]").unwrap(), 178, 8).unwrap_err().message(),
            "the model's config.json: student_config is not an object"
        );
    }
}
