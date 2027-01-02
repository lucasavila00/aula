//! # What it is
//!
//! The one form of what a program of aula says to a person or to an agent: a problem, the report of many problems, and each number
//! in a message. A problem has the place, the severity, the code, what is wrong and the fix. A number is a count, a length of time,
//! the size of a file or an amount of memory. The programs and the servers of aula use this form, so that the same problem and the
//! same number look the same at each place.
//!
//! # What it refuses
//!
//! - **How a problem is found.** Which problem it is, and its fix, is in the crate that finds it.
//! - **The stack of a JavaScript error.** To read it looks right here, because the result is a problem. But then each program
//!   has code for V8, and only the engine gets such a stack.
//! - **A number that a program reads**, such as a setting, a time in a file of captions or a position in the progress of a download.
//!   The comma of a count would break it.
//! - **The name of a command.** The caller of a report gives the command that shows all the findings.
//!
//! # What it exports
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `Diagnostic` | One problem. The crates `miette` and `codespan` have the same |
//! | `Location`, `CallFrame`, `Severity` | The parts of a problem |
//! | `report` | The text of a list of problems: each file and each fix one time, and a limit for each code if the caller wants one |
//! | `count`, `plural` | A count, and a count with its word: `1,000 files` |
//! | `duration_text` | A length of time: `12.4 s` or `1 h 2 min 3 s` |
//! | `position_text` | A place in a video or in a chapter: `64.5 s` |
//! | `file_size`, `FileSize`, `FileSizeUnit` | The size of a file, rounded up: `2 KB`, `1.2 MB` or `84 MB`. The pages of aula-cloud get the amount, its decimals and the unit, and write them in the language |
//! | `memory`, `Memory` | An amount of memory: `1.3 GB` |
//! | `KILOBYTE`, `MEGABYTE`, `GIGABYTE` | The bytes of each unit: a file has units of 1,000, and memory of 1024 |
//! | `plain` | A text from the code of a project, safe for a terminal |
//! | `causes` | A Rust error and its causes, in one line |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Make a problem from a thrown JavaScript value | `aula-engine` |
//! | The order and the counts of the findings of a check, and their limit | `aula-check` |
//! | The form of `build.json`, which keeps findings | `aula-contract` |

use std::error::Error;
use std::fmt;
use std::iter::successors;

use serde::{Deserialize, Serialize};

mod numbers;
mod related;
pub mod report;

pub use numbers::{
    FileSize, FileSizeUnit, GIGABYTE, KILOBYTE, MEGABYTE, Memory, count, duration_text, file_size,
    memory, plural, position_text,
};

/// `text`, which comes from the code of a project, with each control character escaped (`\u{1b}`): only a newline and a tab
/// stay. A terminal obeys the others.
#[must_use]
pub fn plain(text: &str) -> String {
    let mut shown = String::with_capacity(text.len());
    for char in text.chars() {
        if char.is_control() && !matches!(char, '\n' | '\t') {
            shown.extend(char.escape_debug());
        } else {
            shown.push(char);
        }
    }
    shown
}

/// An error and its causes, in one line.
#[must_use]
pub fn causes(error: &dyn Error) -> String {
    let causes = successors(Some(error), |&error| error.source());
    causes.map(ToString::to_string).collect::<Vec<_>>().join(": ")
}

/// Error or warning. Errors stop a render and fail `check`; warnings are advice.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    /// The chapter, project or command is wrong.
    Error,
    /// A finding that a viewer would see (lint) or a rule of a chapter or a kit (check).
    Warning,
}

impl Severity {
    /// `error` or `warning`.
    fn name(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}

/// A place in a file: `packages/aula/…/chapter.js:42:9`. `col` 0 means the whole line.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
pub struct Location {
    /// The file, relative to the project.
    pub file: String,
    /// The line, from 1.
    pub line: u32,
    /// The column, from 1 (0: not known).
    pub col: u32,
}

impl Location {
    /// A location.
    pub fn new(file: impl Into<String>, line: u32, col: u32) -> Location {
        Location { file: file.into(), line, col }
    }
}

/// `file:line`, as `aula speak` prints the place of a sentence.
impl fmt::Display for Location {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}", self.file, self.line)
    }
}

/// One frame of a JS stack below the primary location: a kit function.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CallFrame {
    /// The function name (may be empty).
    pub function: String,
    /// Where it is.
    pub location: Location,
}

/// One problem: JS errors in chapters and kit files, engine rule violations, `check`, and render
/// and web failures. A report ([`report`]) shows it with its code after the severity, so that a reader can search the docs
/// for it:
///
/// ```text
/// 58:9 error[no-part]: shape.part: no part "lbel"; parts are: label, outline
/// ```
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Diagnostic {
    /// Error or warning.
    pub severity: Severity,
    /// Stable id for tests and for `aula check --json`. Assert on this, never on [`Self::message`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// What is wrong and what is expected, with the allowed values.
    pub message: String,
    /// The primary place: the chapter line for chapter problems.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<Location>,
    /// The number of the chapter that threw it; the intro is 0. `None`: no chapter threw it, or the reader has
    /// the chapter already.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chapter: Option<u32>,
    /// Kit frames between the chapter line and the failure, innermost first.
    pub stack: Vec<CallFrame>,
    /// The fix.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// Other places that matter, with a label each.
    #[serde(with = "related")]
    pub related: Vec<(String, Location)>,
}

impl Diagnostic {
    /// Whether it is an error, and not a warning.
    #[must_use]
    pub fn is_error(&self) -> bool {
        self.severity == Severity::Error
    }

    fn new(severity: Severity, message: impl Into<String>) -> Diagnostic {
        Diagnostic {
            severity,
            code: None,
            message: message.into(),
            location: None,
            chapter: None,
            stack: vec![],
            hint: None,
            related: vec![],
        }
    }

    /// An error.
    pub fn error(message: impl Into<String>) -> Diagnostic {
        Diagnostic::new(Severity::Error, message)
    }

    /// A warning.
    pub fn warning(message: impl Into<String>) -> Diagnostic {
        Diagnostic::new(Severity::Warning, message)
    }

    /// With a stable `code` (kebab-case), for tests and for `aula check --json`.
    pub fn code(mut self, code: impl Into<String>) -> Diagnostic {
        self.code = Some(code.into());
        self
    }

    /// At `location`.
    pub fn at(mut self, location: Location) -> Diagnostic {
        self.location = Some(location);
        self
    }

    /// At `location` when there is one.
    pub fn at_opt(mut self, location: Option<Location>) -> Diagnostic {
        self.location = location;
        self
    }

    /// With a hint.
    pub fn hint(mut self, hint: impl Into<String>) -> Diagnostic {
        self.hint = Some(hint.into());
        self
    }

    /// With a related place.
    pub fn related(mut self, label: impl Into<String>, location: Location) -> Diagnostic {
        self.related.push((label.into(), location));
        self
    }
}
