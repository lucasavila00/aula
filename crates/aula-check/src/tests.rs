use aula_contract::{
    CaptionColors, CaptionSize, ItemKind, NarrationLanguage, SiteSettings, SnapshotVideo,
    ThemeCaptions,
};
use aula_diagnostic::{Diagnostic, Location, Severity};

use aula_narration::script::ScriptCue;
use aula_narration::unclear::UnclearKind;
use aula_script::narration::CueKind;
use aula_timing::narration::Narration;
use aula_timing::pace::{
    Pace, PaceParagraph, PaceStretch, mean_shot, silence_share, words_a_minute,
};
use aula_timing::timeline::{ChapterClip, ChapterTimeline};
use aula_timing::{ChapterText, Clock, Embed, EmbedKind, Move, ParagraphText, Say, SayPart};

use crate::items::TimelineEntry;
use crate::model::*;
use crate::run::*;
use crate::types::*;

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
        chapter: None,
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
    let (seconds, words, silence, shots, shot_seconds) = (75.25, 150, 12.25, 4, 30.0);
    Pace {
        seconds,
        words,
        words_a_minute: words_a_minute(words, seconds),
        silence,
        silence_share: silence_share(silence, seconds),
        longest_paragraph: Some(PaceParagraph {
            words: 60,
            seconds: 24.05,
            place: Some(at("a.ts", 4, 0)),
        }),
        longest_silence: Some(PaceStretch { seconds: 2.5, at: 10.0, place: None }),
        longest_still: None,
        shots,
        shot_seconds,
        mean_shot: mean_shot(shots, shot_seconds),
        waits: 1,
        wait_seconds: 0.4,
    }
}

fn model() -> CheckedVideo {
    let mut paragraph = item(ItemKind::Paragraph, 4, Some(0.0), "");
    paragraph.notes = Some(vec![("sources".into(), vec!["a".into(), "b".into()])]);
    paragraph.unclear.push(WordNote {
        word: "GB".into(),
        kind: UnclearKind::Unknown,
        ipa: Some("ˌdʒiːˈbiː".into()),
        uses: 2,
        place: Some(at("a.ts", 4, 1)),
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
    let intro = ChapterCheck {
        number: 0,
        name: "intro".into(),
        heading: "Squares".into(),
        file: "aula.json".into(),
        card: Some(CheckedCard { line: None, spoken: true }),
        metaphor: String::new(),
        ambient_motion: "off".into(),
        start: Some(0.0),
        seconds: Some(4.9),
        findings: vec![],
        notes: vec![WordNote {
            word: "Manim".into(),
            kind: UnclearKind::Unsure,
            ipa: Some("ˈmænɪm".into()),
            uses: 3,
            place: None,
        }],
        items: vec![],
        pace: None,
        line: None,
    };
    CheckedVideo {
        local_id: "v".into(),
        title: "Squares".into(),
        findings: vec![],
        notes: vec![],
        chapters: vec![
            intro,
            ChapterCheck {
                number: 1,
                name: "01-a".into(),
                heading: "Double the side".into(),
                file: "a.ts".into(),
                card: Some(CheckedCard { line: Some(4), spoken: false }),
                metaphor: "a square".into(),
                ambient_motion: "off".into(),
                start: Some(4.9),
                seconds: Some(75.25),
                findings: vec![],
                notes: vec![],
                items: vec![paragraph, say, show, embed],
                pace: Some(pace()),
                line: None,
            },
        ],
        video: Some(pace()),
        length: Some(VideoLength { seconds: 80.15, intro: 4.9 }),
    }
}

/// The text of `aula timeline` of `video`.
fn shown(video: &CheckedVideo) -> String {
    Report::of_video(vec![], video.clone()).timeline(false).lines().join("\n")
}

#[test]
fn the_text_of_a_timeline() {
    assert_eq!(
        shown(&model()),
        "# Squares

## intro
Squares (4.9 s, starts at 0.0 s)  aula.json
              note[unsure]: \"Manim\": aula is not sure how it sounds here: \"Manim\": { ipa: \"ˈmænɪm\" }
              fix: correct the sounds, and give them with pronounce or in the video lexicon
         0.0s Squares (card)

## 01-a
Metaphor: a square
Ambient motion: off
Double the side (75.2 s, starts at 4.9 s)  a.ts
    4    0.0s Double the side (card, not spoken)
    4    0.0s paragraph
        sources: a, b
              note[unknown]: \"GB\": aula does not know it, and guesses how it sounds: pronounce(\"GB\", { ipa: \"ˌdʒiːˈbiː\" })
    5    0.2s   say  The side doubles.
              warning[narration-waits]: the narration waits
    6    2.0s   show the square grows (25%)
              8:5 error[show-x]: a move fails
    9    4.5s   embed the demo (clips/demo.mp4, 1.5 s)

Pace: 120 words a minute (150 words in 1 min 15 s of narration)
  Longest paragraph: 60 words, 24.1 s  a.ts:4
  Silence: 16% (12.2 s)
  Longest silence: 2.5 s at 10.0 s
  Longest still picture: none
  Mean shot length: 7.5 s (4 shots)
  Waits: 1 (0.4 s)

Length: 1 min 20 s (intro 5 s)
v: 1 error, 1 warning, 0 open moves, 2 notes"
    );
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
    let paragraph = ParagraphText {
        place: Some(at("one.ts", 4, 3)),
        notes: vec![],
        pause: None,
        says: vec![Say::plain(at("one.ts", 4, 9), "Two moves.")],
        moves,
        embeds: vec![],
    };
    CheckedChapter {
        number: 1,
        name: "one".into(),
        text: Some(ChapterText {
            place: Some(at("one.ts", 2, 1)),
            heading: "One".into(),
            heading_parts: vec![],
            metaphor: String::new(),
            paragraphs: vec![paragraph],
        }),
        ambient_motion: "off".into(),
        findings: ChapterFindings {
            read: vec![],
            rules: vec![],
            order: None,
            timing: vec![],
            unspoken: vec![],
        },
        timeline: None,
        pace: None,
        part: None,
    }
}

fn options(open_moves_are_errors: bool) -> CheckOptions {
    CheckOptions {
        local_id: "demo".into(),
        title: "Demo".into(),
        findings: vec![finding(Severity::Warning, "font", "font", None)],
        script: vec![],
        scope: None,
        unclear: vec![],
        open_moves_are_errors,
    }
}

#[test]
fn a_check_counts_the_findings_and_the_open_moves() {
    let chapter = || chapter_with_moves(vec![moved(5, false), moved(8, true), moved(9, false)]);
    let intro = CheckedChapter {
        number: 0,
        findings: passes(&[], None, &[]),
        ..chapter_with_moves(vec![])
    };
    let video = video_check(vec![intro, chapter()], options(false));
    assert_eq!(codes(&video.findings), ["font"]);
    assert_eq!(codes(&video.chapters[0].findings), ["rule", "cue-no-spoken"]);
    // Each finding of the chapter, with no `show-open-move`.
    let text = shown(&video);
    assert!(text.ends_with("\ndemo: 1 error, 2 warnings, 2 open moves, 0 notes"));
    assert!(!text.contains("show-open-move"));
}

#[test]
fn the_length_of_a_video_needs_the_time_of_each_chapter() {
    let timed = || CheckedChapter {
        timeline: Some(ChapterTimeline { samples: 24_000, ..title_timeline() }),
        ..chapter_with_moves(vec![])
    };
    let of = |chapters, scope| {
        let v = video_check(chapters, CheckOptions { scope, ..options(false) });
        (v.chapters[1].start, v.length.map(|l| (l.seconds, l.intro)))
    };
    let intro = || CheckedChapter { number: 0, timeline: Some(title_timeline()), ..timed() };
    assert_eq!(of(vec![intro(), timed(), timed()], None), (Some(2.5), Some((4.5, 2.5))));
    assert_eq!(of(vec![intro(), chapter_with_moves(vec![])], None), (None, None));
    assert_eq!(of(vec![intro(), timed()], Some(vec![0, 1])), (None, None));
}

/// A small video for the snapshot tests, and what `finish` gets.
#[derive(Clone)]
struct Snapshot {
    of: CheckedSnapshot,
    thumbnail: Vec<u8>,
    card: Option<ExampleCard>,
    clips: Vec<Vec<ClipHash>>,
}

impl Snapshot {
    fn finish(&self) -> (SnapshotVideo, SiteSettings) {
        self.of.finish(&self.thumbnail, self.card.as_ref(), &self.clips)
    }
}

/// A video with one chapter, with one item and a cue.
fn snapshot() -> Snapshot {
    let mut video = model();
    video.chapters.remove(0);
    video.chapters[0].items.truncate(1);
    video.chapters[0].items[0].kind = ItemKind::Say;
    video.chapters[0].items[0].text = "Interest is the price of money.".into();
    let cue = ScriptCue {
        spoken: true,
        read_seconds: 0.0,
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
        place: Some(at("a.ts", 5, 1)),
        pause: 0.5,
        plain: vec![
            "Interest".into(),
            "is".into(),
            "the".into(),
            "price".into(),
            "of".into(),
            "money.".into(),
        ],
        ipa: vec![],
        sentences: vec![0],
        sentence_pause: 0.25,
        says: vec![],
    };
    let of = CheckedSnapshot {
        checked: video,
        description: Some("A square doubles.".into()),
        language: NarrationLanguage::En,
        look: VideoLook {
            narrator: "aula/george".into(),
            notice: None,
            captions: ThemeCaptions {
                on: true,
                size: CaptionSize::Medium,
                colors: CaptionColors::WhiteOnDark,
            },
            music: None,
        },
        chapters: vec![DrawnChapter {
            script: vec![cue],
            clips: vec![ChapterClip {
                path: "tone.wav".into(),
                image: None,
                kind: EmbedKind::Sound,
                at: 100,
                samples: 200,
                frame: 0,
                frames: 1,
                seconds: 1.0 / 60.0,
            }],
            first_move: 2.0,
            scene: vec![7, 8, 9],
        }],
    };
    Snapshot {
        of,
        thumbnail: vec![4, 5, 6],
        card: None,
        clips: vec![vec![ClipHash { file: [10; 32], image: None }]],
    }
}

/// The timeline of an intro of 2.5 s.
fn title_timeline() -> ChapterTimeline {
    ChapterTimeline {
        clock: Clock { rate: 24_000.0, fps: 60.0 },
        samples: 60_000,
        frames: 150,
        narration: Narration { sample_rate: 24_000.0, end: 60_000, cues: vec![] },
        cues: vec![],
        moves: vec![],
        clips: vec![],
        lights: vec![],
    }
}

/// The JSON of what a video says and shows, for tests.
fn snapshot_json(video: &Snapshot) -> serde_json::Value {
    serde_json::to_value(video.finish().0).expect("the snapshot is JSON")
}

/// The head hash of a video, the fingerprint and the picture hash of its first chapter,
/// and its items.
fn hashes(video: &serde_json::Value) -> (String, String, String, serde_json::Value) {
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
    let base = snapshot();
    let first = snapshot_json(&base);
    assert_eq!(first, snapshot_json(&base));
    let video = &first;
    assert_eq!(video["id"], "v");
    assert_eq!(video["title"], "Squares");
    assert_eq!(video["chapters"][0]["id"], "01-a");
    assert_eq!(video["chapters"][0]["heading"], "Double the side");
    assert_eq!(video["chapters"][0]["items"][0]["kind"], "say");
    assert_eq!(video["chapters"][0]["items"][0]["text"], "Interest is the price of money.");
    assert!(video["chapters"][0]["items"][0].get("line").is_none());
    assert!(video["chapters"][0]["items"][0].get("col").is_none());
    assert!(video["chapters"][0]["items"][0].get("findings").is_none());
    assert!(video["chapters"][0]["items"][0].get("unclear").is_none());

    let (head, fingerprint, picture, items) = hashes(&first);
    assert_eq!(first["chapters"][0]["picture"].as_str().map(str::len), Some(64));

    // A source line is not what a chapter shows or says.
    let mut same = base.clone();
    same.of.chapters[0].script[0].place = Some(at("b.ts", 40, 1));
    let next = snapshot_json(&same);
    assert_eq!(hashes(&next), (head.clone(), fingerprint.clone(), picture.clone(), items.clone()));

    // A scene byte changes the fingerprint and the picture hash, and no head nor item.
    let mut scene = base.clone();
    scene.of.chapters[0].scene.push(9);
    let next = snapshot_json(&scene);
    let (next_head, next_fingerprint, next_picture, next_items) = hashes(&next);
    assert_eq!(next_head, head);
    assert_eq!(next_items, items);
    assert_ne!(next_fingerprint, fingerprint);
    assert_ne!(next_picture, picture);

    // The hash of a clip changes the fingerprint and the picture hash, and no head nor item.
    let mut file = base.clone();
    file.clips[0][0].file = [9; 32];
    let (next_head, next_fingerprint, next_picture, next_items) = hashes(&snapshot_json(&file));
    assert_eq!((next_head, next_items), (head.clone(), items.clone()));
    assert_ne!(next_fingerprint, fingerprint);
    assert_ne!(next_picture, picture);

    // The script changes the fingerprint, and no head, picture hash nor item.
    let mut script = base.clone();
    script.of.chapters[0].script[0].text = "Interest is a fee.".into();
    let (next_head, next_fingerprint, next_picture, next_items) = hashes(&snapshot_json(&script));
    assert_eq!(
        (next_head, next_picture, next_items),
        (head.clone(), picture.clone(), items.clone())
    );
    assert_ne!(next_fingerprint, fingerprint);

    // The place of a clip changes only the fingerprint.
    let mut clip = base.clone();
    clip.of.chapters[0].clips[0].at = 300;
    let (next_head, next_fingerprint, next_picture, next_items) = hashes(&snapshot_json(&clip));
    assert_eq!(
        (next_head, next_picture, next_items),
        (head.clone(), picture.clone(), items.clone())
    );
    assert_ne!(next_fingerprint, fingerprint);

    // The data of the video and its thumbnail change only the head.
    let cases: Vec<Snapshot> = vec![
        {
            let mut v = base.clone();
            v.of.description = None;
            v
        },
        {
            let mut v = base.clone();
            v.of.look.narrator = "acme/zoey".into();
            v
        },
        {
            let mut v = base.clone();
            v.of.language = NarrationLanguage::Es;
            v
        },
        {
            let mut v = base.clone();
            v.of.look.notice = Some("Confidential".into());
            v
        },
        {
            let mut v = base.clone();
            v.of.look.captions.size = CaptionSize::Large;
            v
        },
        {
            let mut v = base.clone();
            v.of.look.music = Some(MusicPick { track: "major-125".into(), seed: "seed".into() });
            v
        },
        {
            let mut v = base.clone();
            v.thumbnail.push(9);
            v
        },
    ];
    let settings = |video: &Snapshot| {
        let settings = video.finish().1;
        [("music", settings.music), ("captions", settings.captions)]
    };
    let mut other_settings = Vec::new();
    for changed in cases {
        let both = settings(&changed).into_iter().zip(settings(&base));
        other_settings.extend(both.filter(|(now, was)| now != was).map(|((name, _), _)| name));
        let next = snapshot_json(&changed);
        let (next_head, next_fingerprint, next_picture, next_items) = hashes(&next);
        assert_ne!(next_head, head);
        assert_eq!(
            (next_fingerprint, next_picture, next_items),
            (fingerprint.clone(), picture.clone(), items.clone())
        );
    }
    // Each setting has its own hash: only its own case changes it.
    assert_eq!(other_settings, ["captions", "music"]);
}

/// A video that did not change must have the hashes of an older build, or a review page shows it as changed.
#[test]
fn the_hashes_of_a_snapshot_stay() {
    let mut video = snapshot();
    video.of.look.music = Some(MusicPick { track: "major-125".into(), seed: "seed".into() });
    video.of.look.notice = Some("Confidential".into());
    video.clips[0][0].image = Some([11; 32]);
    let head = "1b4b3acab5b5602332f92d9e28e30c35977c797ecddf9a33d5d8ef6bb6a3e6d3";
    let own_card = [
        head,
        "d67352133319d1c95f76920609c1353efbd02a0befbb9a1e881088e78b7963a8",
        "8c12c52dafd1cdb9eb7e6bec3b0952352d35f46619a02d3e05a511ebdcd0cd4a",
    ];
    let default_card = [
        head,
        "ed2469df9313a03f4f686e56ff9afae1f2e8b9cbffad4c5e4de3e1287f6c28a5",
        "2691aa57825d081b3775508090cc1fe151f905ddf843016cdb5062e50eb188ee",
    ];
    let card = ExampleCard { intro: vec![12], chapter: vec![13] };
    for (card, hashes) in [(None, own_card), (Some(card), default_card)] {
        let (shown, settings) = Snapshot { card, ..video.clone() }.finish();
        let chapter = &shown.chapters[0];
        assert_eq!([&shown.head, &chapter.fingerprint, &chapter.picture], hashes);
        assert_eq!(
            [settings.music, settings.captions],
            [
                "831d87a06ff299579f486c5353505b7dfcce4e45b2af45142aa65b682388c2f3",
                "9f44ac6acb8a37b00b615dc89259d306035be82dee7db2b472e4c48326195440",
            ]
        );
    }
}

/// A chapter with two paragraphs: each has notes, a `say` and a move.
fn sample_text() -> ChapterText {
    let paragraph = |line: u32, mechanism: &str, say: &str, note: &str| ParagraphText {
        place: Some(at("chapter.ts", line, 1)),
        notes: vec![
            ("mechanism".into(), vec![mechanism.into()]),
            ("sources".into(), vec!["notes.txt".into()]),
        ],
        pause: None,
        says: vec![Say {
            place: at("chapter.ts", line + 1, 1),
            text: say.into(),
            parts: vec![SayPart::plain(say)],
        }],
        moves: vec![Move {
            place: at("chapter.ts", line + 2, 1),
            note: note.into(),
            timing: "25%".into(),
            done: true,
            say: 0,
        }],
        embeds: vec![],
    };
    ChapterText {
        place: Some(at("chapter.ts", 1, 1)),
        heading: "The teacher".into(),
        heading_parts: vec![SayPart::plain("The teacher")],
        metaphor: "a sentence of bars".into(),
        paragraphs: vec![
            paragraph(
                10,
                "the sentence splits into sounds",
                "The narrator reads a sentence as a list of sounds.",
                "the sentence, then its phonemes under it",
            ),
            paragraph(
                20,
                "each sound has a length",
                "Each sound gets a length.",
                "a bar for each phoneme, its width the length",
            ),
        ],
    }
}

/// The chapter `name` of `text`, not timed.
fn chapter_of(
    name: &str,
    text: ChapterText,
    found: &[Diagnostic],
    pace: Option<Pace>,
) -> CheckedChapter {
    CheckedChapter {
        number: 1,
        name: name.into(),
        text: Some(text),
        ambient_motion: "drift".into(),
        findings: ChapterFindings { order: Some(found.to_vec()), ..ChapterFindings::default() },
        timeline: None,
        pace,
        part: None,
    }
}

/// The model of `chapters`, each a target, with the findings of the video `found`.
fn check(chapters: Vec<CheckedChapter>, found: Vec<Diagnostic>) -> CheckedVideo {
    let options = CheckOptions {
        local_id: "v".into(),
        title: "How speech is made".into(),
        findings: found,
        ..options(false)
    };
    video_check(chapters, options)
}

fn warning(message: &str, line: u32) -> Diagnostic {
    let mut warning = finding(Severity::Warning, "test", message, Some(at("chapter.ts", line, 3)));
    warning.hint = Some("a hint".into());
    warning
}

#[test]
fn the_view_of_a_chapter_has_its_items_with_their_lines_and_notes() {
    let video = check(vec![chapter_of("01-a", sample_text(), &[], None)], vec![]);
    let text = shown(&video);
    assert!(text.contains(
        "## 01-a
Metaphor: a sentence of bars
Ambient motion: drift
The teacher  chapter.ts
    1       - The teacher (card)
   10       - paragraph
        mechanism: the sentence splits into sounds
        sources: notes.txt
   11       -   say  The narrator reads a sentence as a list of sounds.
   12       -   show the sentence, then its phonemes under it (25%)
"
    ));
    let stills: Vec<_> = video.chapters[0].items.iter().map(|i| i.still.as_deref()).collect();
    assert_eq!(stills, [None, None, Some("L0012"), None, None, Some("L0022")]);
    assert!(text.ends_with("\nv: 0 errors, 0 warnings, 0 open moves, 0 notes"));
}

#[test]
fn a_finding_is_under_its_item_and_has_its_place_only_on_another_line() {
    let found = [
        warning("on the show line", 12),
        warning("inside the move function", 14),
        finding(Severity::Error, "test", "AulaChapter: no metaphor", Some(at("chapter.ts", 1, 1))),
        warning("a line after the show", 13),
    ];
    let fonts = finding(Severity::Error, "test", "the fonts are missing", None);
    let video = check(vec![chapter_of("01-a", sample_text(), &found, None)], vec![fonts]);
    let text = shown(&video);
    assert!(text.contains(
        "   12       -   show the sentence, then its phonemes under it (25%)
              warning[test]: on the show line
              fix: a hint
              14:3 warning[test]: inside the move function
              13:3 warning[test]: a line after the show
   20       - paragraph"
    ));
    // A finding of the chapter is under the chapter line, one of the video under the header.
    assert!(text.contains(
        "The teacher  chapter.ts\n              1:1 error[test]: AulaChapter: no metaphor\n"
    ));
    assert!(
        text.starts_with(
            "# How speech is made\n              error[test]: the fonts are missing\n"
        )
    );
    // With no timing there is no pace.
    assert!(!text.contains("Pace"));
    assert!(text.ends_with("\nv: 2 errors, 3 warnings, 0 open moves, 0 notes"));
}

#[test]
fn a_part_of_a_chapter_has_the_items_of_its_paragraph_and_no_pace() {
    let chapter = chapter_of("01-a", sample_text(), &[], Some(pace()));
    let part = ChapterPart { line: 21, paragraphs: [2].into() };
    let video = video_check(vec![CheckedChapter { part: Some(part), ..chapter }], options(false));
    assert_eq!(video.chapters[0].line, Some(21));
    let lines: Vec<_> = video.chapters[0].items.iter().map(|item| item.line).collect();
    assert_eq!(lines, [20, 21, 22]);
    assert!(!shown(&video).contains("Pace"));
}

#[test]
fn an_embed_has_its_clip_and_the_name_of_its_still() {
    let say = |line: u32, text: &str| Say {
        place: at("chapter.ts", line, 1),
        text: text.into(),
        parts: vec![SayPart::plain(text)],
    };
    let mut text = sample_text();
    text.paragraphs = vec![ParagraphText {
        place: Some(at("chapter.ts", 5, 1)),
        says: vec![say(6, "A clip plays."), say(10, "Then words again.")],
        moves: vec![Move { say: 1, ..moved(11, false) }],
        embeds: vec![Embed {
            place: at("chapter.ts", 7, 1),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            frames: 120,
            say: 0,
        }],
        ..ParagraphText::default()
    }];
    let video = check(vec![chapter_of("01-a", text, &[], None)], vec![]);
    let items = &video.chapters[0].items;
    let of: Vec<_> = items.iter().map(|item| (item.kind, item.text.as_str())).collect();
    assert_eq!(
        of,
        [
            (ItemKind::Paragraph, ""),
            (ItemKind::Say, "A clip plays."),
            (ItemKind::Embed, "the demo plays"),
            (ItemKind::Say, "Then words again."),
            (ItemKind::Open, "move 11"),
        ]
    );
    assert_eq!(items[2].still.as_deref(), Some("E0007"));
    assert!(
        shown(&video).contains("\n    7       -   embed the demo plays (clips/demo.mp4, 2.0 s)\n")
    );
}

#[test]
fn the_json_has_the_pace_of_each_chapter_and_of_the_video() {
    let chapter = |name| chapter_of(name, sample_text(), &[], Some(pace()));
    let video = check(vec![chapter("01-a"), chapter("02-b")], vec![]);
    let json: serde_json::Value =
        serde_json::from_str(&Report::of_video(vec![], video).timeline(true).lines()[0]).unwrap();
    assert_eq!(json["chapters"][1]["ambientMotion"], "drift");
    assert_eq!(json["chapters"][1]["pace"]["longestParagraph"]["place"]["line"], 4);
    // The sums of the chapters.
    assert_eq!(json["video"]["words"], 300);
    assert_eq!(json["video"]["silence"], 24.5);
    assert_eq!(json["video"]["waits"], 2);
}

#[test]
fn a_report_has_the_types_the_videos_and_the_project_in_order() {
    let run = |types, warnings_are_errors| {
        Report::new(CheckRun {
            label: "videos".into(),
            local_ids: vec!["v".into(), "w".into()],
            types,
            videos: vec![
                check(vec![chapter_of("intro", sample_text(), &[], None)], vec![]),
                CheckedVideo::of_findings("w".into(), vec![warning("stopped", 3)]),
            ],
            playlist: vec![finding(Severity::Warning, "music", "the same music", None)],
            warnings_are_errors,
        })
    };
    let text = run(vec![], false).check(true);
    assert!(text.ok());
    assert_eq!(text.lines().last().unwrap(), "next: aula timeline --video w");
    assert!(text.lines().contains(&"videos: 2 videos, 0 errors, 2 warnings, 0 notes".into()));
    // The command gives the level of a type error.
    let types = vec![finding(Severity::Error, "TS2322", "a type", None)];
    assert!(!run(types.clone(), false).check(true).ok());
    let json = run(types, true).check_json();
    assert!(!json.ok());
    let json: serde_json::Value = serde_json::from_str(&json.lines().join("\n")).unwrap();
    assert_eq!((&json["name"], &json["errors"]), (&"videos".into(), &3.into()));
    let found = json["findings"].as_array().unwrap().iter();
    let found: Vec<_> = found.map(|one| (one["localId"].as_str(), one["code"].as_str())).collect();
    assert_eq!(found, [(None, Some("TS2322")), (Some("w"), Some("test")), (None, Some("music"))]);
}
