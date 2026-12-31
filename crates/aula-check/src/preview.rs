//! The last lines of `aula preview`.

use std::collections::HashMap;

use aula_diagnostic::Diagnostic;
use aula_diagnostic::report::{Entry, Printer, Under};
use aula_narration::chapters::CheckedChapters;

use crate::model::{count, order_check, video_findings, word_notes};
use crate::text::count_line;
use crate::types::{ChapterFindings, CheckEnd};

/// The lines at the end of `aula preview` of the video `name`: the errors and the count line when a
/// finding is an error (a chapter stopped it), or `written` (one line for each chapter folder, and the
/// thumbnail) and the count line. `types` has the findings of the types of the command, which are first. `findings` has those that no chapter gives,
/// and `timing` those of the drawing of each chapter.
///
/// # Errors
///
/// The text of a checked chapter is not one of a chapter.
pub fn preview_end(
    local_id: &str,
    types: Vec<Diagnostic>,
    findings: Vec<Diagnostic>,
    checked: CheckedChapters,
    mut timing: HashMap<u32, Vec<Diagnostic>>,
    written: Vec<String>,
) -> serde_json::Result<CheckEnd> {
    let CheckedChapters { chapters, script, timed } = checked;
    let video = video_findings(findings, &script);
    let drawn: Vec<u32> = chapters.iter().map(|one| one.chapter).collect();
    let notes =
        if timed { word_notes(&script.cues, Some(&drawn), &script.unclear) } else { vec![] };
    let notes = notes.len() as u32;
    let mut title_card = ChapterFindings::default();
    let mut others = Vec::new();
    for passes in chapters {
        let index = passes.chapter;
        let (mut own, text) = ChapterFindings::of(passes)?;
        own.timing = timing.remove(&index).unwrap_or_default();
        if index == 0 {
            title_card = own;
        } else {
            others.push((own, text));
        }
    }
    let found = order_check(video, title_card, &others);
    let (errors, warnings) = count(&types);
    let (errors, warnings) = (found.errors + errors, found.warnings + warnings);
    let stopped = errors > 0;
    let count = count_line(local_id, errors, warnings, found.open_moves, notes);
    let mut printer = Printer::default();
    let types: Vec<_> = types.iter().map(Entry::from).collect();
    let mut out = printer.lines(&types, Under::default(), None);
    out.extend(if stopped {
        let errors = found.findings.iter().filter(|d| d.is_error());
        let errors: Vec<_> = errors.map(Entry::from).collect();
        printer.lines(&errors, Under::default(), Some(local_id))
    } else {
        written
    });
    out.push(count);
    Ok(CheckEnd { lines: out, ok: !stopped })
}
