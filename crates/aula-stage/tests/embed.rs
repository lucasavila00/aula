//! The `embed` row: a prepared clip between two `say` rows. The narration is silent for the clip
//! and 15 more frames, as a wait of the narration; the picture holds the same frames.

#[macro_use]
mod support;
#[path = "support/waits.rs"]
mod waits;

use std::cell::RefCell;
use std::rc::Rc;

use aula_diagnostic::{Diagnostic, Severity};
use aula_mobject::Mob;
use aula_mobject::color::BLACK;
use aula_stage::{Chapter, FrameSink};
use aula_timing::EmbedKind;
use aula_timing::SayPart;
use aula_timing::narration::Sentence;
use support::narration;
use waits::waits;

struct Count(Rc<RefCell<usize>>);
impl FrameSink for Count {
    fn frame(&mut self, _: &[Mob], _: Option<f64>) {
        *self.0.borrow_mut() += 1;
    }
}

fn clip(seconds: f64) -> aula_stage::ClipFile {
    Ok((EmbedKind::Video, seconds))
}

/// The chapter: a heading, then a paragraph with a say and its `body`, then the second say.
fn written(
    s: &mut Chapter,
    first: &str,
    body: &dyn Fn(&mut Chapter) -> Result<(), Diagnostic>,
) -> Result<(), Diagnostic> {
    s.header(&here!(), vec![SayPart::plain("A heading")], "a sheet", Some("off"));
    s.paragraph(&here!(), vec![], 0.0, None).unwrap();
    s.say(&here!(), vec![SayPart::plain(first)]).unwrap();
    body(s)?;
    s.say(&here!(), vec![SayPart::plain("It then restarts.")]).unwrap();
    s.open(&here!(), "the second line rises", Some("25%")).unwrap();
    s.finish()
}

fn render(
    body: &dyn Fn(&mut Chapter) -> Result<(), Diagnostic>,
    sink: Option<Box<dyn FrameSink>>,
) -> Chapter {
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, sink);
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
    assert_eq!(waits(&s, &narration()), vec![(142000, 135 * 400)]);
    let timeline = s.timeline();
    assert_eq!(timeline.narration.end, 240000 + 135 * 400);
    let clips = timeline.clips;
    assert_eq!(clips.len(), 1);
    assert_eq!((clips[0].path.as_str(), clips[0].kind), ("clips/a.mp4", EmbedKind::Video));
    assert_eq!((clips[0].at, clips[0].frames), (142000, 120));
    // The picture holds the same frames: round(240000 / 24000 * 60) and the wait.
    assert_eq!(*count.borrow(), 600 + 135);
}

#[test]
fn the_next_say_starts_after_the_tail() {
    let s = render(&|s| s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)), None);
    let after = s.timeline().narration;
    // The words of the second say come later by the clip and the tail.
    assert_eq!(after.cues[1].words[4].start, 142000 + (60 + 15) * 400);
    assert_eq!(after.cues[1].words[3].start, 102000);
}

#[test]
fn a_move_longer_than_the_say_ends_before_the_clip() {
    let s = render(
        &|s| {
            s.show(&here!(), "a long move", Some("6s")).unwrap();
            s.wait(&here!(), Some(1.0)).unwrap();
            s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0))
        },
        None,
    );
    // The say starts on frame 130 and the next say on frame 355: the move ends on frame 490.
    let late = (130 + 360 - 355) * 400;
    assert_eq!(waits(&s, &narration()), vec![(142000, late), (142000, 75 * 400)]);
    // The clip plays after the wait for the move.
    assert_eq!(s.timeline().clips[0].at, 142000 + late);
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
    assert_eq!((&*embed.note, &*embed.path), ("a sound plays", "a.wav"));
    assert_eq!(embed.length(), "1.5 s");
}

#[test]
fn a_file_problem_is_an_error_at_the_embed_and_the_chapter_goes_on() {
    let mut s = Chapter::text_pass(1, 2);
    written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, Err("embed: no file clips/a.mp4".into()))
    })
    .unwrap();
    let problems: Vec<_> = s.problems().collect();
    assert_eq!(problems.len(), 1);
    assert_eq!(problems[0].message, "embed: no file clips/a.mp4");
    assert_eq!(problems[0].severity, Severity::Error);
    assert!(problems[0].location.is_some());
}

#[test]
fn an_embed_after_the_last_say_waits_at_the_end_of_the_speech() {
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, None);
    s.header(&here!(), vec![SayPart::plain("A heading")], "a sheet", Some("off"));
    s.paragraph(&here!(), vec![], 0.0, None).unwrap();
    s.say(&here!(), vec![SayPart::plain("A line ends there.")]).unwrap();
    s.say(&here!(), vec![SayPart::plain("It then restarts.")]).unwrap();
    s.embed(&here!(), "a clip", "a.mp4", None, clip(1.0)).unwrap();
    s.finish().unwrap();
    // The speech ends at sample 232000.
    let timeline = s.timeline();
    assert_eq!(timeline.clips[0].at, 232000);
    assert_eq!(timeline.narration.end, 240000 + 75 * 400);
}

#[test]
fn the_clip_plays_before_the_samples_of_the_next_sentence() {
    // The samples of each sentence start 150 ms (3600 samples) before its first word: the margin
    // before its first sound. The clip comes before that margin, not between it and the word.
    let mut n = narration();
    n.cues[1].sentences =
        vec![Sentence { word: 0, start: 52000 - 3600 }, Sentence { word: 4, start: 142000 - 3600 }];
    let mut s = Chapter::new(&n, 1, 2, BLACK, None);
    written(&mut s, "A line ends there.", &|s| {
        s.embed(&here!(), "a clip", "a.mp4", None, clip(2.0))
    })
    .unwrap();
    assert_eq!(waits(&s, &n), vec![(142000 - 3600, 135 * 400)]);
    assert_eq!(s.timeline().clips[0].at, 142000 - 3600);
    // The next sentence comes after the clip and the tail, with its margin.
    assert_eq!(s.timeline().narration.cues[1].words[4].start, 142000 + 135 * 400);
}
