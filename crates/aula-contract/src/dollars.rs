//! The money that a speech server takes ([the contract](../../../docs/contracts/speech-server.md)).

use std::fmt;
use std::ops::AddAssign;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The header of `POST /speech` with the cost of the sentence: a plain decimal number of US dollars, for example `0.0041`.
pub const SPEECH_COST: &str = "speech-cost-dollars";

const MICROS: u64 = 1_000_000;
/// The most dollars of a number that a server gives. A sum of many of them has a place in an `i64` of a database.
const MOST: f64 = 1_000_000.0;

/// An amount of US dollars, in whole millionths of a dollar. In JSON it is a number of dollars, for example `0.072`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[serde(try_from = "f64", into = "f64")]
#[ts(type = "number")]
pub struct Dollars {
    micros: u64,
}

impl Dollars {
    /// No money.
    pub const ZERO: Self = Self { micros: 0 };

    /// The amount of `micros` millionths of a dollar, as a database keeps it.
    #[must_use]
    pub const fn of_micros(micros: u64) -> Self {
        Self { micros }
    }

    /// Its millionths of a dollar.
    #[must_use]
    pub const fn micros(self) -> u64 {
        self.micros
    }

    /// What is left of it after `used`, or no money when `used` is more.
    #[must_use]
    pub const fn left_after(self, used: Self) -> Self {
        Self { micros: self.micros.saturating_sub(used.micros) }
    }

    /// The text for a person: `$0.05`. An amount of less than one cent has all its digits: `$0.0041`.
    #[must_use]
    pub fn for_person(self) -> String {
        const CENT: u64 = MICROS / 100;
        if (1..CENT).contains(&self.micros) {
            return format!("${self}");
        }
        let cents = (self.micros + CENT / 2) / CENT;
        format!("${}.{:02}", cents / 100, cents % 100)
    }

    /// The amount of a plain decimal number of dollars, or `None`.
    #[must_use]
    pub fn of_text(text: &str) -> Option<Self> {
        // `f64` also reads `1e3`, `inf` and a sign.
        let is_plain = text.bytes().all(|byte| byte.is_ascii_digit() || byte == b'.');
        let number = text.parse::<f64>().ok().filter(|_| is_plain)?;
        Self::try_from(number).ok()
    }

    /// The cost in `header`, the value of [`SPEECH_COST`] in an answer.
    ///
    /// # Errors
    ///
    /// The answer does not have the header, or it is not a plain decimal number of dollars.
    pub fn of_header(header: Option<&[u8]>) -> Result<Self, String> {
        let Some(header) = header else {
            return Err("the answer has no header Speech-Cost-Dollars".to_owned());
        };
        let text = String::from_utf8_lossy(header);
        Self::of_text(&text).ok_or_else(|| {
            format!("the header Speech-Cost-Dollars is \"{text}\", and not a number of dollars like 0.0041")
        })
    }
}

impl TryFrom<f64> for Dollars {
    type Error = String;

    fn try_from(dollars: f64) -> Result<Self, String> {
        if !(0.0..=MOST).contains(&dollars) {
            return Err(format!("{dollars} is not a number of dollars from 0 to {MOST}"));
        }
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            clippy::cast_precision_loss,
            reason = "it is from 0 to 10^12"
        )]
        let micros = (dollars * MICROS as f64).round() as u64;
        Ok(Self { micros })
    }
}

impl From<Dollars> for f64 {
    #[expect(clippy::cast_precision_loss, reason = "an amount is less than 2^53 millionths")]
    fn from(Dollars { micros }: Dollars) -> Self {
        micros as Self / MICROS as Self
    }
}

impl AddAssign for Dollars {
    fn add_assign(&mut self, more: Self) {
        self.micros = self.micros.saturating_add(more.micros);
    }
}

/// The plain decimal number of [`SPEECH_COST`]: `0`, `0.0041`, `12.5`.
impl fmt::Display for Dollars {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let number = format!("{}.{:06}", self.micros / MICROS, self.micros % MICROS);
        f.write_str(number.trim_end_matches('0').trim_end_matches('.'))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_amount_is_the_same_in_json_in_the_header_and_for_a_person() {
        for (json, header, person) in [
            ("0", "0", "$0.00"),
            ("0.0041", "0.0041", "$0.0041"),
            ("0.000015", "0.000015", "$0.000015"),
            ("0.01", "0.01", "$0.01"),
            ("0.0492", "0.0492", "$0.05"),
            ("12.5", "12.5", "$12.50"),
            ("300", "300", "$300.00"),
        ] {
            let amount: Dollars = serde_json::from_str(json).unwrap();
            assert_eq!(Dollars::of_header(Some(header.as_bytes())), Ok(amount));
            assert_eq!((amount.to_string(), amount.for_person()), (header.into(), person.into()));
            let again = serde_json::to_string(&amount).unwrap();
            assert_eq!(serde_json::from_str::<Dollars>(&again).unwrap(), amount);
        }
        // Ten times this number, as an `f64`, is not 1.
        let mut sum = Dollars::ZERO;
        for _ in 0..10 {
            sum += Dollars::try_from(0.1).unwrap();
        }
        assert_eq!(sum.to_string(), "1");
        for wrong in ["", ".", "-1", "+1", "1e3", "inf", "NaN", "0,5", "$1", "1.2.3", "9999999"] {
            assert!(Dollars::of_header(Some(wrong.as_bytes())).is_err(), "{wrong}");
        }
        for wrong in ["-1", "\"1\"", "1e300"] {
            assert!(serde_json::from_str::<Dollars>(wrong).is_err(), "{wrong}");
        }
    }
}
