//! The texts of a check: a note, and the view of `aula timeline`.

use crate::numbers::duration_text;
use aula_contract::ItemKind;
use aula_diagnostic::report::{Printer, ReportEntry, Under};
use aula_diagnostic::{Diagnostic, Location};
use aula_narration::unclear::{Source, UnclearKind, to_copy};
use aula_timing::pace::{Pace, PaceStretch};

use crate::types::{ChapterCheck, CheckedCard, CheckedItem, CheckedVideo, VideoLength, WordNote};

/// The fix of a note.
const NOTE_FIX: &str = "correct the sounds, and give them with pronounce or in the video lexicon";

/// The code of a note: its kind.
fn note_kind_name(kind: UnclearKind) -> &'static str {
    match kind {
        UnclearKind::Unknown => "unknown",
        UnclearKind::Unsure => "unsure",
    }
}

/// The message of a note: the word, why its reading is not clear, and the line with the sounds that the voice gives it. A
/// word of the title has no place, and only the video lexicon gives it a reading.
fn note_message(note: &WordNote) -> String {
    let why = match note.kind {
        UnclearKind::Unknown => "aula does not know it, and guesses how it sounds",
        UnclearKind::Unsure => "aula is not sure how it sounds here",
    };
    let source = if note.place.is_some() { Source::Say } else { Source::Title };
    let line = note.ipa.as_ref().map(|ipa| format!(": {}", to_copy(source, &note.word, ipa)));
    format!("{:?}: {why}{}", note.word, line.unwrap_or_default())
}

/// The line of a note as a finding of the severity `note`.
fn note_text(note: &WordNote) -> String {
    format!("note[{}]: {}", note_kind_name(note.kind), note_message(note))
}

/// The indent of a finding or a note under its item: the column of the text of the items.
const UNDER: usize = 14;

/// The entry of a note.
fn note_entry(note: &WordNote) -> ReportEntry {
    let place = note.place.as_ref();
    let kind = note_kind_name(note.kind);
    ReportEntry {
        file: place.map(|at| at.file.clone()),
        line: place.map_or(0, |at| at.line),
        col: 0,
        text: note_text(note),
        code: Some(kind.to_string()),
        fix: Some(NOTE_FIX.to_string()),
    }
}

/// The entries of `findings`, then those of `notes`.
pub(crate) fn entries<'a>(
    findings: impl IntoIterator<Item = &'a Diagnostic>,
    notes: impl IntoIterator<Item = &'a WordNote>,
) -> Vec<ReportEntry> {
    findings.into_iter().map(ReportEntry::from).chain(notes.into_iter().map(note_entry)).collect()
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

/// The card of a chapter, with the text `text`.
fn card_text(text: &str, card: CheckedCard) -> String {
    format!("{text} ({})", if card.spoken { "card" } else { "card, not spoken" })
}

/// The row of a card in a timeline, which has times when it is `timed`.
fn card_row(text: &str, card: CheckedCard, timed: bool) -> String {
    let line = card.line.map_or(String::new(), |line| line.to_string());
    format!("{line:>5} {} {}", seconds_text(timed.then_some(0.0)), card_text(text, card))
}

/// The view of one chapter: `## name`, its metaphor, its ambient motion (not for an intro that is only the title), the chapter line (its
/// heading, its length, its start in the video when it is known, and its file), the
/// findings and notes of the chapter, the row of its card, and each item with its findings and notes under it. A
/// chapter that did not load has only its `##` line and its findings.
fn chapter_text(c: &ChapterCheck, printer: &mut Printer) -> String {
    let mut lines = vec![format!("## {}", c.name)];
    let loaded = loaded(c);
    if loaded {
        let start = c.start.map_or(String::new(), |s| format!(", starts at {}", duration_text(s)));
        let length = c.seconds.map_or(String::new(), |s| format!(" ({s:.1} s{start})"));
        if !title_only(c) {
            lines.push(format!("Metaphor: {}", c.metaphor));
            lines.push(format!("Ambient motion: {}", c.ambient_motion));
        }
        lines.push(format!("{}{length}  {}", c.heading, c.file));
    }
    // A chapter that did not load names no file.
    let under = Under { indent: UNDER, file: loaded.then_some(&c.file), line: None };
    lines.extend(printer.lines(&entries(&c.findings, &c.notes), under, None));
    if loaded {
        // The targets of a line have only the items of their paragraphs.
        if let Some(card) = c.card.filter(|_| c.line.is_none()) {
            lines.push(card_row(&c.heading, card, c.seconds.is_some()));
        }
        for item in &c.items {
            lines.extend(item_lines(item));
            let under = Under { line: Some(item.line), ..under };
            lines.extend(printer.lines(&entries(&item.findings, &item.unclear), under, None));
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
    let intro = length.intro;
    format!("Length: {} (intro {intro:.digits$} s)\n", duration_text(length.seconds))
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

/// `aula timeline --words`: a line with the number and the heading of each chapter (the title for the intro, which is 0), then the
/// text of each of its paragraphs, with an empty line between. None when the text of a chapter was not read.
pub fn words_text(v: &CheckedVideo) -> Option<String> {
    let line =
        |number: u32, text: &str, card| format!("--- {number}. {} ---", card_text(text, card));
    let mut blocks = Vec::new();
    for c in &v.chapters {
        if !loaded(c) {
            return None;
        }
        blocks.extend(c.card.map(|card| line(c.number, &c.heading, card)));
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

/// Whether the chapter is an intro that is only the title.
fn title_only(c: &ChapterCheck) -> bool {
    c.number == 0 && c.items.is_empty()
}

/// Whether the chapter of the model has its text.
fn loaded(c: &ChapterCheck) -> bool {
    !c.file.is_empty() || !c.items.is_empty()
}

/// `aula timeline`: the title with the findings and notes of the video, then each
/// chapter with its items, the findings under them, and its pace; then the pace of the video
/// when the video has more than one timed chapter, the length of the video, and `count_line`. With no timing or with
/// only one paragraph, there is no pace. `types` are the findings of the types of the command: they are first.
pub(crate) fn timeline_text(types: &[Diagnostic], v: &CheckedVideo, count_line: &str) -> String {
    let mut printer = Printer::default();
    let mut head = printer.lines(&entries(types, []), Under::default(), None);
    head.push(format!("# {}", v.title));
    let under = Under { indent: UNDER, ..Under::default() };
    head.extend(printer.lines(&entries(&v.findings, &v.notes), under, None));
    let mut out = format!("{}\n", head.join("\n"));
    let has_pace = |c: &ChapterCheck| c.seconds.is_some() && c.line.is_none() && !title_only(c);
    for c in &v.chapters {
        out.push('\n');
        out.push_str(&chapter_text(c, &mut printer));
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
    out.push_str(count_line);
    out
}
