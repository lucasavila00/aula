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
//! Some keys are not constants: the engine reads `g2p` ([`G2p`]) and `sample_rate` ([`SampleRate`]), which also gives the value of
//! `hop`, `head_fft` and `harmonic_limit`, and those that a model can have: `eq`, the equalizer of
//! the voice ([`crate::eq`]), and the parts of [`Parts`].

use aula_kernels::transformer::HEADS;
use serde_json::Value;

use crate::EngineError;
use crate::eq::{EQ, Equalizer};
use crate::meaning::STATES;
use crate::model::{F0_MAX, F0_MIN, PITCH_REF, SOURCE_FADE, UNVOICED_NOISE};
use crate::rate::{SAMPLE_RATE, SampleRate};
use crate::weights::{
    ACOUSTIC_LAYERS, CHANNELS, ENCODER_LAYERS, FEEDFORWARD, HEAD, HEAD_INNER, HEAD_KERNEL, KERNEL,
    LEVEL_IN, PROSODY_LAYERS,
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
    ("channels", Setting::Number(CHANNELS as f64)),
    ("heads", Setting::Number(HEADS as f64)),
    ("feedforward", Setting::Number(FEEDFORWARD as f64)),
    ("kernel", Setting::Number(KERNEL as f64)),
    ("encoder_layers", Setting::Number(ENCODER_LAYERS as f64)),
    ("prosody_layers", Setting::Number(PROSODY_LAYERS as f64)),
    ("acoustic_layers", Setting::Number(ACOUSTIC_LAYERS as f64)),
    ("head_channels", Setting::Number(HEAD as f64)),
    ("head_inner", Setting::Number(HEAD_INNER as f64)),
    ("head_kernel", Setting::Number(HEAD_KERNEL as f64)),
    ("f0_min", Setting::Number(F0_MIN as f64)),
    ("f0_max", Setting::Number(F0_MAX as f64)),
    ("pitch_reference_hz", Setting::Number(PITCH_REF as f64)),
    // The networks that sample the lengths of the tokens, and the pitch, the voicing and the energy of the frames
    // ([`crate::flow`]).
    ("durations", Setting::Text("flow")),
    ("prosody", Setting::Text("flow")),
    // The head: ConvNeXt with the STFT of a seeded harmonic source as input, and an aperiodic part.
    ("head", Setting::Text("convnext-src")),
    ("source_phase", Setting::Text("seeded")),
    ("source_aperiodic", Setting::Flag(true)),
    // The soft edge of the source above the band limit, in octaves (aula-voice issue #138).
    ("source_fade", Setting::Number(SOURCE_FADE)),
    // The noise rule of the head, and its part for a breath.
    ("unvoiced_noise", Setting::Number(UNVOICED_NOISE)),
    ("breath_noise", Setting::Flag(true)),
    // A text encoder that the engine does not have.
    ("context", Setting::Flag(false)),
];

/// The keys whose value the sample rate gives.
fn of_rate(rate: SampleRate) -> [(&'static str, Setting); 3] {
    [
        ("hop", Setting::Number(rate.hop() as f64)),
        // The window of the head's STFT and inverse STFT. 0 would mean n_fft.
        ("head_fft", Setting::Number(rate.fft() as f64)),
        ("harmonic_limit", Setting::Number(rate.harmonic_limit())),
    ]
}

/// The key of the G2P whose phonemes the model reads ([`G2p`]).
const G2P: &str = "g2p";

/// The keys of [`Parts`].
const HIGH_LEVELS: &str = "high_levels";
const POPS: &str = "pops";
const READING_ENCODER: &str = "reading_encoder";
const TEXT_STATES: &str = "text_states";

/// The parts that a model can have. A model with no such key does not have the part.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Parts {
    /// The levels of the highs that it samples in each voiced frame, and makes its sound from (`high_levels`): their number,
    /// or 0. The settings only say that a model has them, and the shape of [`LEVEL_IN`] is their number.
    pub high_levels: usize,
    /// The highs of its voiced frames have a sharp pulse in each period (`pops`).
    pub pops: bool,
    /// The networks of the lengths and of the pitch have a text part of their own (`reading_encoder`).
    pub reading: bool,
    /// That text part also gets what a language model knows of each word ([`crate::meaning`], `text_states`).
    pub meaning: bool,
}

impl Parts {
    /// Those of the settings of a model whose file has a tensor for `levels` levels of the highs, or 0.
    pub fn of(settings: &Value, levels: usize) -> Result<Parts, EngineError> {
        let flag = |key: &str| match settings.get(key) {
            None | Some(Value::Null) => Ok(false),
            Some(Value::Bool(flag)) => Ok(*flag),
            Some(other) => Err(EngineError::new(format!(
                "the model's config.json has {key} {other}; it must be true or false"
            ))),
        };
        let states = settings.get(TEXT_STATES).filter(|states| **states != Value::Null);
        if let Some(other) = states.filter(|states| states.as_u64() != Some(STATES as u64)) {
            return Err(EngineError::new(format!(
                "the model's config.json has {TEXT_STATES} {other}; the engine has {STATES}"
            )));
        }
        let high_levels = if flag(HIGH_LEVELS)? { levels } else { 0 };
        if flag(HIGH_LEVELS)? && levels == 0 {
            return Err(EngineError::new(format!(
                "the model's config.json has {HIGH_LEVELS}, and the model has no tensor \"{LEVEL_IN}\""
            )));
        }
        let parts = Parts {
            high_levels,
            pops: flag(POPS)?,
            reading: flag(READING_ENCODER)?,
            meaning: states.is_some(),
        };
        if parts.meaning && !parts.reading {
            return Err(EngineError::new(format!(
                "the model's config.json has {TEXT_STATES} and no {READING_ENCODER}; the engine needs both"
            )));
        }
        Ok(parts)
    }
}

/// The G2P whose phonemes a model reads. Each writes them with the symbols of the token table
/// (`src/tokens.rs`), but each language has its own symbols.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum G2p {
    /// The neural English G2P of aula-voice.
    AulaEn,
    /// The neural Portuguese G2P of aula-voice.
    AulaPt,
    /// The neural Spanish G2P of aula-voice.
    AulaEs,
}

/// Each neural G2P.
const G2PS: [G2p; 3] = [G2p::AulaEn, G2p::AulaPt, G2p::AulaEs];

impl G2p {
    /// Its name: the value of `g2p` in the settings of a model.
    pub fn name(self) -> &'static str {
        match self {
            G2p::AulaEn => "aula-en",
            G2p::AulaPt => "aula-pt",
            G2p::AulaEs => "aula-es",
        }
    }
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
    // The channels of the duration predictor that a new voice has in its first training.
    "predictor_channels",
    "speakers",
    "voiced_vowels",
];

/// What the engine takes from the model's settings.
#[derive(Clone, Debug)]
pub(crate) struct Settings {
    /// Its sample rate.
    pub rate: SampleRate,
    /// The G2P whose phonemes the model reads.
    pub g2p: G2p,
    /// The equalizer of the voice: none = no filter.
    pub eq: Option<Equalizer>,
    /// Its parts.
    pub parts: Parts,
}

/// Checks the model's settings (`student_config` of its config.json) against the engine's
/// constants, and its `vocab_size` and `head_blocks` against the weight file's header. `levels` is that of [`Parts::of`]. Returns
/// the settings that are not constants of the engine.
pub(crate) fn check(
    settings: &Value,
    vocab: usize,
    head_blocks: usize,
    levels: usize,
) -> Result<Settings, EngineError> {
    let Value::Object(fields) = settings else {
        return Err(EngineError::new("the model's config.json: student_config is not an object"));
    };
    let header = [("vocab_size", vocab), ("head_blocks", head_blocks)];
    let rate = SampleRate::of(settings)?;
    let of_rate = of_rate(rate);
    let known = |key: &str| {
        SETTINGS.iter().chain(&of_rate).any(|&(k, _)| k == key)
            || key == SAMPLE_RATE
            || header.iter().any(|&(k, _)| k == key)
            || key == G2P
            || key == EQ
            || [HIGH_LEVELS, POPS, READING_ENCODER, TEXT_STATES].contains(&key)
            || NOT_USED.contains(&key)
    };
    if let Some((key, value)) = fields.iter().find(|&(key, _)| !known(key)) {
        return Err(EngineError::new(format!(
            "the model's config.json has {key} {value}, a setting that the engine does not know"
        )));
    }
    let all = SETTINGS
        .iter()
        .chain(&of_rate)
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
        return Err(EngineError::new(message));
    }
    let got = settings.get(G2P);
    let g2p =
        G2PS.into_iter().find(|g2p| got.is_some_and(|got| Setting::Text(g2p.name()).matches(got)));
    let g2p = g2p.ok_or_else(|| {
        let names: Vec<String> = G2PS.iter().map(|g2p| format!("{:?}", g2p.name())).collect();
        let got = got.map_or_else(|| format!("no {G2P}"), |got| format!("{G2P} {got}"));
        EngineError::new(format!(
            "the model's config.json has {got}; the engine has {}",
            names.join(" or ")
        ))
    })?;
    let eq = settings.get(EQ).filter(|eq| **eq != Value::Null);
    let eq = eq.map(|eq| Equalizer::read(eq, rate)).transpose()?;
    Ok(Settings { rate, g2p, eq, parts: Parts::of(settings, levels)? })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::weights::STUDENT_CONFIG as FITS;

    /// FITS with `key` set to the JSON `value`, or removed if `value` is None.
    fn with(key: &str, value: Option<&str>) -> Value {
        let mut settings: Value = serde_json::from_str(FITS).unwrap();
        let fields = settings.as_object_mut().unwrap();
        fields.remove(key);
        if let Some(v) = value {
            fields.insert(key.to_string(), serde_json::from_str(v).unwrap());
        }
        settings
    }

    fn message(settings: &Value) -> String {
        check(settings, 178, 8, 35).unwrap_err().to_string()
    }

    #[test]
    fn a_model_with_the_engine_values_loads() {
        check(&serde_json::from_str(FITS).unwrap(), 178, 8, 35).unwrap();
        // The language is metadata that the engine does not use.
        check(&with("language", Some("\"pt-BR\"")), 178, 8, 35).unwrap();
        // 600.0 and 600 are the same number.
        check(&with("head_fft", Some("600.0")), 178, 8, 35).unwrap();
    }

    #[test]
    fn each_key_must_be_present_and_equal() {
        let keys = SETTINGS
            .iter()
            .copied()
            .chain(of_rate(SampleRate::Khz24))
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
            let shown: Value = serde_json::from_str(&other).unwrap();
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
    fn the_sample_rate_gives_the_samples_of_a_frame() {
        let fits = |rate: &str, hop: &str, fft: &str, limit: &str| {
            let mut settings: Value = serde_json::from_str(FITS).unwrap();
            for (key, value) in
                [("sample_rate", rate), ("hop", hop), ("head_fft", fft), ("harmonic_limit", limit)]
            {
                settings[key] = serde_json::from_str(value).unwrap();
            }
            check(&settings, 178, 8, 35).map(|settings| settings.rate).map_err(|e| e.to_string())
        };
        assert_eq!(fits("24000", "300", "600", "0.1042"), Ok(SampleRate::Khz24));
        assert_eq!(fits("48000", "600", "1200", "0.0521"), Ok(SampleRate::Khz48));
        let error = |message: &str| Err(format!("the model's config.json has {message}"));
        assert_eq!(fits("48000", "300", "1200", "0.0521"), error("hop 300; the engine has 600"));
        assert_eq!(
            fits("44100", "300", "600", "0.1042"),
            error("sample_rate 44100; the engine has 24000 or 48000")
        );
        assert_eq!(
            message(&with("sample_rate", None)),
            "the model's config.json has no sample_rate; the engine has 24000 or 48000"
        );
    }

    #[test]
    fn the_model_names_the_g2p_that_it_reads() {
        let g2p = |value| check(&with(G2P, value), 178, 8, 35).map(|settings| settings.g2p);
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
    fn a_model_can_have_more_parts() {
        let levels =
            |value| check(&with(HIGH_LEVELS, value), 178, 8, 35).map(|s| s.parts.high_levels);
        assert_eq!(levels(None), Ok(0));
        assert_eq!(levels(Some("false")), Ok(0));
        assert_eq!(levels(Some("true")), Ok(35));
        assert_eq!(
            check(&with(HIGH_LEVELS, Some("true")), 178, 8, 0).unwrap_err().to_string(),
            "the model's config.json has high_levels, and the model has no tensor \"model.head.level_in.weight\""
        );
        assert_eq!(
            message(&with(HIGH_LEVELS, Some("1"))),
            "the model's config.json has high_levels 1; it must be true or false"
        );
        assert_eq!(
            message(&with(TEXT_STATES, Some("768"))),
            "the model's config.json has text_states 768; the engine has 512"
        );
        assert_eq!(
            message(&with(TEXT_STATES, Some("512"))),
            "the model's config.json has text_states and no reading_encoder; the engine needs both"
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
            error(r#"{"gain": 0, "filters": [], "voiced_filters": [{"type": "peaking"}]}"#),
            " has no eq.voiced_filters[0].q"
        );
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
            check(&with(key, Some("\"any\"")), 178, 8, 35).unwrap();
            check(&with(key, None), 178, 8, 35).unwrap();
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
            check(&serde_json::json!([]), 178, 8, 35).unwrap_err().to_string(),
            "the model's config.json: student_config is not an object"
        );
    }
}
