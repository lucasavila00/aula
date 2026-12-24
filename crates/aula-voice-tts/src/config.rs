//! The model's settings against the engine's constants (aula issue #792).
//!
//! The engine has the settings of the aula-voice model as constants, so it stays fast and simple.
//! The release's `config.json` has the same settings in `student_config`, and the weight file keeps
//! that object in its header (`weight_file`). When the engine loads a model, it checks each setting that it
//! relies on against its constant. A model of another release with other settings would run with the
//! wrong values and give wrong sound, so a difference is an error that names the key, the value of
//! config.json and the value of the engine. Every checked key must be in config.json: a missing key
//! is an error too, because the engine does not guess a default. A key that the engine does not know
//! is an error too: a new setting of aula-voice can change the sound (as `source_fade` did,
//! aula-voice PR #139), so the engine must learn it before it loads such a model.

use aula_kernels::json::Value;
use aula_kernels::transformer::HEADS;

use crate::Error;
use crate::model::{
    F0_MAX, F0_MIN, FFT, HARMONIC_LIMIT, HOP, PITCH_REF, SAMPLE_RATE, SOURCE_FADE, UNVOICED_NOISE,
};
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
    ("source_aperiodic", Setting::Flag(true)),
    ("harmonic_limit", Setting::Number(HARMONIC_LIMIT)),
    // The soft edge of the source above the band limit, in octaves (aula-voice issue #138).
    ("source_fade", Setting::Number(SOURCE_FADE)),
    // A text encoder that the engine does not have.
    ("context", Setting::Flag(false)),
];

/// The key of the noise rule of the head ([`UNVOICED_NOISE`]), a frequency in Hz. 0 or no key is
/// a model without the rule.
const NOISE_RULE: &str = "unvoiced_noise";

/// The key of the noise rule in a breath, `true` or `false`. No key is a model without it. Only a
/// model with [`NOISE_RULE`] can have it.
const BREATH_RULE: &str = "breath_noise";

/// The noise rule of the head: the frames whose bins above a limit are the noise in time only.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoiseRule {
    None,
    /// The unvoiced frames ([`UNVOICED_NOISE`]).
    Unvoiced,
    /// The unvoiced frames, and all the bins of a breath.
    UnvoicedAndBreath,
}

/// The key of the rule of the movement of the envelope (`movement`): a size in dB. 0 or no key is a
/// model without the rule.
const MOVEMENT_RULE: &str = "envelope_movement";
const MOST_MOVEMENT: f64 = 20.0;

/// The key of the G2P whose phonemes the model reads ([`G2p`]).
const G2P: &str = "g2p";

/// The G2P whose phonemes a model reads. Each writes them with the symbols of the token table
/// ([`crate::tokens::VOCAB`]), but each language has its own symbols.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum G2p {
    /// The neural English G2P of aula-voice.
    AulaEn,
    /// The neural Portuguese G2P of aula-voice.
    AulaPt,
    /// The neural Spanish G2P of aula-voice.
    AulaEs,
}

/// The value of [`G2P`] for each neural G2P.
const G2PS: &[(&str, G2p)] =
    &[("aula-en", G2p::AulaEn), ("aula-pt", G2p::AulaPt), ("aula-es", G2p::AulaEs)];

/// What the settings of a model choose.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Chosen {
    /// The noise rule of the head ([`NOISE_RULE`] and [`BREATH_RULE`]).
    pub(crate) noise_rule: NoiseRule,
    /// The size of [`MOVEMENT_RULE`], if the model has the rule.
    pub(crate) envelope_movement: Option<f32>,
    /// The G2P whose phonemes the model reads.
    pub(crate) g2p: G2p,
}

/// The keys of `student_config` that do not change the engine's output: training settings, and settings that the weight file has in another form
/// (`voiced_vowels` is the vowel table, `n_fft` is the window of the labels, not of the head).
pub(crate) const NOT_USED: &[&str] = &[
    "aperiodic_bias",
    "dropout",
    "duration_labels",
    "energy_mean",
    // The language of the model's speech (`"pt-BR"`): metadata only.
    // The weight file is already per-language, so the language does not change the engine's output.
    "language",
    "energy_scale",
    "max_frames",
    "max_tokens",
    "n_fft",
    "n_mels",
    "speakers",
    "voiced_vowels",
];

/// Checks the model's settings (`student_config` of its config.json) against the engine's
/// constants, and its `vocab_size` and `head_blocks` against the weight file's header. Returns
/// what the settings choose.
pub(crate) fn check(settings: &Value, vocab: usize, head_blocks: usize) -> Result<Chosen, Error> {
    let Value::Object(fields) = settings else {
        return Err(Error::new("the model's config.json: student_config is not an object"));
    };
    let header = [("vocab_size", vocab), ("head_blocks", head_blocks)];
    let known = |key: &str| {
        SETTINGS.iter().any(|&(k, _)| k == key)
            || header.iter().any(|&(k, _)| k == key)
            || key == NOISE_RULE
            || key == BREATH_RULE
            || key == MOVEMENT_RULE
            || key == G2P
            || NOT_USED.contains(&key)
    };
    if let Some((key, value)) = fields.iter().find(|(key, _)| !known(key)) {
        return Err(Error::new(format!(
            "the model's config.json has {key} {value}, a setting that the engine does not know"
        )));
    }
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
    let has = |key: &str, off: Setting, on: Setting| match settings.get(key) {
        None => Ok(false),
        Some(got) if off.matches(got) => Ok(false),
        Some(got) if on.matches(got) => Ok(true),
        Some(got) => Err(Error::new(format!(
            "the model's config.json has {key} {got}; the engine has {off} or {on}"
        ))),
    };
    let unvoiced = has(NOISE_RULE, Setting::Number(0.0), Setting::Number(UNVOICED_NOISE))?;
    let breath = has(BREATH_RULE, Setting::Flag(false), Setting::Flag(true))?;
    let noise_rule = match (unvoiced, breath) {
        (false, false) => NoiseRule::None,
        (true, false) => NoiseRule::Unvoiced,
        (true, true) => NoiseRule::UnvoicedAndBreath,
        (false, true) => {
            return Err(Error::new(format!(
                "the model's config.json has {BREATH_RULE} without {NOISE_RULE}"
            )));
        }
    };
    let envelope_movement = match settings.get(MOVEMENT_RULE) {
        None => None,
        Some(got) => match got.as_f64() {
            Some(size) if (0.0..=MOST_MOVEMENT).contains(&size) => {
                (size > 0.0).then_some(size as f32)
            }
            _ => {
                return Err(Error::new(format!(
                    "the model's config.json has {MOVEMENT_RULE} {got}; the engine has 0 to {MOST_MOVEMENT}"
                )));
            }
        },
    };
    let got = settings.get(G2P);
    let g2p = G2PS.iter().find(|(name, _)| got.is_some_and(|got| Setting::Text(name).matches(got)));
    let g2p = g2p.map(|(_, g2p)| *g2p).ok_or_else(|| {
        let names: Vec<String> = G2PS.iter().map(|(name, _)| format!("{name:?}")).collect();
        let got = got.map_or_else(|| format!("no {G2P}"), |got| format!("{G2P} {got}"));
        Error::new(format!(
            "the model's config.json has {got}; the engine has {}",
            names.join(" or ")
        ))
    })?;
    Ok(Chosen { noise_rule, envelope_movement, g2p })
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_kernels::json;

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
        check(settings, 178, 8).unwrap_err().to_string()
    }

    #[test]
    fn a_model_with_the_engine_values_loads() {
        check(&json::parse(FITS.as_bytes()).unwrap(), 178, 8).unwrap();
        // The language is metadata that the engine does not use.
        check(&with("language", Some("\"pt-BR\"")), 178, 8).unwrap();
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
    fn the_noise_rule_is_off_or_at_the_frequency_of_the_engine() {
        let rule = |value| check(&with(NOISE_RULE, value), 178, 8);
        for (value, want) in [
            (None, NoiseRule::None),
            (Some("0.0"), NoiseRule::None),
            (Some("4000.0"), NoiseRule::Unvoiced),
        ] {
            assert_eq!(rule(value).unwrap().noise_rule, want, "{value:?}");
        }
        assert_eq!(
            rule(Some("5000")).unwrap_err().to_string(),
            "the model's config.json has unvoiced_noise 5000; the engine has 0 or 4000"
        );
        assert!(rule(Some("true")).is_err());
    }

    #[test]
    fn the_rule_of_a_breath_needs_the_noise_rule() {
        let rule = |noise: &str, breath: &str| {
            let Value::Object(mut fields) = with(NOISE_RULE, Some(noise)) else { panic!() };
            fields.push((BREATH_RULE.to_string(), json::parse(breath.as_bytes()).unwrap()));
            check(&Value::Object(fields), 178, 8).map(|c| c.noise_rule).map_err(|e| e.to_string())
        };
        assert_eq!(rule("4000.0", "true"), Ok(NoiseRule::UnvoicedAndBreath));
        assert_eq!(rule("4000.0", "false"), Ok(NoiseRule::Unvoiced));
        assert_eq!(
            rule("4000.0", "300.0").unwrap_err(),
            "the model's config.json has breath_noise 300; the engine has false or true"
        );
        assert_eq!(
            rule("0.0", "true").unwrap_err(),
            "the model's config.json has breath_noise without unvoiced_noise"
        );
    }

    #[test]
    fn the_rule_of_the_movement_has_a_size() {
        let rule = |value| check(&with(MOVEMENT_RULE, value), 178, 8);
        for (value, want) in [(None, None), (Some("0.0"), None), (Some("3.5"), Some(3.5))] {
            assert_eq!(rule(value).unwrap().envelope_movement, want, "{value:?}");
        }
        assert_eq!(
            rule(Some("-1")).unwrap_err().to_string(),
            "the model's config.json has envelope_movement -1; the engine has 0 to 20"
        );
        assert!(rule(Some("21")).is_err());
        assert!(rule(Some("true")).is_err());
    }

    #[test]
    fn the_model_names_the_g2p_that_it_reads() {
        let g2p = |value| check(&with(G2P, value), 178, 8);
        assert_eq!(g2p(Some("\"aula-en\"")).unwrap().g2p, G2p::AulaEn);
        assert_eq!(g2p(Some("\"aula-pt\"")).unwrap().g2p, G2p::AulaPt);
        assert_eq!(g2p(Some("\"aula-es\"")).unwrap().g2p, G2p::AulaEs);
        assert_eq!(
            g2p(None).unwrap_err().to_string(),
            "the model's config.json has no g2p; the engine has \"aula-en\" or \"aula-pt\" or \"aula-es\""
        );
        assert_eq!(
            g2p(Some("\"other\"")).unwrap_err().to_string(),
            "the model's config.json has g2p \"other\"; the engine has \"aula-en\" or \"aula-pt\" or \"aula-es\""
        );
    }

    #[test]
    fn the_keys_that_the_engine_does_not_use_may_have_any_value() {
        for key in NOT_USED {
            check(&with(key, Some("\"any\"")), 178, 8).unwrap();
            check(&with(key, None), 178, 8).unwrap();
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
            message(&with("new_setting", Some("1"))),
            "the model's config.json has new_setting 1, a setting that the engine does not know"
        );
        assert_eq!(
            message(&with("source_fade", Some("0"))),
            "the model's config.json has source_fade 0; the engine has 1"
        );
        assert_eq!(
            message(&with("head", Some("\"convnext\""))),
            "the model's config.json has head \"convnext\"; the engine has \"convnext-src\""
        );
        assert_eq!(
            message(&with("source_phase", None)),
            "the model's config.json has no source_phase; the engine has \"seeded\""
        );
        assert_eq!(
            check(&json::parse(b"[]").unwrap(), 178, 8).unwrap_err().to_string(),
            "the model's config.json: student_config is not an object"
        );
    }
}
