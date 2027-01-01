//! The text of findings as the commands print it: the findings of a file under one line with its path, and each fix one
//! time.

use std::collections::HashSet;

use crate::{Diagnostic, plain};

/// One finding of a report.
pub struct ReportEntry {
    /// The file that has it.
    pub file: Option<String>,
    /// Its line in the file: 0 with no place.
    pub line: u32,
    /// Its column: 0 when it is not known.
    pub col: u32,
    /// The severity, the code and what is wrong.
    pub text: String,
    /// The code. A report can have a limit for each code.
    pub code: Option<String>,
    /// The fix.
    pub fix: Option<String>,
}

impl From<&Diagnostic> for ReportEntry {
    fn from(d: &Diagnostic) -> Self {
        let location = d.location.as_ref();
        let severity = d.severity.name();
        let text = match &d.code {
            Some(code) => format!("{severity}[{code}]: {}", d.message),
            None => format!("{severity}: {}", d.message),
        };
        Self {
            file: location.map(|l| l.file.clone()).filter(|file| !file.is_empty()),
            line: location.map_or(0, |l| l.line),
            col: location.map_or(0, |l| l.col),
            text,
            code: d.code.clone(),
            fix: d.hint.clone(),
        }
    }
}

/// The line that the findings are below: they do not repeat what it says.
#[derive(Clone, Copy, Default)]
pub struct Under<'a> {
    /// The column of the findings.
    pub indent: usize,
    /// The file that it names.
    pub file: Option<&'a str>,
    /// The line of `file` that it shows.
    pub line: Option<u32>,
}

/// The most findings of one code that a report shows, and where the rest are.
#[derive(Clone, Copy)]
pub struct Limit<'a> {
    /// The most findings of one code.
    pub of_a_code: usize,
    /// The command that gives all the findings.
    pub all: &'a str,
}

/// Prints all the findings of the output of a command: each fix one time.
#[derive(Default)]
pub struct Printer {
    seen_fixes: HashSet<String>,
}

impl Printer {
    /// The lines of `entries`: the findings of a file below one line with its path, unless `under` names it. With `limit`,
    /// at most its number of findings of each code, and for each code with more, one line with the number of the others.
    pub fn lines(
        &mut self,
        entries: &[ReportEntry],
        under: Under<'_>,
        limit: Option<Limit<'_>>,
    ) -> Vec<String> {
        // The number of findings of each code, in the order of their first one.
        let mut totals: Vec<(&str, usize)> = Vec::new();
        let mut groups: Vec<(Option<&str>, Vec<&ReportEntry>)> = Vec::new();
        for entry in entries {
            if let (Some(limit), Some(code)) = (limit, entry.code.as_deref()) {
                let at = totals.iter().position(|(each, _)| *each == code).unwrap_or_else(|| {
                    totals.push((code, 0));
                    totals.len() - 1
                });
                totals[at].1 += 1;
                if totals[at].1 > limit.of_a_code {
                    continue;
                }
            }
            let file = entry.file.as_deref();
            match groups.iter_mut().find(|(each, _)| *each == file) {
                Some((_, group)) => group.push(entry),
                None => groups.push((file, vec![entry])),
            }
        }
        let mut out = Vec::new();
        for (file, group) in groups {
            let named = file.is_some() && file == under.file;
            let mut indent = under.indent;
            if let Some(file) = file.filter(|_| !named) {
                out.push(format!("{}{}", " ".repeat(indent), plain(file)));
                indent += 2;
            }
            for ReportEntry { line, col, text, fix, .. } in group {
                let place = match (line, col) {
                    (0, _) => String::new(),
                    (line, _) if named && under.line == Some(*line) => String::new(),
                    (line, 0) => format!("{line} "),
                    (line, col) => format!("{line}:{col} "),
                };
                out.push(hanging(indent, &place, text));
                if let Some(fix) = fix
                    && self.seen_fixes.insert(fix.clone())
                {
                    out.push(hanging(indent + place.len(), "fix: ", fix));
                }
            }
        }
        if let Some(Limit { of_a_code, all }) = limit {
            let more = totals.into_iter().filter(|(_, total)| *total > of_a_code);
            out.extend(more.map(|(code, total)| {
                format!("… {} more {code}: {all} gives all", total - of_a_code)
            }));
        }
        out
    }
}

/// `text` after `head`, at the column `indent`. Each next line of `text` starts below its first line. The text can come from
/// the code of a project: it is `plain`.
fn hanging(indent: usize, head: &str, text: &str) -> String {
    let next = format!("\n{}", " ".repeat(indent + head.len()));
    format!("{}{head}{}", " ".repeat(indent), plain(text).replace('\n', &next))
}

/// The text of `diagnostics` as errors that stop a command: each finding, and each fix one time.
#[must_use]
pub fn text(diagnostics: &[Diagnostic]) -> String {
    let entries: Vec<ReportEntry> = diagnostics.iter().map(ReportEntry::from).collect();
    let lines = Printer::default().lines(&entries, Under::default(), None);
    lines.iter().map(|line| format!("{line}\n")).collect()
}
