//! The last lines of `aula preview`.

use std::collections::HashSet;

use aula_diagnostic::{Severity, report};
use aula_narration::chapters::CheckedChapters;

use crate::model::{order_check, video_findings, word_notes};
use crate::text::{count_line, finding_entry};
use crate::types::{ChapterFindings, CheckEnd, PreviewCheck, PreviewTiming};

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
///
/// # Errors
///
/// The text of a checked chapter is not one of a chapter.
pub fn preview_end(
    checked: PreviewCheck,
    timing: Vec<PreviewTiming>,
    written: Vec<String>,
    thumbnail: Option<String>,
) -> serde_json::Result<CheckEnd> {
    let PreviewCheck { name, findings, checked } = checked;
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
        let of_drawing = timing.iter().find(|each| each.chapter == index);
        own.timing = of_drawing.map(|each| each.findings.clone()).unwrap_or_default();
        if index == 0 {
            title_card = own;
        } else {
            others.push((own, text));
        }
    }
    let found = order_check(video, title_card, &others);
    let stopped = found.errors > 0;
    let count = count_line(&name, found.errors, found.warnings, found.open_moves, notes);
    let mut out = if stopped {
        let errors = found.findings.iter().filter(|d| matches!(d.severity, Severity::Error));
        let errors: Vec<_> = errors.map(finding_entry).collect();
        report::lines(&errors, Some(&name), &mut HashSet::new())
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
    Ok(CheckEnd { lines: out, ok: !stopped })
}
