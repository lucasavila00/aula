//! The one diagnostic format of the lonim tools.
//!
//! Every problem that a tool reports is a [`Diagnostic`]: JS errors in chapters and kit
//! files, engine rule violations, `check`, `lint`, `validate`, and build and web
//! failures. Agents read them, so each one is plain text: the severity, what is wrong,
//! the place, the source line with a caret, and the fix:
//!
//! ```text
//! error: shape.part: no part "lbel"; parts are: label, outline
//!   --> videos/shapes/a-chapter.ts:58:9
//!    |
//! 58 |   s.play(m.FadeIn(shape.part("lbel")));
//!    |                         ^
//!    = in part (kit/shape.ts:21:13)
//!    = hint: did you mean "label"?
//! ```

use std::fmt;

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
    pub(crate) fn name(self) -> &'static str {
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
    pub(crate) fn full(&self) -> String {
        if self.col > 0 {
            format!("{}:{}:{}", self.file, self.line, self.col)
        } else {
            format!("{}:{}", self.file, self.line)
        }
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
    /// What is wrong and what is expected, with the allowed values.
    pub message: String,
    /// The primary place: the chapter line for chapter problems.
    pub location: Option<Location>,
    /// The source line at the location (filled by [`Diagnostic::with_source`]).
    pub source: Option<String>,
    /// Kit frames between the chapter line and the failure, innermost first.
    pub stack: Vec<Frame>,
    /// The fix, or the near match of a misspelled name.
    pub hint: Option<String>,
    /// Other places that matter, with a label each.
    pub related: Vec<(String, Location)>,
}

impl Diagnostic {
    fn new(severity: Severity, message: impl Into<String>) -> Diagnostic {
        Diagnostic {
            severity,
            message: message.into(),
            location: None,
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

    /// The plain-text form (see the crate documentation). No colours, stable wording.
    pub fn render(&self) -> String {
        let mut out = format!("{}: {}\n", self.severity.name(), self.message);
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

/// A plain message as an error (a missing file, an ffmpeg error).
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

/// The edit distance of two names (insertions, deletions, substitutions, swaps).
fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut d = vec![vec![0usize; b.len() + 1]; a.len() + 1];
    for (i, row) in d.iter_mut().enumerate() {
        row[0] = i;
    }
    for (j, cell) in d[0].iter_mut().enumerate() {
        *cell = j;
    }
    for i in 1..=a.len() {
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            d[i][j] = (d[i - 1][j] + 1).min(d[i][j - 1] + 1).min(d[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                d[i][j] = d[i][j].min(d[i - 2][j - 2] + 1);
            }
        }
    }
    d[a.len()][b.len()]
}

/// The allowed name nearest to `got`, if it is close enough to be a misspelling (the
/// first of equal ones, in the order given).
pub fn near<'a>(got: &str, allowed: impl IntoIterator<Item = &'a str>) -> Option<&'a str> {
    let limit = (got.chars().count() / 3).clamp(1, 3);
    let lower = got.to_lowercase();
    let mut best: Option<(usize, &str)> = None;
    for name in allowed {
        let d = if name.to_lowercase() == lower { 0 } else { distance(got, name) };
        let close = d <= limit || (got.len() >= 3 && name.contains(got));
        if close && best.is_none_or(|(b, _)| d < b) {
            best = Some((d, name));
        }
    }
    best.map(|(_, n)| n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_plain_text_with_a_caret() {
        let mut d = Diagnostic::error("shape.part: no part \"lbel\"")
            .at(Location::new("chapter.js", 58, 9))
            .hint("did you mean \"label\"?");
        d.source = Some("  c.play(shape.part(\"lbel\"));".into());
        d.stack.push(Frame { function: "part".into(), location: Location::new("kit/b.js", 3, 5) });
        assert_eq!(
            d.render(),
            "error: shape.part: no part \"lbel\"\n  \
             --> chapter.js:58:9\n   |\n58 |   c.play(shape.part(\"lbel\"));\n   |         ^\n   \
             = in part (kit/b.js:3:5)\n   = hint: did you mean \"label\"?\n"
        );
    }

    #[test]
    fn near_matches() {
        assert_eq!(near("lbel", ["label", "outline", "arrow"]), Some("label"));
        assert_eq!(near("fade_inn", ["fade_in", "fade_out"]), Some("fade_in"));
        assert_eq!(near("zzz", ["label", "outline"]), None);
    }
}
