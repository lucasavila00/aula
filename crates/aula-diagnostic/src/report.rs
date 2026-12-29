//! The text of findings as the commands print it: the findings of a file under one line with its path, and each fix one
//! time.

use std::collections::HashSet;

use crate::{Diagnostic, Location, plain};

/// One finding of a report.
pub struct Entry {
    /// The file that has it.
    pub file: Option<String>,
    /// Its place in the file: `line:col`, or `line`.
    pub prefix: String,
    /// The severity, the code and what is wrong.
    pub text: String,
    /// The code. A report can have a limit for each code.
    pub code: Option<String>,
    /// The fix.
    pub fix: Option<String>,
}

/// The prefix of a location: `line:col`, or `line` without a column.
#[must_use]
pub fn location_prefix(at: &Location) -> String {
    if at.col > 0 { format!("{}:{}", at.line, at.col) } else { at.line.to_string() }
}

impl From<&Diagnostic> for Entry {
    fn from(d: &Diagnostic) -> Self {
        let location = d.location.as_ref();
        let severity = d.severity.name();
        let text = match &d.code {
            Some(code) => format!("{severity}[{code}]: {}", d.message),
            None => format!("{severity}: {}", d.message),
        };
        Self {
            file: location.map(|l| l.file.clone()).filter(|file| !file.is_empty()),
            prefix: location.map(location_prefix).unwrap_or_default(),
            text,
            code: d.code.clone(),
            fix: d.hint.clone(),
        }
    }
}

/// A finding with its prefix, and with the indent of a file block when it has a file. Each next line of its text
/// starts at the column of its first line. The text can come from the code of a project: it is `plain`.
#[must_use]
pub fn finding_line(file: Option<&str>, prefix: &str, text: &str) -> String {
    let text = plain(text);
    let body = if prefix.is_empty() { text.clone() } else { format!("{prefix} {text}") };
    let base = if file.is_some() { 2 } else { 0 };
    let column = base + body.chars().count() - text.chars().count();
    let body = body.replace('\n', &format!("\n{}", " ".repeat(column)));
    format!("{}{body}", " ".repeat(base))
}

/// The lines of `entries`: findings of a file under one line with its path, a fix once below the
/// first finding that has it. With `local_id`, at most 5 lines of each code of that video, and one line with the rest.
/// The fixes already printed are in `seen_fixes`.
pub fn lines(
    entries: &[Entry],
    local_id: Option<&str>,
    seen_fixes: &mut HashSet<String>,
) -> Vec<String> {
    let capped = local_id.is_some();
    let mut totals: Vec<(String, usize)> = Vec::new();
    if capped {
        for e in entries {
            if let Some(code) = e.code.as_deref() {
                if let Some((_, count)) = totals.iter_mut().find(|(each, _)| each == code) {
                    *count += 1;
                } else {
                    totals.push((code.to_string(), 1));
                }
            }
        }
    }
    let mut seen_count: Vec<(String, usize)> = Vec::new();
    let mut printable = Vec::with_capacity(entries.len());
    for e in entries {
        if capped && let Some(code) = e.code.as_deref() {
            let count = match seen_count.iter_mut().find(|(each, _)| each == code) {
                Some((_, count)) => {
                    *count += 1;
                    *count
                }
                None => {
                    seen_count.push((code.to_string(), 1));
                    1
                }
            };
            printable.push(count <= 5);
        } else {
            printable.push(true);
        }
    }
    let mut groups: Vec<(Option<String>, Vec<usize>)> = Vec::new();
    for (index, e) in entries.iter().enumerate().filter(|(index, _)| printable[*index]) {
        match groups.iter().position(|(file, _)| file.as_deref() == e.file.as_deref()) {
            Some(at) => groups[at].1.push(index),
            None => groups.push((e.file.clone(), vec![index])),
        }
    }
    let mut out = Vec::new();
    for (file, indexes) in groups {
        if let Some(file) = &file {
            out.push(plain(file));
        }
        for index in indexes {
            let e = &entries[index];
            out.push(finding_line(file.as_deref(), &e.prefix, &e.text));
            if let Some(fix) = &e.fix
                && seen_fixes.insert(fix.clone())
            {
                let base = if file.is_some() { 2 } else { 0 };
                let extra = e.prefix.chars().count() + usize::from(!e.prefix.is_empty());
                out.push(format!("{}fix: {}", " ".repeat(base + extra), plain(fix)));
            }
        }
    }
    if let Some(local_id) = local_id {
        for (code, total) in totals {
            if total > 5 {
                out.push(format!(
                    "… {} more {code}: aula check --video {local_id} --json gives all",
                    total - 5
                ));
            }
        }
    }
    out
}

/// The lines of `diagnostics` as an error that stops a command: each finding, and each fix one time.
#[must_use]
pub fn error_lines(diagnostics: &[Diagnostic]) -> Vec<String> {
    let entries: Vec<Entry> = diagnostics.iter().map(Entry::from).collect();
    lines(&entries, None, &mut HashSet::new())
}

/// The text of the [`error_lines`] of `diagnostics`.
#[must_use]
pub fn text(diagnostics: &[Diagnostic]) -> String {
    error_lines(diagnostics).iter().map(|line| format!("{line}\n")).collect()
}
