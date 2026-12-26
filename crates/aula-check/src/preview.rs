//! The last lines of `aula preview`.

use std::collections::HashSet;

use aula_diagnostic::{Diagnostic, Severity, report};

use crate::model::order_check;
use crate::text::{count_line, finding_entry};
use crate::types::{CheckEnd, PreviewCheck, PreviewTiming};

/// One chapter folder of the written sheets: its folder, and for each category
/// (`stills`, `motion`) its sheet files in order.
struct FolderSheets {
    folder: String,
    categories: Vec<(String, Vec<String>)>,
}

/// The line of `folder` and its categories, with a range for more than one sheet:
/// `<folder>: stills/sheet-00..02.png, motion/sheet-00..10.png`.
fn folder_line(group: &FolderSheets) -> String {
    let entries: Vec<String> = group
        .categories
        .iter()
        .map(|(category, files)| {
            if files.len() == 1 {
                return format!("{category}/{}", files.first().map_or("", String::as_str));
            }
            let numbers: Vec<u32> = files
                .iter()
                .filter_map(|file| {
                    file.strip_prefix("sheet-")
                        .and_then(|name| name.strip_suffix(".png"))
                        .and_then(|number| number.parse().ok())
                })
                .collect();
            if numbers.len() == files.len() && !numbers.is_empty() {
                let first = numbers.first().copied().unwrap_or(0);
                let last = numbers.last().copied().unwrap_or(first);
                format!("{category}/sheet-{first:02}..{last:02}.png")
            } else {
                let names: Vec<String> =
                    files.iter().map(|file| format!("{category}/{file}")).collect();
                names.join(", ")
            }
        })
        .collect();
    format!("{}: {}", group.folder, entries.join(", "))
}

/// The written sheet paths grouped by chapter folder and category, in order.
fn written_lines(written: &[String]) -> Vec<String> {
    let mut groups: Vec<FolderSheets> = Vec::new();
    let mut other: Vec<String> = Vec::new();
    for path in written {
        let mut parts = path.rsplitn(3, '/');
        let (Some(file), Some(category), Some(folder)) = (parts.next(), parts.next(), parts.next())
        else {
            other.push(path.clone());
            continue;
        };
        let group = match groups.iter_mut().find(|group| group.folder == folder) {
            Some(group) => group,
            None => {
                groups.push(FolderSheets { folder: folder.to_string(), categories: vec![] });
                groups.last_mut().unwrap_or_else(|| unreachable!())
            }
        };
        match group.categories.iter_mut().find(|(name, _)| name == category) {
            Some((_, files)) => files.push(file.to_string()),
            None => group.categories.push((category.to_string(), vec![file.to_string()])),
        }
    }
    let mut out: Vec<String> = groups.iter().map(folder_line).collect();
    out.extend(other);
    out
}

/// The lines at the end of `aula preview`: the errors and the count line when a
/// finding is an error (a chapter stopped it), or one line for each chapter folder, the
/// thumbnail, and the count line when a count is not 0.
#[must_use]
pub fn preview_end(
    checked: PreviewCheck,
    timing: Vec<PreviewTiming>,
    written: Vec<String>,
    thumbnail: Option<String>,
    notes: u32,
) -> CheckEnd {
    let timing_for = |chapter: u32| -> Vec<Diagnostic> {
        timing
            .iter()
            .find(|each| each.chapter == chapter)
            .map(|each| each.findings.clone())
            .unwrap_or_default()
    };
    let mut checked_chapters = checked.chapters;
    checked_chapters.sort_by_key(|each| each.index);
    let title_card = checked_chapters
        .iter()
        .position(|each| each.index == 0)
        .map(|at| checked_chapters.remove(at).chapter.findings)
        .unwrap_or_default();
    let mut title_card = title_card;
    title_card.timing = timing_for(0);
    let chapters = checked_chapters
        .into_iter()
        .filter(|each| each.index > 0)
        .map(|each| {
            let mut chapter = each.chapter;
            chapter.findings.timing = timing_for(each.index);
            chapter
        })
        .collect();
    let found = order_check(checked.video, title_card, chapters);
    let stopped = found.errors > 0;
    let count = count_line(&checked.name, found.errors, found.warnings, found.open_moves, notes);
    let mut out = if stopped {
        let errors = found.findings.iter().filter(|d| matches!(d.severity, Severity::Error));
        let errors: Vec<_> = errors.map(finding_entry).collect();
        report::lines(&errors, Some(&checked.name), &mut HashSet::new())
    } else {
        let mut out = written_lines(&written);
        if let Some(thumbnail) = thumbnail {
            out.push(thumbnail);
        }
        out
    };
    if stopped || found.warnings > 0 || found.open_moves > 0 || notes > 0 {
        out.push(count);
    }
    CheckEnd { lines: out, ok: !stopped }
}
