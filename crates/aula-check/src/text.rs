//! The texts of a check: the lines of `aula check`, and the view of `aula timeline`.

use std::collections::HashSet;

use aula_contract::ItemKind;
use aula_diagnostic::report::{self, Entry, finding_line, location_prefix};
use aula_diagnostic::{Diagnostic, Location, plural};
use aula_narration::unclear::UnclearKind;
use aula_stage::numbers::duration_text;

use crate::model::{count, findings, notes};
use crate::types::{
    ChapterCheck, CheckedItem, CheckedVideo, Pace, PaceStretch, VideoLength, WordNote,
};

/// The fix of a note.
fn note_fix(note: &WordNote) -> String {
    match note.kind {
        UnclearKind::Ambiguous => {
            "give the word its reading with pronounce or in the video lexicon".to_string()
        }
        UnclearKind::Unknown | UnclearKind::Unsure => {
            "give its sounds in IPA: { ipa: \"…\" }, with pronounce or in the video lexicon"
                .to_string()
        }
        UnclearKind::Unread => {
            let word = serde_json::json!(note.word);
            format!("write the words, or ${{pronounce({word}, {{ ipa: \"<its sounds>\" }})}}")
        }
    }
}

/// The last line of `timeline` and `preview`: the counts of the video, with its open moves.
pub(crate) fn count_line(
    local_id: &str,
    errors: u32,
    warnings: u32,
    open_moves: u32,
    notes: u32,
) -> String {
    format!(
        "{local_id}: {}, {}, {}, {}",
        plural(errors as usize, "error", "errors"),
        plural(warnings as usize, "warning", "warnings"),
        plural(open_moves as usize, "open move", "open moves"),
        plural(notes as usize, "note", "notes"),
    )
}

/// The counts of `check`, whose errors have the open moves: `1 error, 2 warnings, 3 notes`.
fn counts(errors: u32, warnings: u32, notes: u32) -> String {
    format!(
        "{}, {}, {}",
        plural(errors as usize, "error", "errors"),
        plural(warnings as usize, "warning", "warnings"),
        plural(notes as usize, "note", "notes"),
    )
}

/// The code of a note: its kind.
fn note_kind_name(kind: UnclearKind) -> &'static str {
    match kind {
        UnclearKind::Ambiguous => "ambiguous",
        UnclearKind::Unknown => "unknown",
        UnclearKind::Unsure => "unsure",
        UnclearKind::Unread => "unread",
    }
}

/// The message of a note: the word and why its reading is not clear.
fn note_message(note: &WordNote) -> String {
    let r = note.reading.as_deref().unwrap_or_default();
    let why = match note.kind {
        UnclearKind::Ambiguous => {
            format!("the context decides its reading, and the lexicon says \"{r}\"")
        }
        UnclearKind::Unread if r.is_empty() => {
            "no rule reads this number or sign, and the voice says nothing for it".to_string()
        }
        UnclearKind::Unread => {
            format!("no rule reads this number or sign, and the voice says \"{r}\"")
        }
        UnclearKind::Unknown => "aula does not know it, and guesses how it sounds".to_string(),
        UnclearKind::Unsure => "aula is not sure how it sounds here".to_string(),
    };
    format!("{:?}: {why}", note.word)
}

/// The line of a note as a finding of the severity `note`.
fn note_text(note: &WordNote) -> String {
    format!("note[{}]: {}", note_kind_name(note.kind), note_message(note))
}

/// The indent of a finding or a note under its item: the column of the text of the items.
const UNDER: &str = "              ";

/// The entry of a note.
fn note_entry(note: &WordNote) -> Entry {
    let place = note.place.as_ref();
    let file = place.map(|at| at.file.clone());
    let prefix = place.map(|at| at.line.to_string()).unwrap_or_default();
    let kind = note_kind_name(note.kind);
    Entry {
        file,
        prefix,
        text: note_text(note),
        code: Some(kind.to_string()),
        fix: Some(note_fix(note)),
    }
}

/// The entries of a checked video: its findings, then its notes.
fn video_entries(v: &CheckedVideo) -> Vec<Entry> {
    let findings = findings(v);
    let mut entries: Vec<Entry> = findings.iter().map(Entry::from).collect();
    entries.extend(notes(v).into_iter().map(note_entry));
    entries
}

/// The lines of the report of a check run of `videos` (the checked videos, in order) and the
/// findings of the playlist checks. The findings of the types, `types`, are first. A clean video prints no line, and the last count line gives the
/// totals of the project `label` with the videos `local_ids`. A run that is not clean ends with one `next:` line, unless
/// it is the report of `aula build`.
pub(crate) fn check_report(
    label: &str,
    local_ids: &[String],
    types: &[Diagnostic],
    videos: &[CheckedVideo],
    playlist: &[Diagnostic],
    site: bool,
) -> Vec<String> {
    let mut seen_fixes = HashSet::new();
    let of_no_video = |findings: &[Diagnostic], seen_fixes: &mut HashSet<String>| {
        report::lines(&findings.iter().map(Entry::from).collect::<Vec<_>>(), None, seen_fixes)
    };
    let mut lines = of_no_video(types, &mut seen_fixes);
    let (mut errors, mut warnings) = count(&[types, playlist].concat());
    let mut notes_count = 0u32;
    let mut first_non_clean: Option<&str> = None;
    let mut first_wrong: Option<&str> = None;
    for v in videos {
        let count = notes(v).len() as u32;
        if v.errors == 0 && v.warnings == 0 && count == 0 {
            continue;
        }
        errors += v.errors;
        warnings += v.warnings;
        notes_count += count;
        first_non_clean.get_or_insert(&v.local_id);
        if v.errors > 0 {
            first_wrong.get_or_insert(&v.local_id);
        }
        lines.extend(report::lines(&video_entries(v), Some(&v.local_id), &mut seen_fixes));
        lines.push(format!("{}: {}", v.local_id, counts(v.errors, v.warnings, count)));
    }
    lines.extend(of_no_video(playlist, &mut seen_fixes));
    let counts = counts(errors, warnings, notes_count);
    lines.push(format!("{label}: {}, {counts}", plural(local_ids.len(), "video", "videos")));
    if !site && (first_non_clean.is_some() || !types.is_empty() || !playlist.is_empty()) {
        let first = first_non_clean.or(local_ids.first().map(String::as_str)).unwrap_or(label);
        lines.push(match first_wrong.or((local_ids.len() == 1).then_some(first)) {
            _ if errors == 0 => format!("next: aula timeline --video {first}"),
            Some(id) => {
                format!("next: fix the first error of each file, then run aula check --video {id}")
            }
            // No video has the errors of the project.
            None => "next: fix the first error of each file, then run aula check".to_owned(),
        });
    }
    lines
}

/// Adds a fix line below a timeline finding, aligned to the text after its `prefix`, when that
/// fix text was not printed yet.
fn add_fix(
    out: &mut Vec<String>,
    prefix: &str,
    fix: Option<&str>,
    seen_fixes: &mut HashSet<String>,
) {
    if let Some(fix) = fix
        && seen_fixes.insert(fix.to_string())
    {
        let extra = prefix.chars().count() + usize::from(!prefix.is_empty());
        out.push(format!("{UNDER}{}fix: {fix}", " ".repeat(extra)));
    }
}

/// The findings and the notes under an item (`item_line`), a chapter or the video.
fn under(
    findings: &[Diagnostic],
    notes: &[WordNote],
    item_line: Option<u32>,
    seen_fixes: &mut HashSet<String>,
) -> Vec<String> {
    let mut out = Vec::new();
    for d in findings {
        let prefix = match d.location.as_ref() {
            Some(at) if Some(at.line) != item_line => location_prefix(at),
            _ => String::new(),
        };
        let line = finding_line(None, &prefix, &Entry::from(d).text);
        out.push(format!("{UNDER}{line}"));
        add_fix(&mut out, &prefix, d.hint.as_deref(), seen_fixes);
    }
    for note in notes {
        let prefix = match note.place.as_ref() {
            Some(at) if Some(at.line) != item_line => at.line.to_string(),
            _ => String::new(),
        };
        let line = finding_line(None, &prefix, &note_text(note));
        out.push(format!("{UNDER}{line}"));
        add_fix(&mut out, &prefix, Some(&note_fix(note)), seen_fixes);
    }
    out
}

/// The second column of an item: `  12.5s`, or `      -` when the chapter is not timed.
fn seconds_text(seconds: Option<f64>) -> String {
    seconds.map_or("      -".into(), |s| format!("{s:>6.1}s"))
}

/// The lines of one item: its line, its second, its kind and its text, and the notes of a
/// paragraph.
fn item_lines(item: &CheckedItem) -> Vec<String> {
    let head = format!("{:>5} {}", item.line, seconds_text(item.seconds));
    match item.kind {
        ItemKind::Paragraph => std::iter::once(format!("{head} paragraph"))
            .chain(
                item.notes
                    .iter()
                    .flatten()
                    .map(|(key, values)| format!("        {key}: {}", values.join(", "))),
            )
            .collect(),
        ItemKind::Say => vec![format!("{head}   say  {}", item.text)],
        ItemKind::Embed => {
            let (path, length) =
                item.clip.as_ref().map_or(("", ""), |c| (c.path.as_str(), c.length.as_str()));
            vec![format!("{head}   embed {} ({path}, {length})", item.text)]
        }
        ItemKind::Show | ItemKind::Open => {
            let kind = if matches!(item.kind, ItemKind::Show) { "show" } else { "open" };
            vec![format!(
                "{head}   {kind} {} ({})",
                item.text,
                item.timing.as_deref().unwrap_or("")
            )]
        }
    }
}

/// The view of one chapter: `## name`, its metaphor, its ambient motion, the chapter line (its
/// heading, its length, its start in the video when it is known, and its file), the
/// findings and notes of the chapter, and each item with its findings and notes under it. A
/// chapter that did not load has only its `##` line and its findings.
fn chapter_text(c: &ChapterCheck, seen_fixes: &mut HashSet<String>) -> String {
    let mut lines = vec![format!("## {}", c.name)];
    let loaded = loaded(c);
    if loaded {
        let start = c.start.map_or(String::new(), |s| format!(", starts at {}", duration_text(s)));
        let length = c.seconds.map_or(String::new(), |s| format!(" ({s:.1} s{start})"));
        lines.push(format!("Metaphor: {}", c.metaphor));
        lines.push(format!("Ambient motion: {}", c.ambient_motion));
        lines.push(format!("{}{length}  {}", c.heading, c.file));
    }
    lines.extend(under(&c.findings, &c.notes, None, seen_fixes));
    if loaded {
        for item in &c.items {
            lines.extend(item_lines(item));
            lines.extend(under(&item.findings, &item.unclear, Some(item.line), seen_fixes));
        }
    }
    format!("{}\n", lines.join("\n"))
}

/// A place of a pace: `  file:line`, or nothing.
fn place_text(place: Option<&Location>) -> String {
    place.map_or(String::new(), |p| format!("  {}:{}", p.file, p.line))
}

fn stretch_text(stretch: Option<&PaceStretch>) -> String {
    stretch.map_or("none".into(), |s| {
        format!("{:.1} s at {:.1} s{}", s.seconds, s.at, place_text(s.place.as_ref()))
    })
}

/// The line of the length of the video: whole seconds from a minute, as `duration_text`.
fn length_text(length: &VideoLength) -> String {
    let digits = if length.seconds < 60.0 { 1 } else { 0 };
    let title_card = length.title_card;
    format!("Length: {} (title card {title_card:.digits$} s)\n", duration_text(length.seconds))
}

/// The pace report of a chapter or of the video.
fn pace_text(pace: Option<&Pace>) -> String {
    let Some(p) = pace else {
        return "Pace: none (the narrator did not count the words)\n".into();
    };
    let longest = p.longest_paragraph.as_ref().map_or("none".into(), |l| {
        format!("{} words, {:.1} s{}", l.words, l.seconds, place_text(l.place.as_ref()))
    });
    let shot = p.mean_shot.map_or("none".into(), |m| format!("{m:.1} s ({} shots)", p.shots));
    let lines = [
        format!(
            "Pace: {:.0} words a minute ({} words in {} of narration)",
            p.words_a_minute,
            p.words,
            duration_text(p.seconds)
        ),
        format!("  Longest paragraph: {longest}"),
        format!("  Silence: {:.0}% ({:.1} s)", p.silence_share * 100.0, p.silence),
        format!("  Longest silence: {}", stretch_text(p.longest_silence.as_ref())),
        format!("  Longest still picture: {}", stretch_text(p.longest_still.as_ref())),
        format!("  Mean shot length: {shot}"),
        format!("  Waits: {} ({:.1} s)", p.waits, p.wait_seconds),
    ];
    format!("{}\n", lines.join("\n"))
}

/// `aula timeline --words`: the number and the heading of each chapter, then the text of each of its paragraphs, with an
/// empty line between. `numbers` has the number of each chapter of `v`. None when the text of a chapter was not read.
pub fn words_text(v: &CheckedVideo, numbers: &[u32]) -> Option<String> {
    let mut blocks = Vec::new();
    for (c, number) in v.chapters.iter().zip(numbers) {
        if !loaded(c) {
            return None;
        }
        blocks.push(format!("{number}. {}", c.heading).trim_end().to_string());
        let mut says: Vec<&str> = Vec::new();
        // An empty item after the last one ends the last paragraph.
        for item in c.items.iter().map(Some).chain([None]) {
            match item {
                Some(item) if matches!(item.kind, ItemKind::Say) => says.push(&item.text),
                Some(item) if !matches!(item.kind, ItemKind::Paragraph) => {}
                _ if says.is_empty() => {}
                _ => blocks.push(std::mem::take(&mut says).join(" ")),
            }
        }
    }
    Some(blocks.join("\n\n"))
}

/// Whether the chapter of the model has its text.
fn loaded(c: &ChapterCheck) -> bool {
    !c.file.is_empty() || !c.items.is_empty()
}

/// `aula timeline`: the title with the findings and notes of the video, then each
/// chapter with its items, the findings under them, and its pace; then the pace of the video
/// when the video has more than one timed chapter, the length of the video, and the count line. With no timing or with
/// only one paragraph, there is no pace.
pub fn timeline_text(v: &CheckedVideo) -> String {
    let mut out = format!("# {}\n", v.title);
    let mut seen_fixes = HashSet::new();
    let head = under(&v.findings, &v.notes, None, &mut seen_fixes);
    if !head.is_empty() {
        out.push_str(&head.join("\n"));
        out.push('\n');
    }
    let has_pace = |c: &ChapterCheck| c.seconds.is_some() && c.line.is_none();
    for c in &v.chapters {
        out.push('\n');
        out.push_str(&chapter_text(c, &mut seen_fixes));
        if has_pace(c) {
            out.push('\n');
            out.push_str(&pace_text(c.pace.as_ref()));
        }
    }
    if v.chapters.iter().filter(|c| has_pace(c)).count() > 1 {
        out.push_str("\n## Pace of the video\n");
        out.push_str(&pace_text(v.video.as_ref()));
    }
    out.push('\n');
    if let Some(length) = &v.length {
        out.push_str(&length_text(length));
    }
    out.push_str(&count_line(
        &v.local_id,
        v.errors,
        v.warnings,
        v.open_moves,
        notes(v).len() as u32,
    ));
    out
}
