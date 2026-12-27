//! The setting `maxMemoryGigabytes`.

use serde::{Deserialize, Serialize};

/// The setting `maxMemoryGigabytes` of a computer and of aula-cloud: the most memory of one process of aula, with the programs
/// that it starts. It is a number of 1 or more.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "f64", into = "f64")]
pub struct MaxMemoryGigabytes(f64);

impl MaxMemoryGigabytes {
    /// The bytes. One gigabyte is 2^30 bytes, as for Docker.
    #[must_use]
    pub fn bytes(self) -> u64 {
        (self.0 * f64::from(1 << 30)) as u64
    }
}

impl TryFrom<f64> for MaxMemoryGigabytes {
    type Error = String;

    fn try_from(number: f64) -> Result<Self, String> {
        if number >= 1.0 {
            return Ok(Self(number));
        }
        Err(format!("maxMemoryGigabytes is {number}, but it must be 1 or more"))
    }
}

impl From<MaxMemoryGigabytes> for f64 {
    fn from(MaxMemoryGigabytes(number): MaxMemoryGigabytes) -> Self {
        number
    }
}
