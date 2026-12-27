//! The log of a build, as its page reads it. `aula_cloud_store::log` writes it.

use aula_cloud_contract::{LogLevel, LogLine};
use aula_cloud_store::Failure;
use aula_cloud_store::log::read;
use aula_cloud_store::records::BuildId;

use crate::server::Server;

impl Server {
    /// The lines of the log of the build `id` after the line `after`, and the number of the last one.
    pub async fn log(&self, id: &BuildId, after: i64) -> Result<(Vec<LogLine>, i64), Failure> {
        let lines = read(&self.store, id, after).await?;
        let last = lines.last().map_or(after, |line| line.n);
        let lines = lines.into_iter().map(|line| {
            let error = line.error.then_some(LogLevel::Error);
            #[expect(clippy::cast_precision_loss, reason = "a time has fewer than 53 bits")]
            let at = line.at.timestamp_millis() as f64;
            let level = error.or_else(|| line.text.as_deref().and_then(level));
            LogLine { at, step: line.step, text: line.text, level }
        });
        Ok((lines.collect(), last))
    }
}

/// The problem that a line of the report of `aula check` says: `  12:3 warning[layout-overlap]: …`.
fn level(line: &str) -> Option<LogLevel> {
    let place = |char: char| char == ' ' || char == ':' || char.is_ascii_digit();
    let (kind, _) = line.trim_start_matches(place).split_once(": ")?;
    match kind.split_once('[').map_or(kind, |(kind, _)| kind) {
        "error" => Some(LogLevel::Error),
        "warning" => Some(LogLevel::Warning),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_of_the_check_says_its_problem() {
        for (line, expected) in [
            ("  12:3 warning[layout-overlap]: the label", Some(LogLevel::Warning)),
            ("  12 error[js]: a broken chapter", Some(LogLevel::Error)),
            ("error: no scene", Some(LogLevel::Error)),
            ("  24 note[unknown]: \"insured\"", None),
            ("one: 0 errors, 2 warnings, 0 open moves, 0 notes", None),
            ("a warning of the code", None),
        ] {
            assert_eq!(level(line), expected, "{line}");
        }
    }
}
