//! The last lines of `aula preview`.

use std::collections::{HashMap, HashSet};

use aula_diagnostic::{Diagnostic, Severity, report};
use aula_narration::chapters::CheckedChapters;

use crate::model::{order_check, video_findings, word_notes};
use crate::text::{count_line, finding_entry};
use crate::types::{ChapterFindings, CheckEnd};

/// The lines at the end of `aula preview` of the video `name`: the errors and the count line when a
/// finding is an error (a chapter stopped it), or `written` (one line for each chapter folder, and the
/// thumbnail) and the count line when a count is not 0. `findings` has those that no chapter gives, and
/// `timing` those of the drawing of each chapter.
///
/// # Errors
///
/// The text of a checked chapter is not one of a chapter.
pub fn preview_end(
    name: &str,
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
    let stopped = found.errors > 0;
    let count = count_line(name, found.errors, found.warnings, found.open_moves, notes);
    let mut out = if stopped {
        let errors = found.findings.iter().filter(|d| matches!(d.severity, Severity::Error));
        let errors: Vec<_> = errors.map(finding_entry).collect();
        report::lines(&errors, Some(name), &mut HashSet::new())
    } else {
        written
    };
    if stopped || found.warnings > 0 || found.open_moves > 0 || notes > 0 {
        out.push(count);
    }
    Ok(CheckEnd { lines: out, ok: !stopped })
}
