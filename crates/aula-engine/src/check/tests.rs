use super::*;
use crate::bindings::aula::engine::types::Note;
use crate::bindings::exports::aula::engine::engine::ChapterFindings;
use crate::bindings::exports::aula::engine::engine::{
    ItemClip, PaceParagraph, SnapshotChapter, SnapshotMusic, SnapshotVideo,
};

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
        voice: "aula/emma".into(),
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
              note[missing-data]: \"pt-BR\": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here
              fix: give the word its reading with pronounce or in the video lexicon

## 01-a
Metaphor: a square
Camera: off
Double the side (75.3 s)  a.ts
    4    0.0s paragraph
        sources: a, b
              note[unknown]: \"GB\": no dictionary has it, and eSpeak NG says /ɡˈɪb/
    5    0.3s   say  The side doubles.
              warning[narration-waits]: the narration waits
    6    2.0s   show the square grows (25%)
              8:5 error[show-x]: a move fails
    9    4.5s   embed the demo (clips/demo.mp4, 1.5 s)

Pace: 120 words a minute (150 words in 1 min 15 s)
  Longest paragraph: 60 words, 24.1 s  a.ts:4
  Silence: 17% (12.3 s)
  Longest silence: 2.5 s at 10.0 s
  Longest still picture: none
  Mean shot length: 7.5 s (4 shots)
  Waits: 1 (0.4 s)

v: 1 errors, 1 warnings, 0 open moves, 2 notes
"
    );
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

/// A small video for the snapshot tests: one chapter with one item and a cue.
fn snapshot_video() -> SnapshotVideo {
    let mut video = model();
    video.chapters[0].items.truncate(1);
    video.chapters[0].items[0].kind = ItemKind::Say;
    video.chapters[0].items[0].seconds = Some(1.25);
    video.chapters[0].items[0].text = "Interest is the price of money.".into();
    let cue = ScriptCue {
        text: "Interest is the price of money.".into(),
        words: vec![
            "Interest".into(),
            "is".into(),
            "the".into(),
            "price".into(),
            "of".into(),
            "money.".into(),
        ],
        kind: CueKind::Paragraph,
        place: Some("a.ts:5".into()),
        pause: 0.5,
        plain: vec![
            "Interest".into(),
            "is".into(),
            "the".into(),
            "price".into(),
            "of".into(),
            "money.".into(),
        ],
        readers: vec![],
        sentences: vec![0],
        sentence_pause: 0.25,
    };
    SnapshotVideo {
        checked: video,
        description: Some("A square doubles.".into()),
        narrator: "aula/emma".into(),
        music: None,
        title_card: vec![1, 2, 3],
        thumbnail: vec![4, 5, 6],
        chapters: vec![SnapshotChapter {
            scene: vec![7, 8, 9],
            script: vec![cue],
            files: vec![vec![10, 11], vec![12, 13]],
        }],
    }
}

/// The JSON of a snapshot string, for tests.
fn snapshot_json(aula: &str, videos: &[SnapshotVideo]) -> serde_json::Value {
    serde_json::from_str(&snapshot(aula, videos)).expect("the snapshot is JSON")
}

/// The head hash of the first video, the fingerprint of its first chapter and its items.
fn hashes(value: &serde_json::Value) -> (String, String, serde_json::Value) {
    let video = &value["videos"][0];
    let head = video["head"].as_str().expect("a head").to_string();
    let chapter = &video["chapters"][0];
    (
        head,
        chapter["fingerprint"].as_str().expect("a fingerprint").to_string(),
        chapter["items"].clone(),
    )
}

#[test]
fn a_snapshot_names_the_model_and_hashes_only_what_shows_and_says() {
    let base = snapshot_video();
    let text = snapshot("0.38.0", std::slice::from_ref(&base));
    assert_eq!(text, snapshot("0.38.0", std::slice::from_ref(&base)));
    let first = snapshot_json("0.38.0", std::slice::from_ref(&base));
    assert_eq!(first["aula"], "0.38.0");
    let video = &first["videos"][0];
    assert_eq!(video["id"], "v");
    assert_eq!(video["title"], "Squares");
    assert_eq!(video["chapters"][0]["id"], "01-a");
    assert_eq!(video["chapters"][0]["heading"], "Double the side");
    assert_eq!(video["chapters"][0]["items"][0]["kind"], "say");
    assert_eq!(video["chapters"][0]["items"][0]["seconds"], 1.25);
    assert_eq!(video["chapters"][0]["items"][0]["text"], "Interest is the price of money.");
    assert!(video["chapters"][0]["items"][0].get("line").is_none());
    assert!(video["chapters"][0]["items"][0].get("col").is_none());
    assert!(video["chapters"][0]["items"][0].get("findings").is_none());
    assert!(video["chapters"][0]["items"][0].get("unclear").is_none());

    let (head, fingerprint, items) = hashes(&first);

    // A source line is not what a chapter shows or says.
    let mut same = base.clone();
    same.chapters[0].script[0].place = Some("b.ts:40".into());
    let next = snapshot_json("0.38.0", &[same]);
    assert_eq!(hashes(&next), (head.clone(), fingerprint.clone(), items.clone()));

    // A scene byte changes the fingerprint, and no head nor item.
    let mut scene = base.clone();
    scene.chapters[0].scene.push(9);
    let next = snapshot_json("0.38.0", &[scene]);
    let (next_head, next_fingerprint, next_items) = hashes(&next);
    assert_eq!(next_head, head);
    assert_eq!(next_items, items);
    assert_ne!(next_fingerprint, fingerprint);

    // A file byte changes the fingerprint, and no head nor item.
    let mut file = base.clone();
    file.chapters[0].files[0].push(9);
    let (next_head, next_fingerprint, next_items) = hashes(&snapshot_json("0.38.0", &[file]));
    assert_eq!((next_head, next_items), (head.clone(), items.clone()));
    assert_ne!(next_fingerprint, fingerprint);

    // The script changes the fingerprint, and no head nor item.
    let mut script = base.clone();
    script.chapters[0].script[0].text = "Interest is a fee.".into();
    let (next_head, next_fingerprint, next_items) = hashes(&snapshot_json("0.38.0", &[script]));
    assert_eq!((next_head, next_items), (head.clone(), items.clone()));
    assert_ne!(next_fingerprint, fingerprint);

    // The title, description, narrator, music, title card and thumbnail change only the head.
    let cases: Vec<SnapshotVideo> = vec![
        {
            let mut v = base.clone();
            v.checked.title = "Other".into();
            v
        },
        {
            let mut v = base.clone();
            v.description = None;
            v
        },
        {
            let mut v = base.clone();
            v.narrator = "phonon/maeve".into();
            v
        },
        {
            let mut v = base.clone();
            v.music = Some(SnapshotMusic { track: "major-125".into(), seed: "seed".into() });
            v
        },
        {
            let mut v = base.clone();
            v.title_card.push(9);
            v
        },
        {
            let mut v = base.clone();
            v.thumbnail.push(9);
            v
        },
    ];
    for changed in cases {
        let next = snapshot_json("0.38.0", &[changed]);
        let (next_head, next_fingerprint, next_items) = hashes(&next);
        assert_ne!(next_head, head);
        assert_eq!((next_fingerprint, next_items), (fingerprint.clone(), items.clone()));
    }
}

/// One item of a snapshot for the diff tests.
fn snap_item(
    kind: &str,
    text: &str,
    seconds: Option<f64>,
    timing: Option<&str>,
) -> serde_json::Value {
    let mut item = serde_json::json!({"kind": kind, "text": text, "seconds": seconds});
    if let Some(timing) = timing {
        item["timing"] = serde_json::Value::String(timing.into());
    }
    item
}

/// One chapter of a snapshot for the diff tests.
fn snap_chapter(id: &str, fingerprint: &str, items: Vec<serde_json::Value>) -> serde_json::Value {
    serde_json::json!({"id": id, "heading": "Heading", "fingerprint": fingerprint, "items": items})
}

/// One video of a snapshot for the diff tests.
fn snap_video(id: &str, head: &str, chapters: Vec<serde_json::Value>) -> serde_json::Value {
    serde_json::json!({"id": id, "title": "Title", "head": head, "chapters": chapters})
}

/// A snapshot for the diff tests as JSON text.
fn snap_text(aula: &str, videos: Vec<serde_json::Value>) -> String {
    serde_json::json!({"aula": aula, "videos": videos}).to_string()
}

/// `diff_snapshots` parsed as JSON.
fn diff_of(base: Option<&str>, head: &str) -> serde_json::Value {
    let text = diff_snapshots(base, head).expect("the diff is JSON");
    serde_json::from_str(&text).expect("the diff parses")
}

/// One item line of the snapshot, with a `say`.
fn say(text: &str) -> serde_json::Value {
    snap_item("say", text, Some(1.0), None)
}

#[test]
fn a_diff_gives_each_chapter_state_and_its_timeline_diff() {
    let base = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![
                snap_chapter("same", "fp-same", vec![say("A square.")]),
                snap_chapter("changed", "fp-1", vec![say("Interest is a fee.")]),
                snap_chapter("picture", "fp-3", vec![say("A square.")]),
                snap_chapter("removed", "fp-6", vec![say("Gone.")]),
            ],
        )],
    );
    let head = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![
                snap_chapter("same", "fp-same", vec![say("A square.")]),
                snap_chapter("changed", "fp-2", vec![say("Interest is the price of money.")]),
                // The fingerprint changed, but the items are equal: only the picture or timing changed.
                snap_chapter(
                    "picture",
                    "fp-4",
                    vec![snap_item("say", "A square.", Some(2.0), None)],
                ),
                snap_chapter("new", "fp-5", vec![say("New.")]),
            ],
        )],
    );
    let diff = diff_of(Some(&base), &head);
    assert_eq!(diff["aula"], serde_json::Value::Null);
    let video = &diff["videos"][0];
    assert_eq!(video["id"], "v");
    assert_eq!(video["state"], "changed");
    assert_eq!(video["whole"], false);
    assert_eq!(video["head"], "same");
    let chapters = video["chapters"].as_array().expect("chapters");
    assert_eq!(chapters[0], serde_json::json!({"id": "same", "state": "same"}));
    assert_eq!(
        chapters[1],
        serde_json::json!({
            "id": "changed",
            "state": "changed",
            "timeline": "-say   Interest is a fee.\n+say   Interest is the price of money.",
        })
    );
    assert_eq!(
        chapters[2],
        serde_json::json!({"id": "picture", "state": "changed", "timeline": null})
    );
    assert_eq!(chapters[3], serde_json::json!({"id": "new", "state": "new"}));
    assert_eq!(chapters[4], serde_json::json!({"id": "removed", "state": "removed"}));
}

#[test]
fn a_timeline_diff_names_each_item_and_the_timing_of_a_move_with_no_seconds() {
    // Seconds are not in the lines: an item whose only change is its seconds leaves the items equal.
    let base = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![snap_chapter("c", "fp-1", vec![snap_item("say", "A square.", Some(1.0), None)])],
        )],
    );
    let head = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![snap_chapter("c", "fp-2", vec![snap_item("say", "A square.", Some(3.0), None)])],
        )],
    );
    assert_eq!(
        diff_of(Some(&base), &head)["videos"][0]["chapters"][0]["timeline"],
        serde_json::Value::Null
    );

    // The timing of a move is in the line; the other items are context lines.
    let base = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![snap_chapter(
                "c",
                "fp-1",
                vec![say("A square."), snap_item("show", "the formula", Some(1.0), Some("25%"))],
            )],
        )],
    );
    let head = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "head",
            vec![snap_chapter(
                "c",
                "fp-2",
                vec![say("A square."), snap_item("show", "the formula", Some(2.0), Some("50%"))],
            )],
        )],
    );
    assert_eq!(
        diff_of(Some(&base), &head)["videos"][0]["chapters"][0]["timeline"],
        " say   A square.\n-show  the formula (25%)\n+show  the formula (50%)"
    );
}

#[test]
fn a_diff_gives_each_video_state_head_and_whole() {
    let base = snap_text(
        "0.38.0",
        vec![
            snap_video("untouched", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video("head-change", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video(
                "changed",
                "h",
                vec![
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                    snap_chapter("b", "fp-b", vec![say("B.")]),
                ],
            ),
            snap_video("whole", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video(
                "order",
                "h",
                vec![
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                    snap_chapter("b", "fp-b", vec![say("B.")]),
                ],
            ),
            snap_video("removed", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
        ],
    );
    let head = snap_text(
        "0.38.0",
        vec![
            snap_video("untouched", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video("head-change", "h2", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video(
                "changed",
                "h",
                vec![
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                    snap_chapter("b", "fp-b2", vec![say("B changed.")]),
                ],
            ),
            snap_video("whole", "h", vec![snap_chapter("a", "fp-a2", vec![say("A.")])]),
            snap_video(
                "order",
                "h",
                vec![
                    snap_chapter("b", "fp-b", vec![say("B.")]),
                    snap_chapter("a", "fp-a", vec![say("A.")]),
                ],
            ),
            snap_video("new", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
        ],
    );
    let diff = diff_of(Some(&base), &head);
    let videos = diff["videos"].as_array().expect("videos");
    assert_eq!(
        videos[0],
        serde_json::json!({
            "id": "untouched",
            "state": "same",
            "head": "same",
            "chapters": [{"id": "a", "state": "same"}],
        })
    );
    let head_change = &videos[1];
    assert_eq!(head_change["state"], "changed");
    assert_eq!(head_change["head"], "changed");
    assert_eq!(head_change["whole"], false);
    let changed = &videos[2];
    assert_eq!(changed["state"], "changed");
    assert_eq!(changed["head"], "same");
    assert_eq!(changed["whole"], false);
    assert_eq!(
        changed["chapters"],
        serde_json::json!([
            {"id": "a", "state": "same"},
            {
                "id": "b",
                "state": "changed",
                "timeline": "-say   B.\n+say   B changed.",
            },
        ])
    );
    let whole = &videos[3];
    assert_eq!(whole["state"], "changed");
    assert_eq!(whole["head"], "same");
    assert_eq!(whole["whole"], true);
    let order = &videos[4];
    assert_eq!(order["state"], "changed");
    assert_eq!(order["head"], "same");
    assert_eq!(order["whole"], false);
    assert_eq!(videos[5], serde_json::json!({"id": "new", "state": "new"}));
    assert_eq!(videos[6], serde_json::json!({"id": "removed", "state": "removed"}));
}

#[test]
fn a_new_aula_version_changes_every_chapter_and_makes_every_video_whole() {
    let base = snap_text(
        "0.38.0",
        vec![snap_video(
            "v",
            "h",
            vec![
                snap_chapter("a", "fp-a", vec![say("A.")]),
                snap_chapter("removed", "fp-r", vec![say("R.")]),
            ],
        )],
    );
    let head = snap_text(
        "0.39.0",
        vec![snap_video(
            "v",
            "h",
            vec![
                snap_chapter("a", "fp-a", vec![say("A.")]),
                snap_chapter("new", "fp-n", vec![say("N.")]),
            ],
        )],
    );
    let diff = diff_of(Some(&base), &head);
    assert_eq!(diff["aula"], serde_json::json!({"from": "0.38.0", "to": "0.39.0"}));
    let video = &diff["videos"][0];
    assert_eq!(video["state"], "changed");
    assert_eq!(video["head"], "same");
    assert_eq!(video["whole"], true);
    assert_eq!(
        video["chapters"],
        serde_json::json!([
            {"id": "a", "state": "changed", "timeline": null},
            {"id": "new", "state": "new"},
            {"id": "removed", "state": "removed"},
        ])
    );
}

#[test]
fn a_diff_with_no_base_marks_every_video_new() {
    let head = snap_text(
        "0.38.0",
        vec![
            snap_video("one", "h", vec![snap_chapter("a", "fp-a", vec![say("A.")])]),
            snap_video("two", "h", vec![snap_chapter("b", "fp-b", vec![say("B.")])]),
        ],
    );
    assert_eq!(
        diff_of(None, &head),
        serde_json::json!({
            "aula": null,
            "videos": [
                {"id": "one", "state": "new"},
                {"id": "two", "state": "new"},
            ],
        })
    );
}

#[test]
fn a_malformed_snapshot_is_a_wrong_argument() {
    let good = snap_text("0.38.0", vec![]);
    let bad_json = "{";
    let no_videos = r#"{"aula":"0.38.0"}"#;
    let no_aula = r#"{"videos":[]}"#;
    let bad_video = r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":4,"chapters":[]}]}"#;
    let bad_chapter = r#"{"aula":"0.38.0","videos":[{"id":"v","title":"T","head":"h","chapters":[{"id":"a","heading":"H","fingerprint":"f","items":[{"kind":"say","text":"A.","seconds":"x"}]}]}]}"#;
    for text in [bad_json, no_videos, no_aula, bad_video, bad_chapter] {
        let error = diff_snapshots(Some(&good), text).expect_err("a bad snapshot fails");
        assert_eq!(error.code.as_deref(), Some("wrong-argument"));
        assert!(error.hint.as_deref().is_some_and(|hint| hint.contains("aula check --snapshot")));
    }
    let error = diff_snapshots(Some(bad_json), &good).expect_err("a bad base fails");
    assert_eq!(error.code.as_deref(), Some("wrong-argument"));
}
