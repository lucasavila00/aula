//! The text of each kind of number for a person: a count, a length of time, the size of a file and an amount of memory. No other
//! place in Rust writes such a text. `packages/aula-ui/src/numbers.ts` has the same forms for the web pages, with the separators of
//! the language. The tests of the two have the same numbers and texts.
//!
//! The size of a file is decimal: 1 MB is 1,000,000 bytes, as in the file manager of a computer and on the page of a download. Memory is
//! binary: 1 GB is 1024³ bytes, as in the limit of a container and in the setting `limits.maxMemoryGigabytes`. So a limit of memory has
//! the number that the person wrote.

use std::fmt::{self, Display, Formatter};

use serde::Serialize;
use ts_rs::TS;

/// The whole number `number`, with a comma between the groups of three digits: `1,000`.
#[must_use]
pub fn count(number: impl ToString) -> String {
    let digits = number.to_string();
    let mut shown = String::with_capacity(digits.len() + digits.len() / 3);
    for (at, digit) in digits.char_indices() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            shown.push(',');
        }
        shown.push(digit);
    }
    shown
}

/// A count and its word: `1 file`, `1,000 files`.
#[must_use]
pub fn plural(number: usize, one: &str, many: &str) -> String {
    format!("{} {}", count(number), if number == 1 { one } else { many })
}

/// A length of time: `12.4 s` with `digits` digits after the point. From a minute, it is in whole seconds: `4 min 12 s` or
/// `1 h 2 min 3 s`.
#[must_use]
pub fn duration_text(seconds: f64, digits: usize) -> String {
    let short = format!("{seconds:.digits$}");
    // 59.96 is `60.0` with one digit: that is a minute.
    if short.parse::<f64>().is_ok_and(|shown| shown < 60.0) {
        return format!("{short} s");
    }
    let whole = seconds.round() as u64;
    let (hours, minutes, seconds) = (whole / 3600, whole / 60 % 60, whole % 60);
    if hours == 0 {
        return format!("{minutes} min {seconds} s");
    }
    format!("{} h {minutes} min {seconds} s", count(hours))
}

/// The place of a word or of a line in a chapter: `64.5 s`. It is not a length of time: an author writes it in the code of the chapter,
/// which has seconds, and two lines can have less than a second between them.
#[must_use]
pub fn position_text(seconds: f64) -> String {
    format!("{seconds:.1} s")
}

/// The unit of the size of a file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
pub enum FileSizeUnit {
    /// 1,000 bytes.
    #[serde(rename = "KB")]
    Kilobytes,
    /// 1,000,000 bytes.
    #[serde(rename = "MB")]
    Megabytes,
}

/// The size of a file, rounded for a person: `2 KB`, `1.2 MB` or `84 MB`. It makes the text with `Display`. The web pages get its
/// fields, and write them in the language.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, TS)]
pub struct FileSize {
    /// How many of the unit. It has one decimal below 10 MB, and is whole in the other sizes.
    pub amount: f64,
    /// The unit of `amount`.
    pub unit: FileSizeUnit,
}

/// The size of a file of `bytes` bytes. It is always rounded up, so a file over a limit never has the number of the limit.
#[must_use]
pub fn file_size(bytes: u64) -> FileSize {
    // One byte more is `1.0 MB`, not `1,000 KB`.
    if bytes <= 999_000 {
        return FileSize { amount: bytes.div_ceil(1000) as f64, unit: FileSizeUnit::Kilobytes };
    }
    let tenths = bytes.div_ceil(100_000);
    let amount = if tenths < 100 { tenths as f64 / 10.0 } else { bytes.div_ceil(1_000_000) as f64 };
    FileSize { amount, unit: FileSizeUnit::Megabytes }
}

impl Display for FileSize {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        let Self { amount, unit } = *self;
        match unit {
            FileSizeUnit::Kilobytes => write!(text, "{} KB", count(amount as u64)),
            FileSizeUnit::Megabytes if amount < 10.0 => write!(text, "{amount:.1} MB"),
            FileSizeUnit::Megabytes => write!(text, "{} MB", count(amount as u64)),
        }
    }
}

/// What an amount of memory is. It decides how [`memory`] rounds it, so an error never says "needs 4.0 GB, has 4.0 GB".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Memory {
    /// What is there, or a limit: rounded down.
    Has,
    /// What something needs or used: rounded up.
    Needs,
}

/// A measured amount of memory: `1.3 GB`. The value of a setting is not measured: write it as the person wrote it.
#[must_use]
pub fn memory(bytes: u64, what: Memory) -> String {
    const GIGABYTE: u128 = 1 << 30;
    let tenths = u128::from(bytes) * 10;
    let tenths = match what {
        Memory::Has => tenths / GIGABYTE,
        Memory::Needs => tenths.div_ceil(GIGABYTE),
    };
    format!("{}.{} GB", count(tenths / 10), tenths % 10)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_kind_of_number_has_one_form() {
        assert_eq!([0, 999, 1000, 1_234_567].map(count), ["0", "999", "1,000", "1,234,567"]);
        let files = |number| plural(number, "file", "files");
        assert_eq!([0, 1, 1000].map(files), ["0 files", "1 file", "1,000 files"]);

        let times = [(12.44, 1), (45.0, 0), (59.96, 1), (119.6, 1), (252.0, 1), (3723.0, 0)];
        let times = times.map(|(seconds, digits)| duration_text(seconds, digits));
        assert_eq!(
            times,
            ["12.4 s", "45 s", "1 min 0 s", "2 min 0 s", "4 min 12 s", "1 h 2 min 3 s"]
        );

        let of_pages = [0.4, 45.0, 59.6, 64.0, 3723.0].map(|seconds| duration_text(seconds, 0));
        assert_eq!(of_pages, ["0 s", "45 s", "1 min 0 s", "1 min 4 s", "1 h 2 min 3 s"]);
        assert_eq!(position_text(64.46), "64.5 s");

        let sizes = [
            (0, "0 KB"),
            (1, "1 KB"),
            (1200, "2 KB"),
            (999_000, "999 KB"),
            (999_001, "1.0 MB"),
            (1_200_000, "1.2 MB"),
            (9_900_000, "9.9 MB"),
            (9_900_001, "10 MB"),
            (10_000_000, "10 MB"),
            (10_000_001, "11 MB"),
            (84_000_000, "84 MB"),
            (1_240_000_000, "1,240 MB"),
        ];
        for (bytes, text) in sizes {
            assert_eq!(file_size(bytes).to_string(), text);
        }

        for (bytes, has, needs) in
            [(4 << 30, "4.0 GB", "4.0 GB"), ((4 << 30) + 1, "4.0 GB", "4.1 GB")]
        {
            assert_eq!([memory(bytes, Memory::Has), memory(bytes, Memory::Needs)], [has, needs]);
        }
    }
}
