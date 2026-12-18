use super::*;
use crate::bindings::aula::engine::types::Note;
use crate::bindings::exports::aula::engine::engine::ChapterFindings;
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

fn passes(
    read: &[Diagnostic],
    order: Option<&[Diagnostic]>,
    timing: &[Diagnostic],
) -> ChapterFindings {
    ChapterFindings {
        read: read.to_vec(),
        rules: vec![finding(Severity::Warning, "rule", "rule", None)],
        order: order.map(<[Diagnostic]>::to_vec),
        timing: timing.to_vec(),
        unspoken: vec![finding(Severity::Error, "cue-no-spoken", "unspoken", None)],
    }
}

fn codes(list: &[Diagnostic]) -> Vec<&str> {
    list.iter().map(|d| d.code.as_deref().unwrap_or("")).collect()
}

#[test]
fn the_passes_of_a_chapter_join_in_their_order() {
    let read = [finding(Severity::Warning, "read", "read", None)];
    let order = [finding(Severity::Error, "order", "order", None)];
    let timing = [
        finding(Severity::Warning, "slow", "slow", None),
        finding(Severity::Error, "run", "run", None),
    ];
    assert_eq!(
        codes(&joined(&passes(&read, None, &timing))),
        ["read", "rule", "run", "cue-no-spoken", "slow"]
    );
    assert_eq!(
        codes(&joined(&passes(&read, Some(&order), &[]))),
        ["order", "rule", "cue-no-spoken"]
    );
}

fn moved(line: u32, done: bool) -> Move {
    Move {
        place: at("one.ts", line, 5),
        note: format!("move {line}"),
        timing: "25%".into(),
        done,
        say: 0,
    }
}

fn chapter_with_moves(moves: Vec<Move>) -> CheckedChapter {
    let paragraph = crate::bindings::aula::engine::types::ParagraphText {
        place: Some(at("one.ts", 4, 3)),
        notes: vec![],
        says: vec![],
        moves,
        embeds: vec![],
    };
    CheckedChapter {
        name: "one".into(),
        text: Some(ChapterText {
            place: Some(at("one.ts", 2, 1)),
            heading: "One".into(),
            heading_spoken: "One".into(),
            heading_plain: vec![],
            heading_readers: vec![],
            metaphor: String::new(),
            paragraphs: vec![paragraph],
        }),
        camera: "off".into(),
        findings: ChapterFindings {
            read: vec![],
            rules: vec![],
            order: None,
            timing: vec![],
            unspoken: vec![],
        },
        timeline: None,
        pace: None,
    }
}

fn options(open_moves_are_errors: bool) -> CheckOptions {
    CheckOptions {
        name: "demo".into(),
        title: "Demo".into(),
        storyboard: String::new(),
        voice: String::new(),
        findings: vec![finding(Severity::Warning, "font", "font", None)],
        title_card: passes(&[], None, &[]),
        targets: vec![crate::bindings::exports::aula::engine::engine::CheckTarget {
            chapter: 0,
            line: None,
            cue: None,
        }],
        script: vec![],
        scope: None,
        unclear: Some(vec![]),
        language: crate::bindings::aula::engine::types::NarrationLanguage::En,
        warnings_are_errors: false,
        open_moves_are_errors,
    }
}

#[test]
fn a_check_counts_the_findings_and_the_open_moves() {
    let chapter = || chapter_with_moves(vec![moved(5, false), moved(8, true), moved(9, false)]);
    let video = video_check(vec![chapter()], options(false)).unwrap();
    // The video's own findings, then the title card's: a rule warning and a cue with no words.
    assert_eq!(codes(&video.findings), ["font", "rule", "cue-no-spoken"]);
    assert_eq!((video.errors, video.warnings, video.open_moves), (1, 2, 2));
    assert!(findings(&video).iter().all(|d| d.code.as_deref() != Some("show-open-move")));
    let checked = order_check(video.findings.clone(), passes(&[], None, &[]), vec![chapter()]);
    assert_eq!((checked.errors, checked.warnings, checked.open_moves), (2, 3, 2));
}

#[test]
fn an_open_move_is_an_error_on_its_item_when_open_moves_are_errors() {
    let chapter = chapter_with_moves(vec![moved(5, false), moved(8, true)]);
    let video = video_check(vec![chapter], options(true)).unwrap();
    assert_eq!((video.errors, video.open_moves), (2, 1));
    let open: Vec<_> = findings(&video)
        .into_iter()
        .filter(|d| d.code.as_deref() == Some("show-open-move"))
        .collect();
    let [d] = &open[..] else { panic!("{open:?}") };
    assert_eq!(d.message, "show: the move \"move 5\" has no animation yet");
    assert_eq!(d.location.as_ref().map(|l| l.line), Some(5));
    assert!(d.hint.as_deref().is_some_and(|h| h.starts_with("give the show its move")));
}

#[test]
fn a_cue_with_no_spoken_words_is_an_error_at_its_line() {
    let cue = |place: Option<&str>| ScriptCue {
        text: "— !".into(),
        words: vec![],
        kind: CueKind::Paragraph,
        place: place.map(Into::into),
        pause: 0.0,
        plain: vec![],
        readers: vec![],
        sentences: vec![],
        sentence_pause: 0.0,
    };
    let d = cue_no_spoken(&cue(Some("videos/one.ts:12")), 2);
    assert_eq!(d.message, "cannot narrate paragraph in chapter 2: \"— !\" has no spoken words");
    assert_eq!(d.code.as_deref(), Some("cue-no-spoken"));
    assert_eq!(d.hint.as_deref(), Some("give the paragraph words that the narrator can say"));
    assert_eq!(
        d.location.as_ref().map(|l| (l.file.as_str(), l.line, l.col)),
        Some(("videos/one.ts", 12, 0))
    );
    assert!(cue_no_spoken(&cue(Some("12")), 2).location.is_none());
    assert!(cue_no_spoken(&cue(None), 2).location.is_none());
}

#[test]
fn each_use_of_a_file_takes_its_kinds() {
    assert!(check_file("m.Image", "pictures/a.PNG", true).is_ok());
    let kind = check_file("m.Image", "clips/a.mp4", true).unwrap_err();
    assert_eq!(kind.code.as_deref(), Some("asset-kind"));
    assert_eq!(
        kind.message,
        "m.Image: \"clips/a.mp4\" is not a picture: PNG, JPEG, WebP, GIF or SVG"
    );
    assert_eq!(kind.hint.as_deref(), Some("give m.Image a picture: PNG, JPEG, WebP, GIF or SVG"));
    assert!(check_file("embed", "a.webm", true).is_ok());
    assert_eq!(
        check_file("embed image", "a.gif", true).unwrap_err().message,
        "embed image: \"a.gif\" is not the picture of a sound: PNG or JPEG"
    );
    assert!(check_file("fonts", "f.otf", true).is_ok());
    let missing = check_file("fonts", "fonts/f.ttf", false).unwrap_err();
    assert_eq!(missing.code.as_deref(), Some("asset-missing"));
    assert_eq!(missing.message, "fonts: no file \"fonts/f.ttf\"");
    assert_eq!(missing.hint.as_deref(), Some("add the file, or correct the path of its import"));
    // The kind comes first: a file of the wrong kind is that error, there or not.
    assert_eq!(
        check_file("embed", "a.png", false).unwrap_err().code.as_deref(),
        Some("asset-kind")
    );
}
