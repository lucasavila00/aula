use super::*;
use crate::bindings::aula::engine::types::Note;
use crate::bindings::exports::aula::engine::engine::{ItemClip, PaceParagraph};

fn at(file: &str, line: u32, col: u32) -> Location {
    Location { file: file.into(), line, col }
}

fn finding(
    severity: Severity,
    code: &str,
    message: &str,
    location: Option<Location>,
) -> Diagnostic {
    Diagnostic {
        severity,
        code: Some(code.into()),
        message: message.into(),
        location,
        source: Some("ignored: the item is the source".into()),
        stack: vec![],
        hint: None,
        related: vec![],
    }
}

fn item(kind: ItemKind, line: u32, seconds: Option<f64>, text: &str) -> CheckedItem {
    CheckedItem {
        kind,
        line,
        col: 3,
        seconds,
        text: text.into(),
        timing: None,
        notes: None,
        clip: None,
        still: None,
        findings: vec![],
        unclear: vec![],
    }
}

fn pace() -> Pace {
    Pace {
        seconds: 75.25,
        words: 150,
        words_a_minute: 119.6,
        silence: 12.25,
        silence_share: 0.165,
        longest_paragraph: Some(PaceParagraph {
            words: 60,
            seconds: 24.05,
            place: Some(at("a.ts", 4, 0)),
        }),
        longest_silence: Some(PaceStretch { seconds: 2.5, at: 10.0, place: None }),
        longest_still: None,
        shots: 4,
        shot_seconds: 30.0,
        mean_shot: Some(7.5),
        waits: 1,
        wait_seconds: 0.4,
    }
}

fn model() -> CheckedVideo {
    let mut paragraph = item(ItemKind::Paragraph, 4, Some(0.0), "");
    paragraph.notes =
        Some(vec![Note { key: "sources".into(), values: vec!["a".into(), "b".into()] }]);
    paragraph.unclear.push(WordNote {
        word: "GB".into(),
        kind: NoteKind::Unknown,
        reading: "ɡˈɪb".into(),
        uses: 2,
        place: Some("a.ts:4".into()),
    });
    let mut say = item(ItemKind::Say, 5, Some(0.25), "The side doubles.");
    say.findings.push(finding(
        Severity::Warning,
        "narration-waits",
        "the narration waits",
        Some(at("a.ts", 5, 3)),
    ));
    let mut show = item(ItemKind::Show, 6, Some(2.0), "the square grows");
    show.timing = Some("25%".into());
    show.still = Some("L0006".into());
    show.findings.push(finding(Severity::Error, "show-x", "a move fails", Some(at("a.ts", 8, 5))));
    let mut embed = item(ItemKind::Embed, 9, Some(4.5), "the demo");
    embed.clip = Some(ItemClip { path: "clips/demo.mp4".into(), length: "1.5 s".into() });
    embed.still = Some("E0009".into());
    CheckedVideo {
        name: "v".into(),
        title: "Squares".into(),
        storyboard: "  A square doubles.  ".into(),
        voice: "aula/aula".into(),
        errors: 1,
        warnings: 1,
        open_moves: 0,
        findings: vec![],
        notes: vec![WordNote {
            word: "pt-BR".into(),
            kind: NoteKind::MissingData,
            reading: "no ambiguous list and no dictionary to miss".into(),
            uses: 3,
            place: None,
        }],
        chapters: vec![ChapterCheck {
            name: "01-a".into(),
            heading: "Double the side".into(),
            file: "a.ts".into(),
            metaphor: "a square".into(),
            camera: "off".into(),
            seconds: Some(75.25),
            findings: vec![],
            notes: vec![],
            items: vec![paragraph, say, show, embed],
            pace: Some(pace()),
            line: None,
        }],
        video: Some(pace()),
    }
}

#[test]
fn the_text_of_a_timeline() {
    assert_eq!(
        timeline_text(&model()),
        "# Squares

A square doubles.
              note: \"pt-BR\": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here (3 uses, the first at the title)

## 01-a
Metaphor: a square
Camera: off
Double the side (75.3 s)  a.ts
    4    0.0s paragraph
        sources: a, b
              note: \"GB\": no dictionary has it, and eSpeak NG says /ɡˈɪb/ (2 uses, the first at a.ts:4)
    5    0.3s   say  The side doubles.
              warning[narration-waits]: the narration waits
    6    2.0s   show the square grows (25%)
              error[show-x]: a move fails
               --> a.ts:8:5
    9    4.5s   embed the demo (clips/demo.mp4, 1.5 s)

Pace: 120 words a minute (150 words in 1 min 15 s)
  Longest paragraph: 60 words, 24.1 s  a.ts:4
  Silence: 17% (12.3 s)
  Longest silence: 2.5 s at 10.0 s
  Longest still picture: none
  Mean shot length: 7.5 s (4 shots)
  Waits: 1 (0.4 s)

## Pace of the video
Pace: 120 words a minute (150 words in 1 min 15 s)
  Longest paragraph: 60 words, 24.1 s  a.ts:4
  Silence: 17% (12.3 s)
  Longest silence: 2.5 s at 10.0 s
  Longest still picture: none
  Mean shot length: 7.5 s (4 shots)
  Waits: 1 (0.4 s)

2 notes: a note is not an error. Give each word its reading with pronounce or in the video lexicon
v: 1 errors, 1 warnings, 0 open moves
"
    );
}

#[test]
fn the_text_of_a_check_after_its_findings() {
    assert_eq!(
        check_text(&model()),
        "note: \"pt-BR\": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here (3 uses, the first at the title)
note: \"GB\": no dictionary has it, and eSpeak NG says /ɡˈɪb/ (2 uses, the first at a.ts:4)
2 notes: a note is not an error. Give each word its reading with pronounce or in the video lexicon
v: 1 errors, 1 warnings, 0 open moves
"
    );
    let codes: Vec<_> = findings(&model()).into_iter().filter_map(|d| d.code).collect();
    assert_eq!(codes, ["narration-waits", "show-x"]);
}

#[test]
fn the_json_of_a_check() {
    let json = check_json(&model());
    assert!(json.starts_with("{\n  \"name\": \"v\",\n  \"errors\": 1,\n  \"warnings\": 1,\n  \"openMoves\": 0,\n  \"findings\": [\n    {\n      \"severity\": \"warning\",\n      \"code\": \"narration-waits\",\n"), "{json}");
    assert!(json.contains("\"place\": null"), "{json}");
    assert!(json.ends_with("}\n"));
    let timeline = timeline_json(&model());
    assert!(timeline.contains("\"seconds\": 75.25,"), "{timeline}");
    assert!(timeline.contains("\"notes\": [\n            [\n              \"sources\",\n              [\n                \"a\",\n                \"b\"\n              ]\n            ]\n          ]"), "{timeline}");
    assert!(timeline.contains("\"timing\": \"25%\""));
    assert!(!timeline.contains("\"line\": null"));
}

#[test]
fn numbers_are_written_as_javascript_writes_them() {
    assert_eq!(fixed(0.25, 1), "0.3");
    assert_eq!(fixed(0.35, 1), "0.3");
    assert_eq!(fixed(12.25, 1), "12.3");
    assert_eq!(fixed(9.95, 1), "9.9");
    assert_eq!(fixed(99.5, 0), "100");
    assert_eq!(fixed(-0.04, 1), "-0.0");
    assert_eq!(js_number(3.0), "3");
    assert_eq!(js_number(0.1 + 0.2), "0.30000000000000004");
    assert_eq!(js_number(1e-7), "1e-7");
    assert_eq!(js_number(1e21), "1e+21");
    assert_eq!(duration_text(12.44), "12.4 s");
    assert_eq!(duration_text(252.0), "4 min 12 s");
    assert_eq!(duration_text(119.6), "2 min 0 s");
}

#[test]
fn the_lines_of_a_series_check() {
    assert_eq!(check_progress_line(2, 5, "squares"), "checking 2/5 squares");
    assert_eq!(check_done_line(2, 5, "squares", false, 3.12), "checked 2/5 squares, 3.1 s");
    assert_eq!(check_done_line(1, 5, "draft", true, -1.0), "skipped 1/5 draft, 0.0 s");
    assert_eq!(check_summary_line(4, 1, 0, 72.0), "4 passed, 1 failed, 0 skipped, 1 min 12 s");
}

#[test]
fn the_written_word_of_a_spoken_word() {
    assert_eq!(written_word("[GB](/ʤˌiːbˈiː/)."), "GB");
    assert_eq!(written_word("\"dog's!"), "dog");
    assert_eq!(written_word("it’s"), "it");
    assert_eq!(written_word("(word)"), "word");
}

#[test]
fn a_finding_goes_to_the_last_item_at_or_before_its_line() {
    let entry = |line: u32| TimelineEntry {
        kind: ItemKind::Say,
        place: Some(at("a.ts", line, 1)),
        seconds: None,
        text: String::new(),
        timing: String::new(),
        notes: vec![],
        clip: None,
    };
    let items = [entry(4), entry(6), entry(6), entry(9)];
    assert_eq!(item_at(&items, Some(&at("a.ts", 7, 1))), Some(2));
    assert_eq!(item_at(&items, Some(&at("a.ts", 3, 1))), None);
    assert_eq!(item_at(&items, Some(&at("b.ts", 7, 1))), None);
    assert_eq!(item_at(&items, None), None);
}
