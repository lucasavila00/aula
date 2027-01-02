//! The log of a run: its lines, each with its time and its step.
//!
//! The task of a run adds the lines, and the queue writes them: the new ones each second (`show`), and the last ones with
//! the end of the run (`end`). A row of `run_log` is a line. After the end, the queue moves the log to the bucket: the object `logs/<hash>`.
//! The page of a run reads the lines, while the run runs and after its end.
//!
//! The code of a video can print anything. So a line loses its terminal colours and its control characters, and the log
//! has a limit. A line over the limit is dropped, and the run goes on.

use std::mem;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::{MEGABYTE, file_size};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor};

use crate::runs::RunId;
use crate::{Failure, Store};

/// The step before a run has a place to run.
pub const QUEUE: &str = "queue";

/// The folder of the logs in the bucket.
const LOGS: &str = "logs";

/// The most bytes of a log.
const MOST: usize = MEGABYTE as usize;
/// The most bytes of a log that a line of a step can fill. The rest is for the start of each step, and for the errors at
/// the end.
const MOST_OF_LINES: usize = MOST - MOST / 10;
/// The bytes of a row, without its texts.
const ROW: usize = 60;

/// A line of a log: a row of `run_log`, or a line of the object of the log.
#[derive(Clone, Deserialize, Serialize)]
pub struct StoredLogLine {
    /// Its place in the log. The first is 1.
    pub n: i64,
    /// Its time. In the object, in whole milliseconds.
    #[serde(with = "chrono::serde::ts_milliseconds")]
    pub at: DateTime<Utc>,
    /// The step that ran.
    pub step: String,
    /// What the step said. `None`: the step started.
    pub text: Option<String>,
    /// Whether the line is of the error that ended the run.
    pub error: bool,
}

/// The log of a run that did not end. It gives lines, and `write` puts them in the database.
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
    /// How much of the work is done, from 0 to 100. `None`: the run does not say it.
    percent: Option<i64>,
    lines: Vec<StoredLogLine>,
}

impl News {
    fn now(&self) -> MutexGuard<'_, Unwritten> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The step that runs.
    pub fn step(&self) -> Option<String> {
        self.now().step.clone()
    }

    /// How much of the work is done, from 0 to 100.
    pub fn percent(&self) -> Option<i64> {
        self.now().percent
    }

    /// The lines that are not written.
    pub fn lines(&self) -> Vec<StoredLogLine> {
        self.now().lines.clone()
    }

    /// The database has the first `count` lines.
    pub fn written(&self, count: usize) {
        self.now().lines.drain(..count);
    }
}

impl Log {
    /// The log of a new run.
    pub(crate) fn new() -> Self {
        Self { news: News::default(), n: 0, size: 0, step: QUEUE.to_owned(), full: false }
    }

    /// The log of the run `id`, to add lines after those that it has.
    pub async fn open(database: impl PgExecutor<'_>, id: RunId) -> sqlx::Result<Self> {
        let last = sqlx::query!(
            "SELECT n, step FROM run_log WHERE run = $1 ORDER BY n DESC LIMIT 1",
            id.key(),
        );
        let last = last.fetch_optional(database).await?;
        Ok(last.map_or_else(Self::new, |last| Self { n: last.n, step: last.step, ..Self::new() }))
    }

    /// Its lines that the database does not have yet.
    pub fn news(&self) -> News {
        self.news.clone()
    }

    /// The step `step` starts.
    pub fn step(&mut self, step: &str) {
        step.clone_into(&mut self.step);
        self.news.now().step = Some(step.to_owned());
        self.add(None, false, MOST);
    }

    /// `percent` of 100 parts of the work are done.
    pub fn percent(&mut self, percent: i64) {
        self.news.now().percent = Some(percent);
    }

    /// The step that runs says `line`.
    pub fn line(&mut self, line: &str) {
        if self.full || self.add(Some(line), false, MOST_OF_LINES) {
            return;
        }
        self.full = true;
        let most = file_size(MOST as u64);
        let full = format!("the log has more than {most}: the next lines are not kept");
        self.add(Some(&full), false, MOST);
    }

    /// The step that runs failed.
    pub fn failed(&mut self) {
        self.add(Some(&format!("{} failed:", self.step)), true, MOST);
    }

    /// The step that runs ended the run with `errors`.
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
        let line =
            StoredLogLine { n: self.n, at: Utc::now(), step: self.step.clone(), text, error };
        self.news.now().lines.push(line);
        true
    }
}

/// Writes `lines` of the log of the run `id`. A line that is there already stays: a write that the server dropped can
/// have ended.
pub async fn write(
    change: &mut PgConnection,
    id: RunId,
    lines: Vec<StoredLogLine>,
) -> sqlx::Result<()> {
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
        "INSERT INTO run_log (run, n, at, step, text, error)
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

/// The lines of the run `id` after the line `after` that are in the table `run_log`.
async fn rows(
    database: impl PgExecutor<'_>,
    id: RunId,
    after: i64,
) -> sqlx::Result<Vec<StoredLogLine>> {
    let rows = sqlx::query_as!(
        StoredLogLine,
        "SELECT n, at, step, text, error FROM run_log WHERE run = $1 AND n > $2 ORDER BY n",
        id.key(),
        after,
    );
    rows.fetch_all(database).await
}

/// Moves the log of the run `id`, which ended, from the table `run_log` to the bucket. The rows go last: after an error or a
/// stop of the server, the next call moves the log to the same object.
pub async fn keep(store: &Store, id: RunId) -> Result<(), Failure> {
    let mut text = Vec::new();
    for line in rows(&store.database, id, 0).await? {
        serde_json::to_writer(&mut text, &line)?;
        text.push(b'\n');
    }
    let hash = store.bucket.keep(LOGS, text).await?;
    let mut change = store.database.begin().await?;
    let kept = sqlx::query!("UPDATE runs SET log = $1 WHERE id = $2", hash, id.key());
    kept.execute(&mut *change).await?;
    let moved = sqlx::query!("DELETE FROM run_log WHERE run = $1", id.key());
    moved.execute(&mut *change).await?;
    change.commit().await?;
    Ok(())
}

/// The lines of the log of the run `id` after the line `after`.
pub async fn read(store: &Store, id: RunId, after: i64) -> Result<Vec<StoredLogLine>, Failure> {
    // The rows first: when the queue moves the log between the two queries, the second one gives the hash.
    let rows = rows(&store.database, id, after).await?;
    let hash = sqlx::query_scalar!("SELECT log FROM runs WHERE id = $1", id.key());
    let Some(hash) = hash.fetch_optional(&store.database).await?.flatten() else {
        return Ok(rows);
    };
    let text = store.bucket.text(&format!("{LOGS}/{hash}")).await?;
    let mut lines =
        text.lines().map(serde_json::from_str).collect::<Result<Vec<StoredLogLine>, _>>()?;
    lines.retain(|line| line.n > after);
    Ok(lines)
}

/// `line` with no terminal colour and no control character. After a `\r`, a terminal writes over the line: the last text
/// stays. The characters that change the direction of the text go too, because they hide what a line says.
pub(crate) fn plain(line: &str) -> String {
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
