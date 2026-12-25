use super::*;
use crate::bindings::aula::engine::types::{EmbedKind, NarrationLanguage, Note};
use crate::bindings::exports::aula::engine::engine::ChapterFindings;
use crate::bindings::exports::aula::engine::engine::{
    CaptionColors, CaptionSize, ChapterClip, ItemClip, Narration, PaceParagraph, SnapshotCaptions,
    SnapshotChapter, SnapshotMusic, SnapshotVideo,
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
        voice: "aula/george".into(),
        errors: 1,
        warnings: 1,
        open_moves: 0,
        findings: vec![],
        notes: vec![WordNote {
            word: "sin".into(),
            kind: NoteKind::Ambiguous,
            reading: "sine".into(),
            uses: 3,
            place: None,
        }],
        chapters: vec![ChapterCheck {
            name: "01-a".into(),
            heading: "Double the side".into(),
            file: "a.ts".into(),
            metaphor: "a square".into(),
            camera: "off".into(),
            start: Some(4.9),
            seconds: Some(75.25),
            findings: vec![],
            notes: vec![],
            items: vec![paragraph, say, show, embed],
            pace: Some(pace()),
            line: None,
        }],
        video: Some(pace()),
        length: Some(VideoLength { seconds: 80.15, title_card: 4.9 }),
    }
}

#[test]
fn the_text_of_a_timeline() {
    assert_eq!(
        timeline_text(&model()),
        "# Squares

A square doubles.
              note[ambiguous]: \"sin\": the context decides its reading, and the lexicon says \"sine\"
              fix: give the word its reading with pronounce or in the video lexicon

## 01-a
Metaphor: a square
Camera: off
Double the side (75.3 s, starts at 4.9 s)  a.ts
    4    0.0s paragraph
        sources: a, b
              note[unknown]: \"GB\": the aula voices do not know it, and guess /ɡˈɪb/
    5    0.3s   say  The side doubles.
              warning[narration-waits]: the narration waits
    6    2.0s   show the square grows (25%)
              8:5 error[show-x]: a move fails
    9    4.5s   embed the demo (clips/demo.mp4, 1.5 s)

Pace: 120 words a minute (150 words in 1 min 15 s of narration)
  Longest paragraph: 60 words, 24.1 s  a.ts:4
  Silence: 17% (12.3 s)
  Longest silence: 2.5 s at 10.0 s
  Longest still picture: none
  Mean shot length: 7.5 s (4 shots)
  Waits: 1 (0.4 s)

Length: 1 min 20 s (title card 5 s)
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
        voices: vec![],
        findings: vec![finding(Severity::Warning, "font", "font", None)],
        title_card: passes(&[], None, &[]),
        title_timeline: Some(title_timeline()),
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
fn the_length_of_a_video_needs_the_time_of_each_chapter() {
    let timed = || CheckedChapter {
        timeline: Some(DrawnTimeline { samples: 24_000, ..title_timeline() }),
        ..chapter_with_moves(vec![])
    };
    let of = |chapters, scope| {
        let v = video_check(chapters, CheckOptions { scope, ..options(false) }).unwrap();
        (v.chapters[0].start, v.length.map(|l| (l.seconds, l.title_card)))
    };
    assert_eq!(of(vec![timed(), timed()], None), (Some(2.5), Some((4.5, 2.5))));
    assert_eq!(of(vec![timed(), chapter_with_moves(vec![])], None), (None, None));
    assert_eq!(of(vec![timed()], Some(vec![1])), (None, None));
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
    assert!(check_file("m.Image", "pictures/a.PNG", Some(1)).is_ok());
    let kind = check_file("m.Image", "clips/a.mp4", Some(1)).unwrap_err();
    assert_eq!(kind.code.as_deref(), Some("asset-kind"));
    assert_eq!(
        kind.message,
        "m.Image: \"clips/a.mp4\" is not a picture: PNG, JPEG, WebP, GIF or SVG"
    );
    assert_eq!(kind.hint.as_deref(), Some("give m.Image a picture: PNG, JPEG, WebP, GIF or SVG"));
    assert!(check_file("embed", "a.webm", Some(1)).is_ok());
    assert_eq!(
        check_file("embed image", "a.gif", Some(1)).unwrap_err().message,
        "embed image: \"a.gif\" is not the picture of a sound: PNG or JPEG"
    );
    assert!(check_file("fonts", "f.otf", Some(1)).is_ok());
    let missing = check_file("fonts", "fonts/f.ttf", None).unwrap_err();
    assert_eq!(missing.code.as_deref(), Some("asset-missing"));
    assert_eq!(missing.message, "fonts: no file \"fonts/f.ttf\"");
    assert_eq!(missing.hint.as_deref(), Some("add the file, or correct the path of its import"));
    // The kind comes first: a file of the wrong kind is that error, there or not.
    assert_eq!(check_file("embed", "a.png", None).unwrap_err().code.as_deref(), Some("asset-kind"));
    // The limit of each use: a file of that size is right, and one more byte is an error.
    for (used, path, limit) in [
        ("m.Image", "a.png", 10),
        ("embed", "a.mp4", 50),
        ("embed image", "a.png", 50),
        ("fonts", "a.ttf", 10),
    ] {
        let bytes = limit * 1024 * 1024;
        assert!(check_file(used, path, Some(bytes)).is_ok());
        assert!(check_file(used, path, Some(bytes + 1)).is_err());
        let large = check_file(used, path, Some(bytes + 512 * 1024)).unwrap_err();
        assert_eq!(large.code.as_deref(), Some("asset-file"));
        assert_eq!(
            large.message,
            format!("{used}: \"{path}\" is {limit}.5 MB, and the limit is {limit}.0 MB")
        );
        assert_eq!(large.hint, None);
    }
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
        narrator: "aula/george".into(),
        language: NarrationLanguage::En,
        notice: None,
        captions: SnapshotCaptions {
            on: true,
            size: CaptionSize::Medium,
            colors: CaptionColors::WhiteOnDark,
        },
        music: None,
        title_card: vec![1, 2, 3],
        title_script: vec![cue.clone()],
        title_timeline: title_timeline(),
        thumbnail: vec![4, 5, 6],
        chapters: vec![SnapshotChapter {
            scene: vec![7, 8, 9],
            script: vec![cue],
            clips: vec![ChapterClip {
                path: "tone.wav".into(),
                image: None,
                kind: EmbedKind::Sound,
                at: 100,
                samples: 200,
                frame: 1,
                frames: 2,
                seconds: 0.1,
            }],
            files: vec![vec![10, 11], vec![12, 13]],
        }],
    }
}

/// The timeline of a title card of 2.5 s.
fn title_timeline() -> DrawnTimeline {
    DrawnTimeline {
        sample_rate: 24_000.0,
        samples: 60_000,
        frames: 150,
        width: 1920,
        height: 1080,
        narration: Narration { sample_rate: 24_000.0, end_frame: 60_000, cues: vec![] },
        cues: vec![],
        clips: vec![],
        moves: vec![],
        card_frame: 90,
        stills: vec![],
        paragraphs: vec![],
    }
}

/// The JSON of a snapshot string, for tests.
fn snapshot_json(aula: &str, videos: &[SnapshotVideo]) -> serde_json::Value {
    serde_json::from_str(&snapshot(aula, videos)).expect("the snapshot is JSON")
}

/// The head hash of the first video, the fingerprint and the picture hash of its first chapter,
/// and its items.
fn hashes(value: &serde_json::Value) -> (String, String, String, serde_json::Value) {
    let video = &value["videos"][0];
    let head = video["head"].as_str().expect("a head").to_string();
    let chapter = &video["chapters"][0];
    (
        head,
        chapter["fingerprint"].as_str().expect("a fingerprint").to_string(),
        chapter["picture"].as_str().expect("a picture hash").to_string(),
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
    assert_eq!(video["titleSeconds"], 2.5);
    assert_eq!(video["chapters"][0]["id"], "01-a");
    assert_eq!(video["chapters"][0]["heading"], "Double the side");
    assert_eq!(video["chapters"][0]["items"][0]["kind"], "say");
    assert_eq!(video["chapters"][0]["items"][0]["seconds"], 1.25);
    assert_eq!(video["chapters"][0]["items"][0]["text"], "Interest is the price of money.");
    assert!(video["chapters"][0]["items"][0].get("line").is_none());
    assert!(video["chapters"][0]["items"][0].get("col").is_none());
    assert!(video["chapters"][0]["items"][0].get("findings").is_none());
    assert!(video["chapters"][0]["items"][0].get("unclear").is_none());

    let (head, fingerprint, picture, items) = hashes(&first);
    assert_eq!(first["videos"][0]["chapters"][0]["picture"].as_str().map(str::len), Some(64));

    // A source line is not what a chapter shows or says.
    let mut same = base.clone();
    same.chapters[0].script[0].place = Some("b.ts:40".into());
    let next = snapshot_json("0.38.0", &[same]);
    assert_eq!(hashes(&next), (head.clone(), fingerprint.clone(), picture.clone(), items.clone()));

    // A scene byte changes the fingerprint and the picture hash, and no head nor item.
    let mut scene = base.clone();
    scene.chapters[0].scene.push(9);
    let next = snapshot_json("0.38.0", &[scene]);
    let (next_head, next_fingerprint, next_picture, next_items) = hashes(&next);
    assert_eq!(next_head, head);
    assert_eq!(next_items, items);
    assert_ne!(next_fingerprint, fingerprint);
    assert_ne!(next_picture, picture);

    // A file byte changes the fingerprint and the picture hash, and no head nor item.
    let mut file = base.clone();
    file.chapters[0].files[0].push(9);
    let (next_head, next_fingerprint, next_picture, next_items) =
        hashes(&snapshot_json("0.38.0", &[file]));
    assert_eq!((next_head, next_items), (head.clone(), items.clone()));
    assert_ne!(next_fingerprint, fingerprint);
    assert_ne!(next_picture, picture);

    // The script changes the fingerprint, and no head, picture hash nor item.
    let mut script = base.clone();
    script.chapters[0].script[0].text = "Interest is a fee.".into();
    let (next_head, next_fingerprint, next_picture, next_items) =
        hashes(&snapshot_json("0.38.0", &[script]));
    assert_eq!(
        (next_head, next_picture, next_items),
        (head.clone(), picture.clone(), items.clone())
    );
    assert_ne!(next_fingerprint, fingerprint);

    // The place of a clip changes only the fingerprint.
    let mut clip = base.clone();
    clip.chapters[0].clips[0].at = 300;
    let (next_head, next_fingerprint, next_picture, next_items) =
        hashes(&snapshot_json("0.38.0", &[clip]));
    assert_eq!(
        (next_head, next_picture, next_items),
        (head.clone(), picture.clone(), items.clone())
    );
    assert_ne!(next_fingerprint, fingerprint);

    // The data of the video, its title card and its thumbnail change only the head.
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
            v.language = NarrationLanguage::Es;
            v
        },
        {
            let mut v = base.clone();
            v.notice = Some("Confidential".into());
            v
        },
        {
            let mut v = base.clone();
            v.captions.size = CaptionSize::Large;
            v
        },
        {
            let mut v = base.clone();
            v.title_script[0].words[0] = "Rate".into();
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
        let (next_head, next_fingerprint, next_picture, next_items) = hashes(&next);
        assert_ne!(next_head, head);
        assert_eq!(
            (next_fingerprint, next_picture, next_items),
            (fingerprint.clone(), picture.clone(), items.clone())
        );
    }
}
