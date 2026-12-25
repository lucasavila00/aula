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
//!
//! Three keys are not constants: the engine reads `g2p` ([`G2p`]), and two keys that a model can have:
//! `prosody` and `durations` ([`Predictor`]) and `eq`, the equalizer of the voice ([`crate::eq`]).

use aula_kernels::json::Value;
use aula_kernels::transformer::HEADS;

use crate::Error;
use crate::eq::{EQ, Equalizer};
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
    // The noise rule of the head, and its part for a breath.
    ("unvoiced_noise", Setting::Number(UNVOICED_NOISE)),
    ("breath_noise", Setting::Flag(true)),
    // A text encoder that the engine does not have.
    ("context", Setting::Flag(false)),
];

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

/// The keys of what gives the pitch, the voicing and the energy of a frame, and of what gives the length of a token
/// ([`Predictor`]).
const PROSODY: &str = "prosody";
const DURATIONS: &str = "durations";

/// What gives the pitch, the voicing and the energy of a frame, or the length of a token.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Predictor {
    /// The average of the ways to say a text (`prosody_head`, `duration`). A model with no key has it.
    #[default]
    Average,
    /// A network that makes one of the ways from noise ([`crate::flow`]): the value `"flow"`.
    Flow,
}

/// The predictors of a model.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Predictors {
    pub durations: Predictor,
    pub prosody: Predictor,
}

/// The predictors of a model with these settings.
pub(crate) fn predictors(settings: &Value) -> Result<Predictors, Error> {
    let predictor = |key: &str| match settings.get(key) {
        None => Ok(Predictor::Average),
        Some(got) if got.as_str() == Some("flow") => Ok(Predictor::Flow),
        Some(got) => Err(Error::new(format!(
            "the model's config.json has {key} {got}; the engine has \"flow\", or no {key}"
        ))),
    };
    Ok(Predictors { durations: predictor(DURATIONS)?, prosody: predictor(PROSODY)? })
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

/// What the engine takes from the model's settings.
#[derive(Clone, Debug)]
pub(crate) struct Settings {
    /// The G2P whose phonemes the model reads.
    pub g2p: G2p,
    pub predictors: Predictors,
    /// The equalizer of the voice: none = no filter.
    pub eq: Option<Equalizer>,
}

/// Checks the model's settings (`student_config` of its config.json) against the engine's
/// constants, and its `vocab_size` and `head_blocks` against the weight file's header. Returns
/// the settings that are not constants of the engine.
pub(crate) fn check(settings: &Value, vocab: usize, head_blocks: usize) -> Result<Settings, Error> {
    let Value::Object(fields) = settings else {
        return Err(Error::new("the model's config.json: student_config is not an object"));
    };
    let header = [("vocab_size", vocab), ("head_blocks", head_blocks)];
    let known = |key: &str| {
        SETTINGS.iter().any(|&(k, _)| k == key)
            || header.iter().any(|&(k, _)| k == key)
            || key == G2P
            || key == PROSODY
            || key == DURATIONS
            || key == EQ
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
    let eq = settings.get(EQ).filter(|eq| **eq != Value::Null);
    Ok(Settings {
        g2p,
        predictors: predictors(settings)?,
        eq: eq.map(Equalizer::read).transpose()?,
    })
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
    fn the_model_names_the_g2p_that_it_reads() {
        let g2p = |value| check(&with(G2P, value), 178, 8).map(|settings| settings.g2p);
        assert_eq!(g2p(Some("\"aula-en\"")).unwrap(), G2p::AulaEn);
        assert_eq!(g2p(Some("\"aula-pt\"")).unwrap(), G2p::AulaPt);
        assert_eq!(g2p(Some("\"aula-es\"")).unwrap(), G2p::AulaEs);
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
    fn a_model_can_have_the_networks_that_sample() {
        let got = |key, value| check(&with(key, value), 178, 8).map(|settings| settings.predictors);
        let average = Predictors::default();
        assert_eq!(got(PROSODY, None).unwrap(), average);
        let pitch = Predictors { prosody: Predictor::Flow, ..average };
        assert_eq!(got(PROSODY, Some("\"flow\"")).unwrap(), pitch);
        let lengths = Predictors { durations: Predictor::Flow, ..average };
        assert_eq!(got(DURATIONS, Some("\"flow\"")).unwrap(), lengths);
        assert_eq!(
            got(PROSODY, Some("\"other\"")).unwrap_err().to_string(),
            "the model's config.json has prosody \"other\"; the engine has \"flow\", or no prosody"
        );
    }

    #[test]
    fn a_wrong_equalizer_is_an_error_that_names_the_key() {
        let error = |eq: &str| {
            message(&with(EQ, Some(eq))).strip_prefix("the model's config.json").unwrap().to_owned()
        };
        let filter = |filter: &str| {
            error(&format!(
                r#"{{"gain": 0, "filters": [{{"type": "highshelf", "hz": 8000, "db": 1}}, {filter}]}}"#
            ))
        };
        assert_eq!(error("3"), ": eq is not an object");
        assert_eq!(error(r#"{"filters": []}"#), " has no eq.gain");
        assert_eq!(error(r#"{"gain": 0, "filters": 3}"#), " has eq.filters 3; it must be an array");
        assert_eq!(
            error(r#"{"gain": 0, "filters": [], "limit": 1}"#),
            " has eq.limit 1, a setting that the engine does not know"
        );
        assert_eq!(
            filter(r#"{"type": "notch", "hz": 300, "q": 1}"#),
            r#" has eq.filters[1].type "notch"; it must be "highpass", "lowshelf", "peaking", "highshelf" or "lowpass""#
        );
        assert_eq!(filter(r#"{"type": "peaking", "q": 1, "db": 1}"#), " has no eq.filters[1].hz");
        assert_eq!(
            filter(r#"{"type": "lowpass", "hz": 12000, "q": 0.7}"#),
            " has eq.filters[1].hz 12000; it must be a number above 0 and below 12000"
        );
        assert_eq!(
            filter(r#"{"type": "peaking", "hz": 300, "q": 0, "db": 1}"#),
            " has eq.filters[1].q 0; it must be a number above 0"
        );
        assert_eq!(
            filter(r#"{"type": "lowshelf", "hz": 300, "q": 1, "db": 1}"#),
            " has eq.filters[1].q 1, a setting that the engine does not know"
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
