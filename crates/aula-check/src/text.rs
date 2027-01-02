//! The view of `aula timeline`.

use aula_contract::ItemKind;
use aula_diagnostic::report::{Printer, ReportEntry, Under};
use aula_diagnostic::{Diagnostic, Location, count, duration_text, plural, position_text};
use aula_timing::pace::{Pace, PaceStretch};

use crate::types::{ChapterCheck, CheckedCard, CheckedItem, CheckedVideo, VideoLength};

/// The indent of a finding under its item: the column of the text of the items.
const UNDER: usize = 14;

/// The entries of `findings`.
fn entries<'a>(findings: impl IntoIterator<Item = &'a Diagnostic>) -> Vec<ReportEntry> {
    findings.into_iter().map(ReportEntry::from).collect()
}

/// The second column of an item: `  12.5 s`, or `       -` when the chapter is not timed.
fn seconds_text(seconds: Option<f64>) -> String {
    seconds.map_or("       -".into(), |s| format!("{:>8}", position_text(s)))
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
/// findings of the chapter, the row of its card, and each item with its findings under it. A
/// chapter that did not load has only its `##` line and its findings.
fn chapter_text(c: &ChapterCheck, printer: &mut Printer) -> String {
    let mut lines = vec![format!("## {}", c.name)];
    let loaded = loaded(c);
    if loaded {
        let start =
            c.start.map_or(String::new(), |s| format!(", starts at {}", duration_text(s, 1)));
        let length =
            c.seconds.map_or(String::new(), |s| format!(" ({}{start})", duration_text(s, 1)));
        if !title_only(c) {
            lines.push(format!("Metaphor: {}", c.metaphor));
            lines.push(format!("Ambient motion: {}", c.ambient_motion));
        }
        lines.push(format!("{}{length}  {}", c.heading, c.file));
    }
    // A chapter that did not load names no file.
    let under = Under { indent: UNDER, file: loaded.then_some(&c.file), line: None };
    lines.extend(printer.lines(&entries(&c.findings), under, None));
    if loaded {
        // The targets of a line have only the items of their paragraphs.
        if let Some(card) = c.card.filter(|_| c.line.is_none()) {
            lines.push(card_row(&c.heading, card, c.seconds.is_some()));
        }
        for item in &c.items {
            lines.extend(item_lines(item));
            let under = Under { line: Some(item.line), ..under };
            lines.extend(printer.lines(&entries(&item.findings), under, None));
        }
    }
    format!("{}\n", lines.join("\n"))
}

/// A place of a pace: `  file:line`, or nothing.
fn place_text(place: Option<&Location>) -> String {
    place.map_or(String::new(), |p| format!("  {p}"))
}

fn stretch_text(stretch: Option<&PaceStretch>) -> String {
    stretch.map_or("none".into(), |s| {
        let (length, at) = (duration_text(s.seconds, 1), position_text(s.at));
        format!("{length} at {at}{}", place_text(s.place.as_ref()))
    })
}

/// The line of the length of the video and of its intro.
fn length_text(length: &VideoLength) -> String {
    let VideoLength { seconds, intro } = length;
    format!("Length: {} (intro {})\n", duration_text(*seconds, 1), duration_text(*intro, 1))
}

/// The pace report of a chapter or of the video.
fn pace_text(pace: Option<&Pace>) -> String {
    let Some(p) = pace else {
        return "Pace: none (the narrator did not count the words)\n".into();
    };
    let longest = p.longest_paragraph.as_ref().map_or("none".into(), |l| {
        let (words, length) = (plural(l.words, "word", "words"), duration_text(l.seconds, 1));
        format!("{words}, {length}{}", place_text(l.place.as_ref()))
    });
    let shot = p.mean_shot.map_or("none".into(), |m| {
        format!("{} ({})", duration_text(m, 1), plural(p.shots, "shot", "shots"))
    });
    let lines = [
        format!(
            "Pace: {:.0} words a minute ({} in {} of narration)",
            p.words_a_minute,
            plural(p.words, "word", "words"),
            duration_text(p.seconds, 1)
        ),
        format!("  Longest paragraph: {longest}"),
        format!("  Silence: {:.0}% ({})", p.silence_share * 100.0, duration_text(p.silence, 1)),
        format!("  Longest silence: {}", stretch_text(p.longest_silence.as_ref())),
        format!("  Longest still picture: {}", stretch_text(p.longest_still.as_ref())),
        format!("  Mean shot length: {shot}"),
        format!("  Waits: {} ({})", count(p.waits), duration_text(p.wait_seconds, 1)),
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

/// `aula timeline`: the title with the findings of the video, then each
/// chapter with its items, the findings under them, and its pace; then the pace of the video
/// when the video has more than one timed chapter, the length of the video, and `count_line`. With no timing or with
/// only one paragraph, there is no pace. `types` are the findings of the types of the command: they are first.
pub(crate) fn timeline_text(types: &[Diagnostic], v: &CheckedVideo, count_line: &str) -> String {
    let mut printer = Printer::default();
    let mut head = printer.lines(&entries(types), Under::default(), None);
    head.push(format!("# {}", v.title));
    let under = Under { indent: UNDER, ..Under::default() };
    head.extend(printer.lines(&entries(&v.findings), under, None));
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
