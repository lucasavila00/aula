//! The equalizer of a voice: `eq` of `student_config`. It changes the tone of the voice with no training.
//!
//! ```json
//! "eq": {
//!   "gain": 1.4,
//!   "filters": [
//!     { "type": "highpass", "hz": 80, "q": 0.7 },
//!     { "type": "peaking", "hz": 1367, "q": 1, "db": -10 },
//!     { "type": "highshelf", "hz": 8000, "db": 1 }
//!   ],
//!   "voiced_filters": [{ "type": "peaking", "hz": 5830, "q": 14.5, "db": -12 }]
//! }
//! ```
//!
//! | Key | What it is |
//! | --- | --- |
//! | `gain` | The gain of the full sound, in decibels. |
//! | `filters` | The filters of the full sound, in their order. |
//! | `voiced_filters` | The filters of the voiced frames, in their order. A model with no such key has none. |
//! | `type` | `highpass`, `lowshelf`, `peaking`, `highshelf` or `lowpass`. |
//! | `hz` | The frequency of the filter: above 0 and below half the sample rate. |
//! | `q` | The width of `peaking`, and the resonance of `highpass` and `lowpass`. It is linear, not in decibels: 0.7 is a Butterworth filter. A shelf has none. |
//! | `db` | The gain of `peaking`, `lowshelf` and `highshelf`, in decibels. |
//!
//! A model with no `eq` has no filter. Each other key is necessary, and an unknown key is an error.
//!
//! The engine knows the voiced frames only while it speaks. So `voiced_filters` are a part of
//! [`speak`](crate::Engine::speak), before the cut of a sentence, and `gain` and `filters` are a part of
//! [`equalize`](crate::Engine::equalize), after it.
//!
//! The filters are those of the `BiquadFilterNode` of Web Audio ([`aula_kernels::Biquad::new`]), so a person can choose
//! the values by ear on a page.

use aula_kernels::{Biquad, Filter, Shape, decibels};
use serde_json::{Map, Value};

use crate::EngineError;
use crate::rate::SampleRate;

/// The key of the equalizer in `student_config`.
pub(crate) const EQ: &str = "eq";
/// The seconds of the ramp between an unvoiced and a voiced frame.
const RAMP: f64 = 0.03;

/// The equalizer of a model.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Equalizer {
    rate: SampleRate,
    /// The factor of each sample.
    gain: f64,
    filters: Vec<Biquad>,
    voiced_filters: Vec<Biquad>,
}

impl Equalizer {
    /// The equalizer of the JSON `eq`, for a voice at `rate`.
    pub(crate) fn read(eq: &Value, rate: SampleRate) -> Result<Equalizer, EngineError> {
        let eq = Fields::of(EQ.into(), eq)?;
        eq.only(&["gain", "filters", "voiced_filters"])?;
        let gain = decibels(eq.number("gain", "a number", |_| true)?);
        let filters = biquads(&eq, "filters", eq.get("filters")?, rate)?;
        let voiced_filters = match eq.find("voiced_filters") {
            Some(list) => biquads(&eq, "voiced_filters", list, rate)?,
            None => Vec::new(),
        };
        Ok(Equalizer { rate, gain, filters, voiced_filters })
    }

    /// Filters `audio`, the whole speech of a sentence. The filters start at rest, so a sentence does not depend on
    /// the one before it. The sums are in f64, and each sample is rounded to f32 one time.
    pub(crate) fn apply(&self, audio: &mut [f32]) {
        let mut filters: Vec<Filter> = self.filters.iter().copied().map(Filter::new).collect();
        for sample in audio {
            let filtered = filters.iter_mut().fold(f64::from(*sample), |x, f| f.next(x));
            *sample = (filtered * self.gain) as f32;
        }
    }

    /// Applies `voiced_filters` to the voiced frames of `audio`: `voiced` says it for each frame. The filters run over
    /// all of `audio`, and [`RAMP`] mixes their sound with `audio` at the edges of the voiced frames.
    pub(crate) fn apply_voiced(&self, audio: &mut [f32], voiced: &[bool]) {
        if self.voiced_filters.is_empty() {
            return;
        }
        let mut filters: Vec<Filter> =
            self.voiced_filters.iter().copied().map(Filter::new).collect();
        let hop = self.rate.hop();
        let is_voiced = |sample: usize| voiced.get(sample / hop) == Some(&true);
        // The voiced samples of the `ramp` samples around each sample. The middle of the ramp is at the edge of the frame.
        let half = (RAMP / 2.0 * f64::from(self.rate.hertz())) as usize;
        let ramp = (2 * half + 1) as f64;
        let mut count = (0..half).filter(|&sample| is_voiced(sample)).count();
        for (i, sample) in audio.iter_mut().enumerate() {
            count += usize::from(is_voiced(i + half));
            let dry = f64::from(*sample);
            let filtered = filters.iter_mut().fold(dry, |x, f| f.next(x));
            *sample = (dry + count as f64 / ramp * (filtered - dry)) as f32;
            count -= usize::from(i >= half && is_voiced(i - half));
        }
    }
}

/// The filters of `list`, the JSON of the key `key` of `eq`.
fn biquads(
    eq: &Fields,
    key: &str,
    list: &Value,
    rate: SampleRate,
) -> Result<Vec<Biquad>, EngineError> {
    let filters = list.as_array().ok_or_else(|| eq.wrong(key, list, "an array"))?;
    let filters = filters.iter().enumerate();
    filters.map(|(i, filter)| biquad(format!("{EQ}.{key}[{i}]"), filter, rate)).collect()
}

/// The filter of the JSON `filter`, which is at `path`.
fn biquad(path: String, filter: &Value, rate: SampleRate) -> Result<Biquad, EngineError> {
    let filter = Fields::of(path, filter)?;
    let kind = filter.get("type")?;
    let q = || filter.number("q", "a number above 0", |q| q > 0.0);
    let db = || filter.number("db", "a number", |_| true);
    let (keys, shape): (&[&str], Shape) = match kind.as_str() {
        Some("highpass") => (&["type", "hz", "q"], Shape::HighPass { q: q()? }),
        Some("lowshelf") => (&["type", "hz", "db"], Shape::LowShelf { db: db()? }),
        Some("peaking") => (&["type", "hz", "q", "db"], Shape::Peaking { q: q()?, db: db()? }),
        Some("highshelf") => (&["type", "hz", "db"], Shape::HighShelf { db: db()? }),
        Some("lowpass") => (&["type", "hz", "q"], Shape::LowPass { q: q()? }),
        _ => {
            let types = r#""highpass", "lowshelf", "peaking", "highshelf" or "lowpass""#;
            return Err(filter.wrong("type", kind, types));
        }
    };
    filter.only(keys)?;
    let rate = f64::from(rate.hertz());
    let half = rate / 2.0;
    let want = format!("a number above 0 and below {half}");
    let hz = filter.number("hz", &want, |hz| hz > 0.0 && hz < half)?;
    Ok(Biquad::new(shape, hz, rate))
}

/// The keys of the JSON object at `path` of `student_config`. Each error names the key and its value.
struct Fields<'a> {
    path: String,
    fields: &'a Map<String, Value>,
}

impl<'a> Fields<'a> {
    fn of(path: String, value: &'a Value) -> Result<Fields<'a>, EngineError> {
        match value {
            Value::Object(fields) => Ok(Fields { path, fields }),
            _ => Err(EngineError::new(format!("the model's config.json: {path} is not an object"))),
        }
    }

    /// An error when there is a key that is not in `keys`.
    fn only(&self, keys: &[&str]) -> Result<(), EngineError> {
        match self.fields.iter().find(|(key, _)| !keys.contains(&key.as_str())) {
            Some((key, value)) => Err(EngineError::new(format!(
                "the model's config.json has {}.{key} {value}, a setting that the engine does not know",
                self.path
            ))),
            None => Ok(()),
        }
    }

    /// The value of `key`: none when it is absent or `null`.
    fn find(&self, key: &str) -> Option<&'a Value> {
        self.fields.get(key).filter(|value| !value.is_null())
    }

    fn get(&self, key: &str) -> Result<&'a Value, EngineError> {
        self.find(key).ok_or_else(|| {
            EngineError::new(format!("the model's config.json has no {}.{key}", self.path))
        })
    }

    /// The finite number of `key`, if it `fits`. `want` says what it must be.
    fn number(
        &self,
        key: &str,
        want: &str,
        fits: impl Fn(f64) -> bool,
    ) -> Result<f64, EngineError> {
        let value = self.get(key)?;
        let number = value.as_f64().filter(|&n| n.is_finite() && fits(n));
        number.ok_or_else(|| self.wrong(key, value, want))
    }

    fn wrong(&self, key: &str, value: &Value, want: &str) -> EngineError {
        EngineError::new(format!(
            "the model's config.json has {}.{key} {value}; it must be {want}",
            self.path
        ))
    }
}
