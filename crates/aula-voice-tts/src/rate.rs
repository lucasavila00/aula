//! What depends on the sample rate of a voice. A frame is 12.5 ms and a bin of the head is 40 Hz at each rate, so a rate only
//! gives the samples of a frame and the number of the bins.

use serde_json::Value;

use crate::EngineError;
use crate::tables::WINDOW;

/// The key of the sample rate in `student_config`.
pub(crate) const SAMPLE_RATE: &str = "sample_rate";
/// The Hz of a bin of the head.
pub(crate) const BIN_HZ: f64 = 40.0;
/// The hops in a window of the head: each sample is the sum of this many frames.
pub(crate) const PARTS: usize = 2;
/// The band limit of the harmonic source, in Hz: `harmonic_limit` of config.json is a part of the sample rate.
pub(crate) const HARMONIC_LIMIT: f64 = 2500.8;

/// The sample rate of a voice.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SampleRate {
    /// 24,000 samples a second.
    Khz24,
    /// 48,000 samples a second.
    Khz48,
}

impl SampleRate {
    /// That of the settings of a model.
    pub(crate) fn of(settings: &Value) -> Result<SampleRate, EngineError> {
        let got = settings.get(SAMPLE_RATE);
        let rate = [SampleRate::Khz24, SampleRate::Khz48]
            .into_iter()
            .find(|rate| got.and_then(Value::as_f64) == Some(rate.hertz().into()));
        rate.ok_or_else(|| {
            let got = got
                .map_or_else(|| format!("no {SAMPLE_RATE}"), |got| format!("{SAMPLE_RATE} {got}"));
            EngineError::new(format!(
                "the model's config.json has {got}; the engine has 24000 or 48000"
            ))
        })
    }

    /// The samples of a second.
    pub fn hertz(self) -> u32 {
        match self {
            SampleRate::Khz24 => 24_000,
            SampleRate::Khz48 => 48_000,
        }
    }

    /// The samples of a frame.
    pub fn hop(self) -> usize {
        self.fft() / PARTS
    }

    /// The window of the STFT and of the inverse STFT of the head (`head_fft` of config.json).
    pub(crate) fn fft(self) -> usize {
        match self {
            SampleRate::Khz24 => 600,
            SampleRate::Khz48 => 1200,
        }
    }

    /// The bins of a frame of the head.
    pub(crate) fn bins(self) -> usize {
        self.fft() / 2 + 1
    }

    /// The band limit of the harmonic source, as a part of the sample rate (`harmonic_limit` of config.json).
    pub(crate) fn harmonic_limit(self) -> f64 {
        HARMONIC_LIMIT / f64::from(self.hertz())
    }

    /// The Hann window of the head. A window of half the length has each second value of the longer one.
    pub(crate) fn window(self) -> Vec<f32> {
        WINDOW.iter().step_by(WINDOW.len() / self.fft()).map(|&bits| f32::from_bits(bits)).collect()
    }

    /// The square root of the sum of the squared window: the noise in time over it has a mean power of 1 in each bin.
    pub(crate) fn noise_norm(self) -> f32 {
        libm::sqrt(self.fft() as f64 * 3.0 / 8.0) as f32
    }
}
