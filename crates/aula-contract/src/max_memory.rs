//! The setting `limits.maxMemoryGigabytes`.

use aula_diagnostic::GIGABYTE;
use serde::{Deserialize, Serialize};

/// The setting `limits.maxMemoryGigabytes` of a computer and of aula-cloud: the most memory of one process of aula, with the programs
/// that it starts. It is a number of 1 or more.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "f64", into = "f64")]
pub struct MaxMemoryGigabytes(f64);

impl MaxMemoryGigabytes {
    /// That of a computer whose person gives none.
    pub const OF_A_COMPUTER: Self = Self(4.0);

    /// The bytes. One gigabyte is 2^30 bytes, as for Docker.
    #[must_use]
    pub fn bytes(self) -> u64 {
        (self.0 * GIGABYTE as f64) as u64
    }
}

impl TryFrom<f64> for MaxMemoryGigabytes {
    type Error = String;

    fn try_from(number: f64) -> Result<Self, String> {
        if number >= 1.0 {
            return Ok(Self(number));
        }
        Err(format!("it is {number}, but it must be 1 or more"))
    }
}

impl From<MaxMemoryGigabytes> for f64 {
    fn from(MaxMemoryGigabytes(number): MaxMemoryGigabytes) -> Self {
        number
    }
}
