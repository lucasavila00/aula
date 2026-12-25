//! The log of a build, as its page reads it. `aula_cloud_store::log` writes it.

use aula_cloud_contract::{LogLevel, LogLine};
use aula_cloud_store::records::BuildId;

use crate::server::Server;

impl Server {
    /// The lines of the log of the build `id` after the line `after`, and the number of the last one.
    pub async fn log(&self, id: &BuildId, after: i64) -> sqlx::Result<(Vec<LogLine>, i64)> {
        let rows = sqlx::query!(
            "SELECT n, at, step, text, error FROM build_log WHERE build = $1 AND n > $2 ORDER BY n",
            id.key(),
            after,
        );
        let rows = rows.fetch_all(&self.store.database).await?;
        let last = rows.last().map_or(after, |row| row.n);
        let lines = rows.into_iter().map(|row| {
            let error = row.error.then_some(LogLevel::Error);
            #[expect(clippy::cast_precision_loss, reason = "a time has fewer than 53 bits")]
            let at = row.at.timestamp_millis() as f64;
            let level = error.or_else(|| row.text.as_deref().and_then(level));
            LogLine { at, step: row.step, text: row.text, level }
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
