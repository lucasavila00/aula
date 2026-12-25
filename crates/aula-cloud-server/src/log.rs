//! The log of a build: a row of `build_log` for each line, with its time and its step.
//!
//! The server writes the new lines of a build that runs each second (`hold` in `queue.rs`), and the last ones with its
//! end. The page of the build reads them, while the build runs and after its end.
//!
//! The code of a video can print anything. So a line loses its terminal colours and its control characters, and the log
//! has a limit. A line over the limit is dropped, and the build goes on.

use std::mem;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_cloud_contract::{LogLevel, LogLine};
use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor};

use crate::records::BuildId;
use crate::server::Server;
use crate::steps::QUEUE;

/// The most bytes of a log.
const MOST: usize = 1_000_000;
/// The most bytes of a log that a line of a step can fill. The rest is for the start of each step, and for the errors at
/// the end.
const MOST_OF_LINES: usize = 900_000;
/// The bytes of a row, without its texts.
const ROW: usize = 60;

/// A row of `build_log`.
#[derive(Clone)]
pub struct Line {
    n: i64,
    at: DateTime<Utc>,
    step: String,
    /// `None`: the step started.
    text: Option<String>,
    error: bool,
}

/// The log of a build that did not end. It gives lines, and `write` puts them in the database.
pub struct Log {
    news: News,
    /// The number of the last line.
    n: i64,
    size: usize,
    step: String,
    full: bool,
}

/// What a log has that the database does not have yet.
#[derive(Clone, Default)]
pub struct News(Arc<Mutex<Unwritten>>);

#[derive(Default)]
struct Unwritten {
    /// The step that runs. `None`: no step started since the server has this log.
    step: Option<String>,
    lines: Vec<Line>,
}

impl News {
    fn now(&self) -> MutexGuard<'_, Unwritten> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The step that runs.
    pub fn step(&self) -> Option<String> {
        self.now().step.clone()
    }

    /// The lines that are not written.
    pub fn lines(&self) -> Vec<Line> {
        self.now().lines.clone()
    }

    /// The database has the first `count` lines.
    pub fn written(&self, count: usize) {
        self.now().lines.drain(..count);
    }
}

impl Log {
    /// The log of a new build.
    pub fn new() -> Self {
        Self { news: News::default(), n: 0, size: 0, step: QUEUE.to_owned(), full: false }
    }

    /// The log of the build `id`, to add lines after those that it has.
    pub async fn open(database: impl PgExecutor<'_>, id: &BuildId) -> sqlx::Result<Self> {
        let last = sqlx::query!(
            "SELECT n, step FROM build_log WHERE build = $1 ORDER BY n DESC LIMIT 1",
            id.key(),
        );
        let last = last.fetch_optional(database).await?;
        Ok(last.map_or_else(Self::new, |last| Self { n: last.n, step: last.step, ..Self::new() }))
    }

    pub fn news(&self) -> News {
        self.news.clone()
    }

    /// The step `step` starts.
    pub fn step(&mut self, step: &str) {
        step.clone_into(&mut self.step);
        self.news.now().step = Some(step.to_owned());
        self.add(None, false, MOST);
    }

    /// The step that runs says `line`.
    pub fn line(&mut self, line: &str) {
        if self.full || self.add(Some(line), false, MOST_OF_LINES) {
            return;
        }
        self.full = true;
        self.add(Some("the log has more than 1 MB: the next lines are not kept"), false, MOST);
    }

    /// The step that runs failed.
    pub fn failed(&mut self) {
        self.add(Some(&format!("{} failed:", self.step)), true, MOST);
    }

    /// The step that runs ended the build with `errors`.
    pub fn errors(&mut self, errors: &str) {
        for line in errors.lines() {
            self.add(Some(line), true, MOST);
        }
    }

    /// Adds a line, or gives false when the log would then have more than `most` bytes.
    fn add(&mut self, text: Option<&str>, error: bool, most: usize) -> bool {
        let text = text.map(plain);
        let size = self.size + ROW + self.step.len() + text.as_ref().map_or(0, String::len);
        if size > most {
            return false;
        }
        self.size = size;
        self.n += 1;
        let line = Line { n: self.n, at: Utc::now(), step: self.step.clone(), text, error };
        self.news.now().lines.push(line);
        true
    }
}

/// Writes `lines` of the log of the build `id`. A line that is there already stays: a write that the server dropped can
/// have ended.
pub async fn write(change: &mut PgConnection, id: &BuildId, lines: Vec<Line>) -> sqlx::Result<()> {
    if lines.is_empty() {
        return Ok(());
    }
    let (mut n, mut at, mut step, mut text, mut error) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for line in lines {
        n.push(line.n);
        at.push(line.at);
        step.push(line.step);
        text.push(line.text);
        error.push(line.error);
    }
    sqlx::query!(
        "INSERT INTO build_log (build, n, at, step, text, error)
         SELECT $1, * FROM UNNEST($2::BIGINT[], $3::TIMESTAMPTZ[], $4::TEXT[], $5::TEXT[], $6::BOOLEAN[])
         ON CONFLICT DO NOTHING",
        id.key(),
        &n,
        &at,
        &step,
        &text as &[Option<String>],
        &error,
    )
    .execute(change)
    .await?;
    Ok(())
}

impl Server {
    /// The lines of the log of the build `id` after the line `after`, and the number of the last one.
    pub async fn log(&self, id: &BuildId, after: i64) -> sqlx::Result<(Vec<LogLine>, i64)> {
        let rows = sqlx::query!(
            "SELECT n, at, step, text, error FROM build_log WHERE build = $1 AND n > $2 ORDER BY n",
            id.key(),
            after,
        );
        let rows = rows.fetch_all(&self.database).await?;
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

/// `line` with no terminal colour and no control character. After a `\r`, a terminal writes over the line: the last text
/// stays. The characters that change the direction of the text go too, because they hide what a line says.
pub fn plain(line: &str) -> String {
    let line = line.trim_end_matches('\r');
    let line = line.rsplit('\r').next().unwrap_or(line);
    let mut text = String::with_capacity(line.len());
    let mut chars = line.chars();
    while let Some(char) = chars.next() {
        match char {
            '\u{1b}' => match chars.next() {
                // A colour or a move: `ESC [ 1 ; 31 m`.
                Some('[') => drop(chars.find(|char| matches!(char, '@'..='~'))),
                // A title or a link: `ESC ] 8 ; ; <url> ESC \`, or with BEL at its end.
                Some(']' | 'P' | 'X' | '^' | '_') => {
                    let mut last = ' ';
                    let _ = chars.find(|char| {
                        let before = mem::replace(&mut last, *char);
                        *char == '\u{7}' || (before == '\u{1b}' && *char == '\\')
                    });
                }
                _ => {}
            },
            '\t' => text.push(char),
            '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' => {}
            _ if char.is_control() => {}
            _ => text.push(char),
        }
    }
    text
}

#[cfg(test)]
mod tests;
