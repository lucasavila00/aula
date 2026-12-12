//! The `embed` row: a prepared clip between two `say` rows. The narration is silent for the clip
//! and `EMBED_TAIL` frames, as a wait of the narration; the picture holds the same frames.

use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

use aula_core::Mob;
use aula_core::color::BLACK;
use aula_engine::narration::{Cue, Sentence, Word};
use aula_engine::{
    Chapter, Diagnostic, EMBED_TAIL, EmbedKind, FrameSink, Header, Narration, Options, Severity,
};

macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

/// The narration of chapter 1 at 24 kHz: a heading cue, and a paragraph cue of two says. The
/// words of the second say start at sample 142000 (frame 89).
fn narration() -> Narration {
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_engine::words("A line ends there. It then restarts.")
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue("A line ends there. It then restarts.", 48000, 52000, 232000, words),
        ],
    }
}

struct Count(Rc<RefCell<usize>>);
impl FrameSink for Count {
    fn frame(&mut self, _: &[Mob], _: Option<i64>, _: &HashSet<usize>) {
        *self.0.borrow_mut() += 1;
    }
}

fn clip(seconds: f64) -> aula_engine::ClipFile {
    Ok((EmbedKind::Video, seconds))
}

/// The chapter: a heading, then a paragraph with a say and its `body`, then the second say.
fn written(
    s: &mut Chapter,
    first: &str,
    body: &dyn Fn(&mut Chapter) -> Result<(), Diagnostic>,
) -> Result<(), Diagnostic> {
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), first).unwrap();
    body(s)?;
    s.say(&here!(), "It then restarts.").unwrap();
    s.open(&here!(), "the second line rises", Some("25%")).unwrap();
    s.finish()
}

fn render(
    body: &dyn Fn(&mut Chapter) -> Result<(), Diagnostic>,
    sink: Option<Box<dyn FrameSink>>,
) -> Chapter {
    let options = Options { lint: sink.is_none() };
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, options, sink);
    written(&mut s, "A line ends there.", body).unwrap();
    s
}

#[test]
fn the_clip_is_a_wait_of_the_narration_before_the_next_say() {
    let count = Rc::new(RefCell::new(0));
    let s = render(
        &|s| s.embed(&here!(), "a clip plays", "clips/a.mp4", None, clip(2.0)),
        Some(Box::new(Count(count.clone()))),
    );
    // 120 frames of clip and the tail (15 frames).
    assert_eq!(s.waits(), vec![(142000, 135 * 400)]);
    assert_eq!(s.narration().end_frame, 240000 + 135 * 400);
    let played = s.played();
    assert_eq!(played.len(), 1);
    assert_eq!((played[0].path.as_str(), played[0].kind), ("clips/a.mp4", EmbedKind::Video));
    assert_eq!((played[0].start, played[0].frames), (142000, 120));
    // The picture holds the same frames: round(240000 / 24000 * 60) and the wait.
    assert_eq!(*count.borrow(), 600 + 135);
}

#[test]
fn the_next_say_starts_after_the_tail() {
    let s = render(&|s| s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)), None);
    let after = s.narration();
    // The words of the second say come later by the clip and the tail.
    assert_eq!(after.cues[1].words[4].start_frame, 142000 + (60 + EMBED_TAIL) * 400);
    assert_eq!(after.cues[1].words[3].start_frame, 102000);
}

#[test]
fn a_move_longer_than_the_say_ends_before_the_clip() {
    let s = render(
        &|s| {
            s.show(&here!(), "a long move", Some("6s")).unwrap();
            s.hold(&here!(), Some(1.0)).unwrap();
            s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0))
        },
        None,
    );
    // The say starts on frame 130 and the next say on frame 355: the move ends on frame 490.
    let waits = s.waits();
    assert_eq!(waits.len(), 2);
    assert_eq!(waits[0], (142000, (130 + 360 - 355) * 400));
    assert_eq!(waits[1], (142000, 75 * 400));
    let played = s.played();
    assert_eq!(played[0].start, 142000 + waits[0].1);
}

#[test]
fn the_clip_length_is_rounded_up_to_a_frame() {
    let frames = |seconds: f64| {
        let mut s = Chapter::order_pass(1, 2, BLACK);
        written(&mut s, "A line ends there.", &|s| {
            s.embed(&here!(), "a clip", "a.mp4", None, clip(seconds))
        })
        .unwrap();
        s.text().paragraphs[0].embeds[0].frames
    };
    assert_eq!(frames(2.0), 120);
    assert_eq!(frames(0.2), 12);
    assert_eq!(frames(2.01), 121);
    assert_eq!(frames(0.0001), 1);
}

#[test]
fn the_text_pass_has_the_embeds_with_their_say() {
    let mut s = Chapter::text_pass(1, 2);
    written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a sound plays", "a.wav", Some("a.png"), Ok((EmbedKind::Sound, 1.5)))
    })
    .unwrap();
    let embed = &s.text().paragraphs[0].embeds[0];
    assert_eq!((embed.say, embed.frames, embed.kind), (0, 90, EmbedKind::Sound));
    assert_eq!(embed.image.as_deref(), Some("a.png"));
    assert!(s.text().markdown().contains("> embed: a sound plays (a.wav, 1.5 s)"));
}

#[test]
fn an_embed_before_a_say_is_an_error() {
    let mut s = Chapter::order_pass(1, 2, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    let error = s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)).unwrap_err();
    assert_eq!(error.message, "embed: called before the first say of its paragraph");
}

#[test]
fn a_second_embed_after_one_say_is_an_error() {
    let mut s = Chapter::order_pass(1, 2, BLACK);
    let error = written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)).unwrap();
        s.embed(&here!(), "another clip", "b.mp4", None, clip(1.0))
    })
    .unwrap_err();
    assert_eq!(error.message, "embed: the say above already has an embed");
}

#[test]
fn a_move_after_an_embed_is_an_error() {
    let mut s = Chapter::order_pass(1, 2, BLACK);
    let error = written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)).unwrap();
        s.show(&here!(), "a move", Some("25%"))
    })
    .unwrap_err();
    assert_eq!(error.message, "show: the say above has an embed");
}

#[test]
fn a_file_problem_is_an_error_at_the_embed_and_the_chapter_goes_on() {
    let mut s = Chapter::text_pass(1, 2);
    written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, Err("embed: no file clips/a.mp4".into()))
    })
    .unwrap();
    let problems = s.problems();
    assert_eq!(problems.len(), 1);
    assert_eq!(problems[0].message, "embed: no file clips/a.mp4");
    assert_eq!(problems[0].severity, Severity::Error);
    assert!(problems[0].location.is_some());
}

#[test]
fn a_say_that_does_not_end_a_sentence_is_a_warning() {
    let warnings = |first: &str| {
        let mut s = Chapter::order_pass(1, 2, BLACK);
        written(&mut s, first, &|s| s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0))).unwrap();
        s.report().iter().map(|d| d.message.clone()).collect::<Vec<_>>()
    };
    assert!(warnings("A line ends there.").is_empty());
    assert!(warnings("Watch the clip.").is_empty());
    assert_eq!(warnings("A line ends,"), vec!["embed: the say above does not end a sentence"]);
}

#[test]
fn an_embed_after_the_last_say_waits_at_the_end_of_the_speech() {
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, Options { lint: true }, None);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)).unwrap();
    s.finish().unwrap();
    assert_eq!(s.waits(), vec![(232000, 75 * 400)]);
    assert_eq!(s.played()[0].start, 232000);
}

#[test]
fn the_clip_plays_before_the_samples_of_the_next_sentence() {
    // The samples of each sentence start 150 ms (3600 samples) before its first word: the margin
    // before its first sound. The clip comes before that margin, not between it and the word.
    let mut n = narration();
    n.cues[1].sentences = vec![
        Sentence { word: 0, start_frame: 52000 - 3600 },
        Sentence { word: 4, start_frame: 142000 - 3600 },
    ];
    let mut s = Chapter::new(&n, 1, 2, BLACK, Options { lint: true }, None);
    written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, clip(2.0))
    })
    .unwrap();
    assert_eq!(s.waits(), vec![(142000 - 3600, 135 * 400)]);
    assert_eq!(s.played()[0].start, 142000 - 3600);
    // The next sentence comes after the clip and the tail, with its margin.
    assert_eq!(s.narration().cues[1].words[4].start_frame, 142000 + 135 * 400);
}
