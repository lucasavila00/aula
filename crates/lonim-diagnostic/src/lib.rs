//! The one diagnostic format of the lonim tools.
//!
//! Every problem that a tool reports is a [`Diagnostic`]: JS errors in chapters and kit
//! files, engine rule violations, `check`, `lint`, `validate`, and build and web
//! failures. Agents read them, so each one is plain text with a stable code, the place,
//! the source line with a caret, what is wrong and what is expected:
//!
//! ```text
//! error[E-KIT-UNKNOWN-THING]: BalanceSheet.block: no block "lons"; blocks are: loans, cash, deposits
//!   --> packages/example-videos/projects/bank/a-bank.ts:58:9
//!    |
//! 58 |   c.play(reveal(sheet.block("lons")));
//!    |                 ^
//!    = in block (packages/lonim/kit/balance_sheet.js:212:13)
//!    = hint: the blocks are loans, cash and deposits
//! ```
//!
//! [`Diagnostic::json`] gives the same fields for `--json`. A rule in engine code that
//! must stop the chapter calls [`fail`]: it panics with the diagnostic as the payload, and
//! the runner turns the payload back into the diagnostic ([`from_panic`]).

use std::fmt;
use std::path::Path;

use serde_json::{Value, json};

/// Error or warning. Errors stop a build and fail `validate`; warnings are lint
/// findings that block review.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    /// The chapter, project or command is wrong.
    Error,
    /// A finding that a viewer would see (lint) or a rule of GUIDE.md (check).
    Warning,
}

impl Severity {
    /// `error` or `warning`.
    pub fn name(self) -> &'static str {
        match self {
            Severity::Error => "error",
            Severity::Warning => "warning",
        }
    }
}

/// A place in a file: `packages/lonim/…/chapter.js:42:9`. `col` 0 means the whole line.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct Location {
    /// The file, relative to the repository root.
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

    /// `file:line:col` (or `file:line` without a column).
    pub fn full(&self) -> String {
        if self.col > 0 {
            format!("{}:{}:{}", self.file, self.line, self.col)
        } else {
            format!("{}:{}", self.file, self.line)
        }
    }

    fn json(&self) -> Value {
        json!({ "file": self.file, "line": self.line, "column": self.col })
    }
}

/// `file:line`, as the script and storyboard views print it.
impl fmt::Display for Location {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}", self.file, self.line)
    }
}

/// One frame of a JS stack below the primary location: a kit function.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Frame {
    /// The function name (may be empty).
    pub function: String,
    /// Where it is.
    pub location: Location,
}

/// One problem. See the crate documentation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Diagnostic {
    /// Error or warning.
    pub severity: Severity,
    /// A stable code: `E-<AREA>-<WHAT>` or `W-<AREA>-<WHAT>`.
    pub code: String,
    /// What is wrong and what is expected, with the allowed values.
    pub message: String,
    /// The primary place: the chapter line for chapter problems.
    pub location: Option<Location>,
    /// The source line at the location (filled by [`Diagnostic::with_source`]).
    pub source: Option<String>,
    /// Kit frames between the chapter line and the failure, innermost first.
    pub stack: Vec<Frame>,
    /// The fix.
    pub hint: Option<String>,
    /// Other places that matter, with a label each.
    pub related: Vec<(String, Location)>,
}

impl Diagnostic {
    fn new(severity: Severity, code: &str, message: impl Into<String>) -> Diagnostic {
        Diagnostic {
            severity,
            code: code.to_string(),
            message: message.into(),
            location: None,
            source: None,
            stack: vec![],
            hint: None,
            related: vec![],
        }
    }

    /// An error with `code`.
    pub fn error(code: &str, message: impl Into<String>) -> Diagnostic {
        Diagnostic::new(Severity::Error, code, message)
    }

    /// A warning with `code`.
    pub fn warning(code: &str, message: impl Into<String>) -> Diagnostic {
        Diagnostic::new(Severity::Warning, code, message)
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

    /// True for an error.
    pub fn is_error(&self) -> bool {
        self.severity == Severity::Error
    }

    /// Fills [`Diagnostic::source`] from the file under `root` (the repository root), if
    /// it is not set and the file and line exist.
    pub fn with_source(mut self, root: &Path) -> Diagnostic {
        if self.source.is_none()
            && let Some(at) = &self.location
            && let Ok(text) = std::fs::read_to_string(root.join(&at.file))
        {
            self.source = text.lines().nth(at.line.saturating_sub(1) as usize).map(str::to_string);
        }
        self
    }

    /// The plain-text form (see the crate documentation). No colours, stable wording.
    pub fn render(&self) -> String {
        let mut out = format!("{}[{}]: {}\n", self.severity.name(), self.code, self.message);
        let gutter = self.location.as_ref().map_or(1, |l| l.line.to_string().len());
        let pad = " ".repeat(gutter);
        if let Some(at) = &self.location {
            out.push_str(&format!("{pad}--> {}\n", at.full()));
            if let Some(source) = &self.source {
                out.push_str(&format!("{pad} |\n{} | {source}\n", at.line));
                if at.col > 0 {
                    // Tabs keep their width so the caret lines up.
                    let lead: String = source
                        .chars()
                        .take(at.col as usize - 1)
                        .map(|c| if c == '\t' { '\t' } else { ' ' })
                        .collect();
                    out.push_str(&format!("{pad} | {lead}^\n"));
                }
            }
        }
        for frame in &self.stack {
            let name = if frame.function.is_empty() { "<anonymous>" } else { &frame.function };
            out.push_str(&format!("{pad} = in {name} ({})\n", frame.location.full()));
        }
        for (label, at) in &self.related {
            out.push_str(&format!("{pad} = {label}: {}\n", at.full()));
        }
        if let Some(hint) = &self.hint {
            out.push_str(&format!("{pad} = hint: {hint}\n"));
        }
        out
    }

    /// The `--json` form: the same fields.
    pub fn json(&self) -> Value {
        json!({
            "severity": self.severity.name(),
            "code": self.code,
            "message": self.message,
            "location": self.location.as_ref().map(Location::json),
            "source": self.source,
            "stack": self.stack.iter().map(|f| json!({
                "function": f.function,
                "location": f.location.json(),
            })).collect::<Vec<_>>(),
            "hint": self.hint,
            "related": self.related.iter().map(|(label, at)| json!({
                "label": label,
                "location": at.json(),
            })).collect::<Vec<_>>(),
        })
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
pub struct Problems(pub Vec<Diagnostic>);

impl Problems {
    /// One diagnostic.
    pub fn one(d: Diagnostic) -> Problems {
        Problems(vec![d])
    }

    /// Fills the source lines from the files under `root`.
    pub fn with_source(self, root: &Path) -> Problems {
        Problems(self.0.into_iter().map(|d| d.with_source(root)).collect())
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

/// A tool failure that has no code of its own (a missing file, an ffmpeg error).
impl From<String> for Problems {
    fn from(message: String) -> Problems {
        Problems::one(Diagnostic::error("E-TOOL", message))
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

/// A plain message as an error diagnostic with `code`.
pub fn plain(code: &str) -> impl Fn(String) -> Problems + '_ {
    move |message| Problems::one(Diagnostic::error(code, message))
}

/// Stops the running chapter with `diagnostic` (a panic with it as the payload; the
/// runner turns it back into the diagnostic with [`from_panic`]).
pub fn fail(diagnostic: Diagnostic) -> ! {
    std::panic::panic_any(diagnostic)
}

/// The diagnostic of a panic payload: a [`fail`] payload as it is, any other panic as
/// `E-ENGINE-PANIC` with its message (an engine bug: report it).
pub fn from_panic(payload: &(dyn std::any::Any + Send)) -> Diagnostic {
    if let Some(d) = payload.downcast_ref::<Diagnostic>() {
        return d.clone();
    }
    let message = payload
        .downcast_ref::<String>()
        .cloned()
        .or_else(|| payload.downcast_ref::<&str>().map(|s| s.to_string()))
        .unwrap_or_else(|| "the engine panicked".into());
    Diagnostic::error("E-ENGINE-PANIC", message)
        .hint("an engine bug, not a chapter error: report it with the chapter line")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_plain_text_with_a_caret() {
        let mut d =
            Diagnostic::error("E-KIT-UNKNOWN-THING", "BalanceSheet.block: no block \"lons\"")
                .at(Location::new("chapter.js", 58, 9))
                .hint("the blocks are loans, cash and deposits");
        d.source = Some("  c.play(sheet.block(\"lons\"));".into());
        d.stack.push(Frame { function: "block".into(), location: Location::new("kit/b.js", 3, 5) });
        assert_eq!(
            d.render(),
            "error[E-KIT-UNKNOWN-THING]: BalanceSheet.block: no block \"lons\"\n  \
             --> chapter.js:58:9\n   |\n58 |   c.play(sheet.block(\"lons\"));\n   |         ^\n   \
             = in block (kit/b.js:3:5)\n   = hint: the blocks are loans, cash and deposits\n"
        );
        assert_eq!(d.json()["location"]["column"], 9);
    }
}
