//! The equalizer of a voice: `eq` of `student_config`. It changes the tone of the voice with no training.
//!
//! ```json
//! "eq": {
//!   "gain": 1.4,
//!   "filters": [
//!     { "type": "highpass", "hz": 80, "q": 0.7 },
//!     { "type": "peaking", "hz": 1367, "q": 1, "db": -10 },
//!     { "type": "highshelf", "hz": 8000, "db": 1 }
//!   ]
//! }
//! ```
//!
//! | Key | What it is |
//! | --- | --- |
//! | `gain` | The gain of the full sound, in decibels. |
//! | `filters` | The filters of the full sound, in their order. |
//! | `type` | `highpass`, `lowshelf`, `peaking`, `highshelf` or `lowpass`. |
//! | `hz` | The frequency of the filter: above 0 and below half the sample rate. |
//! | `q` | The width of `peaking`, and the resonance of `highpass` and `lowpass`. It is linear, not in decibels: 0.7 is a Butterworth filter. A shelf has none. |
//! | `db` | The gain of `peaking`, `lowshelf` and `highshelf`, in decibels. |
//!
//! A model with no `eq` has no filter. Each other key is necessary, and an unknown key is an error.
//! [`Engine::equalize`](crate::Engine::equalize) applies the equalizer.
//!
//! The filters are those of the `BiquadFilterNode` of Web Audio ([`aula_kernels::Biquad::new`]), so a person can choose
//! the values by ear on a page.

use aula_kernels::{Biquad, Filter, Shape, decibels};
use serde_json::{Map, Value};

use crate::Error;
use crate::model::SAMPLE_RATE;

/// The key of the equalizer in `student_config`.
pub(crate) const EQ: &str = "eq";

/// The equalizer of a model.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Equalizer {
    /// The factor of each sample.
    gain: f64,
    filters: Vec<Biquad>,
}

impl Equalizer {
    /// The equalizer of the JSON `eq`.
    pub(crate) fn read(eq: &Value) -> Result<Equalizer, Error> {
        let eq = Fields::of(EQ.into(), eq)?;
        eq.only(&["gain", "filters"])?;
        let gain = decibels(eq.number("gain", "a number", |_| true)?);
        let list = eq.get("filters")?;
        let list = list.as_array().ok_or_else(|| eq.wrong("filters", list, "an array"))?;
        let filters = list
            .iter()
            .enumerate()
            .map(|(i, filter)| biquad(format!("{EQ}.filters[{i}]"), filter))
            .collect::<Result<_, _>>()?;
        Ok(Equalizer { gain, filters })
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
}

/// The filter of the JSON `filter`, which is at `path`.
fn biquad(path: String, filter: &Value) -> Result<Biquad, Error> {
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
    let half = SAMPLE_RATE / 2.0;
    let want = format!("a number above 0 and below {half}");
    let hz = filter.number("hz", &want, |hz| hz > 0.0 && hz < half)?;
    Ok(Biquad::new(shape, hz, SAMPLE_RATE))
}

/// The keys of the JSON object at `path` of `student_config`. Each error names the key and its value.
struct Fields<'a> {
    path: String,
    fields: &'a Map<String, Value>,
}

impl<'a> Fields<'a> {
    fn of(path: String, value: &'a Value) -> Result<Fields<'a>, Error> {
        match value {
            Value::Object(fields) => Ok(Fields { path, fields }),
            _ => Err(Error::new(format!("the model's config.json: {path} is not an object"))),
        }
    }

    /// An error when there is a key that is not in `keys`.
    fn only(&self, keys: &[&str]) -> Result<(), Error> {
        match self.fields.iter().find(|(key, _)| !keys.contains(&key.as_str())) {
            Some((key, value)) => Err(Error::new(format!(
                "the model's config.json has {}.{key} {value}, a setting that the engine does not know",
                self.path
            ))),
            None => Ok(()),
        }
    }

    /// The value of `key`. It is an error when it is absent or `null`.
    fn get(&self, key: &str) -> Result<&'a Value, Error> {
        self.fields.get(key).filter(|value| !value.is_null()).ok_or_else(|| {
            Error::new(format!("the model's config.json has no {}.{key}", self.path))
        })
    }

    /// The finite number of `key`, if it `fits`. `want` says what it must be.
    fn number(&self, key: &str, want: &str, fits: impl Fn(f64) -> bool) -> Result<f64, Error> {
        let value = self.get(key)?;
        let number = value.as_f64().filter(|&n| n.is_finite() && fits(n));
        number.ok_or_else(|| self.wrong(key, value, want))
    }

    fn wrong(&self, key: &str, value: &Value, want: &str) -> Error {
        Error::new(format!(
            "the model's config.json has {}.{key} {value}; it must be {want}",
            self.path
        ))
    }
}
