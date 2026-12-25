//! The times, as the rows and the web app have them.

use chrono::{DateTime, SecondsFormat, Utc};

/// A time of git, in seconds since 1970-01-01 UTC.
pub fn time_of(seconds: i64) -> DateTime<Utc> {
    DateTime::from_timestamp(seconds, 0).unwrap_or_default()
}

/// A time as the web app reads it: `2026-12-18T14:05:00.000Z`.
pub fn iso(time: DateTime<Utc>) -> String {
    time.to_rfc3339_opts(SecondsFormat::Millis, true)
}
