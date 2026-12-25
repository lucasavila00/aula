//! The log of a build: `builds/<build id>.log`, a line of JSON for each line of the build, with its time and its step.
//!
//! The server adds each line when it comes, so the file has the lines of a build that a stop of the server ended. The
//! page of the build reads it, while the build runs and after its end.
//!
//! The code of a video can print anything. So a line loses its terminal colours and its control characters before it
//! goes into the file, and the file has a limit. A line over the limit is dropped, and the build goes on. The memory has
//! no line.

use std::fs::File;
use std::io::{self, Read as _, Seek as _, SeekFrom, Write as _};
use std::mem;

use aula_cloud_contract::{LogLevel, LogLine};
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};

use crate::files::Files;
use crate::records::BuildId;
use crate::steps::QUEUE;

/// The most bytes of a log.
const MOST: u64 = 1_000_000;
/// The most bytes of a log that a line of a step can fill. The rest is for the start of each step, and for the errors at
/// the end.
const MOST_OF_LINES: u64 = 900_000;

/// A line of the file.
#[derive(Deserialize, Serialize)]
struct Record {
    /// The time, ISO 8601.
    at: String,
    /// The step that ran, for example `npm ci`.
    step: String,
    /// The text of the line. Absent: the step started.
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    /// Whether the line is of the error that ended the build.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    error: bool,
}

/// The log of a build that runs. An error of the disk ends the log and not the build.
pub struct Log {
    /// The name of the file, for the log of the server.
    key: String,
    file: Option<File>,
    size: u64,
    step: String,
    full: bool,
}

fn key(id: &BuildId) -> String {
    format!("builds/{}.log", id.key())
}

impl Log {
    /// The log of the build `id`, to add lines to it. After its queue, it has lines already. A file that does not open
    /// gives a log that keeps no line.
    pub fn open(files: &Files, id: &BuildId) -> Self {
        let key = key(id);
        Self::read(files, key.clone()).unwrap_or_else(|error| {
            eprintln!("aula-cloud error: {key}: {error}");
            Self { key, file: None, size: 0, step: QUEUE.to_owned(), full: false }
        })
    }

    fn read(files: &Files, key: String) -> io::Result<Self> {
        let mut file = files.append(&key)?;
        let mut text = Vec::new();
        file.read_to_end(&mut text)?;
        if text.last().is_some_and(|byte| *byte != b'\n') {
            // The computer stopped in the middle of a line.
            file.write_all(b"\n")?;
            text.push(b'\n');
        }
        let step = records(&text).last().map_or_else(|| QUEUE.to_owned(), |record| record.step);
        Ok(Self { key, file: Some(file), size: text.len() as u64, step, full: false })
    }

    /// The step `step` starts.
    pub fn step(&mut self, step: &str) {
        step.clone_into(&mut self.step);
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
    fn add(&mut self, text: Option<&str>, error: bool, most: u64) -> bool {
        let Some(file) = &mut self.file else { return true };
        let at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
        let record = Record { at, step: self.step.clone(), text: text.map(plain), error };
        let written = serde_json::to_vec(&record).map_err(io::Error::from).and_then(|mut line| {
            line.push(b'\n');
            let size = self.size + line.len() as u64;
            if size > most {
                return Ok(false);
            }
            // One write: a reader has the whole line or the start of it.
            file.write_all(&line)?;
            self.size = size;
            Ok(true)
        });
        written.unwrap_or_else(|error| {
            eprintln!("aula-cloud error: {}: {error}", self.key);
            self.file = None;
            true
        })
    }
}

/// The complete lines of `text`. The part of a line that a stop of the computer left is not one.
fn records(text: &[u8]) -> impl DoubleEndedIterator<Item = Record> {
    text.split(|byte| *byte == b'\n').filter_map(|line| serde_json::from_slice(line).ok())
}

impl Files {
    /// The lines of the log of the build `id` from the byte `from`, and the byte after them. A build with no log has no
    /// line.
    pub fn log(&self, id: &BuildId, from: u64) -> io::Result<(Vec<LogLine>, u64)> {
        let Some(mut file) = self.read(&key(id))? else { return Ok((Vec::new(), from)) };
        file.seek(SeekFrom::Start(from))?;
        let mut text = Vec::new();
        file.take(MOST).read_to_end(&mut text)?;
        // The rest is a line that the server writes now.
        text.truncate(text.iter().rposition(|byte| *byte == b'\n').map_or(0, |at| at + 1));
        let lines = records(&text).filter_map(|Record { at, step, text, error }| {
            let at = DateTime::parse_from_rfc3339(&at).ok()?.timestamp_millis();
            let level = if error { Some(LogLevel::Error) } else { text.as_deref().and_then(level) };
            #[expect(clippy::cast_precision_loss, reason = "a time has fewer than 53 bits")]
            Some(LogLine { at: at as f64, step, text, level })
        });
        Ok((lines.collect(), from + text.len() as u64))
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
fn plain(line: &str) -> String {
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
