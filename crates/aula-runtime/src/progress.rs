//! The line of the progress of a command. This file is the one place that decides when a line shows. Each reader gets the
//! same lines: only their form differs.

use std::time::{Duration, Instant};

use crate::run::Printed;

/// The time with no line after which a line that says only that the command goes on shows.
const QUIET: Duration = Duration::from_secs(5);

/// Who reads the progress.
#[derive(Clone, Copy)]
pub enum Reader {
    /// A server: each line is a line of the output.
    Server,
    /// A person at a terminal: each line is in place of the line before it, in the messages.
    Terminal,
    Nobody,
}

/// Shows a line of the progress. With `true`, it says only that the command goes on.
pub type Say = dyn Fn(String, bool) + Send + Sync;

pub struct ProgressLine {
    reader: Reader,
    /// When the last line showed.
    last: Instant,
    /// Whether the terminal has a line.
    showing: bool,
}

impl ProgressLine {
    pub fn new(reader: Reader) -> Self {
        Self { reader, last: Instant::now(), showing: false }
    }

    /// What to write to show `line`. With `working`, the line says only that the command goes on: it shows when no other one
    /// did for some seconds.
    pub fn show(&mut self, line: &str, working: bool) -> Option<Printed> {
        if working && self.last.elapsed() < QUIET {
            return None;
        }
        self.last = Instant::now();
        match self.reader {
            Reader::Server => Some(Printed { message: false, text: format!("{line}\n") }),
            Reader::Terminal => {
                self.showing = true;
                Some(Printed { message: true, text: format!("\r\x1b[2K{line}") })
            }
            Reader::Nobody => None,
        }
    }

    /// What to write to remove the line from the terminal.
    pub fn clear(&mut self) -> Option<Printed> {
        let showing = std::mem::take(&mut self.showing);
        showing.then(|| Printed { message: true, text: "\r\x1b[2K".to_owned() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_and_a_terminal_get_the_same_lines() {
        let lines = |reader| {
            let mut progress = ProgressLine::new(reader);
            let mut shown = vec![progress.show("one", false), progress.show("soon", true)];
            progress.last -= QUIET;
            shown.push(progress.show("late", true));
            shown.push(progress.show("two", false));
            shown.push(progress.clear());
            let shown = shown.into_iter().flatten();
            shown.map(|Printed { message, text }| (message, text)).collect::<Vec<_>>()
        };
        let of = |message, texts: &[&str]| {
            texts.iter().map(|text| (message, (*text).to_owned())).collect::<Vec<_>>()
        };
        assert_eq!(lines(Reader::Server), of(false, &["one\n", "late\n", "two\n"]));
        let terminal = ["\r\x1b[2Kone", "\r\x1b[2Klate", "\r\x1b[2Ktwo", "\r\x1b[2K"];
        assert_eq!(lines(Reader::Terminal), of(true, &terminal));
        assert_eq!(lines(Reader::Nobody), []);
    }
}
