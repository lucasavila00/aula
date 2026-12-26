//! The one format in which the aula tools report a problem: the place, the severity and the code,
//! and what is wrong. The report of a command adds the fixes, one time each.
//!
//! It is a separate crate so that every part of aula reports a problem in the same shape. Agents
//! read these reports and act on them, so the format has one home.

use std::error::Error;
use std::fmt;
use std::iter::successors;

use serde::{Deserialize, Serialize};

mod related;
pub mod report;
pub mod thrown;

/// A count and its word: `1 file`, `2 files`.
#[must_use]
pub fn plural(count: usize, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}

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
    pub(crate) fn name(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}

/// A place in a file: `packages/aula/…/chapter.js:42:9`. `col` 0 means the whole line.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
pub struct Location {
    /// The file, relative to the repository.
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

/// `file:line`, as the script prints it.
impl fmt::Display for Location {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}", self.file, self.line)
    }
}

/// One frame of a JS stack below the primary location: a kit function.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Frame {
    /// The function name (may be empty).
    pub function: String,
    /// Where it is.
    pub location: Location,
}

/// One problem: JS errors in chapters and kit files, engine rule violations, `check`, and render
/// and web failures. It prints as one line with the place, the severity, the code (when it has
/// one) and what is wrong. A diagnostic with a code shows it after the severity, as
/// `error[<code>]:`, so that a reader can search the docs for it:
///
/// ```text
/// 58:9 error: shape.part: no part "lbel"; parts are: label, outline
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
    /// The number of the chapter that threw it; the title card is 0. `None`: no chapter threw it, or the reader has
    /// the chapter already.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chapter: Option<u32>,
    /// The source line at the location (filled by the host, which reads the file).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Kit frames between the chapter line and the failure, innermost first.
    pub stack: Vec<Frame>,
    /// The fix.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// Other places that matter, with a label each.
    #[serde(with = "related")]
    pub related: Vec<(String, Location)>,
}

impl Diagnostic {
    fn new(severity: Severity, message: impl Into<String>) -> Diagnostic {
        Diagnostic {
            severity,
            code: None,
            message: message.into(),
            location: None,
            chapter: None,
            source: None,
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

    /// The one-line plain-text form (see the crate documentation). No colours, stable wording.
    pub fn render(&self) -> String {
        let mut out = String::new();
        if let Some(at) = &self.location {
            out.push_str(&at.line.to_string());
            if at.col > 0 {
                out.push(':');
                out.push_str(&at.col.to_string());
            }
            out.push(' ');
        }
        match &self.code {
            Some(code) => {
                out.push_str(&format!("{}[{code}]: {}\n", self.severity.name(), self.message))
            }
            None => out.push_str(&format!("{}: {}\n", self.severity.name(), self.message)),
        }
        out
    }
}

impl fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.render())
    }
}

/// Several diagnostics: the error type of the tools. `?` turns it into the rendered
/// text where a function returns `Result<_, String>`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Problems(pub Vec<Diagnostic>);

impl Problems {
    /// One diagnostic.
    pub(crate) fn one(d: Diagnostic) -> Problems {
        Problems(vec![d])
    }
}

impl fmt::Display for Problems {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text: Vec<String> = self.0.iter().map(Diagnostic::render).collect();
        f.write_str(text.join("\n").trim_end())
    }
}

impl From<Diagnostic> for Problems {
    fn from(d: Diagnostic) -> Problems {
        Problems::one(d)
    }
}

/// A plain message as an error (a missing file, a renderer error).
impl From<String> for Problems {
    fn from(message: String) -> Problems {
        Problems::one(Diagnostic::error(message))
    }
}

impl From<&str> for Problems {
    fn from(message: &str) -> Problems {
        Problems::from(message.to_string())
    }
}

impl From<Problems> for String {
    fn from(p: Problems) -> String {
        p.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_one_line_with_the_place() {
        let mut d = Diagnostic::error("shape.part: no part \"lbel\"")
            .at(Location::new("chapter.js", 58, 9))
            .hint("the parts are label and outline");
        d.source = Some("  c.play(shape.part(\"lbel\"));".into());
        d.stack.push(Frame { function: "part".into(), location: Location::new("kit/b.js", 3, 5) });
        assert_eq!(d.render(), "58:9 error: shape.part: no part \"lbel\"\n");
        assert_eq!(
            d.at(Location::new("chapter.js", 12, 0)).render(),
            "12 error: shape.part: no part \"lbel\"\n"
        );
    }

    #[test]
    fn shows_the_code_after_the_severity() {
        let d = Diagnostic::new(Severity::Warning, "the narration waits 2.1 s for this move")
            .code("narration-waits");
        assert_eq!(
            d.render(),
            "warning[narration-waits]: the narration waits 2.1 s for this move\n"
        );
        let e = Diagnostic::error("show: called before the first say of its paragraph")
            .code("show-before-say");
        assert_eq!(
            e.render(),
            "error[show-before-say]: show: called before the first say of its paragraph\n"
        );
    }
}
