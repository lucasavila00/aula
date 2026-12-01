//! The narration clock and the layout audits: their rules and messages.

use std::cell::RefCell;
use std::rc::Rc;

use aula_core::anim::{animate, fade_in, fade_out};
use aula_core::code::{Background, CodeOptions, Panel, code};
use aula_core::color::WHITE;
use aula_core::shapes::{ArrowOpts, arrow, rectangle};
use aula_core::text::text;
use aula_core::{Color, Mob};
use aula_engine::narration::{self, Cue, Word};
use aula_engine::{
    Chapter, ChapterText, Diagnostic, FrameSink, Header, Narration, Options, Theme, Timed,
};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

/// A two-chapter narration at 24 kHz: chapter 0 is a 2 s title, chapter 1 has a
/// heading cue (2 s) and one paragraph cue with word timings, 10 s in all.
fn meta() -> Narration {
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        text: text.into(),
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    let words = [
        ("A", 0, 100000),
        ("line", 2, 110000),
        ("ends", 7, 130000),
        ("there", 12, 150000),
        ("It", 19, 190000),
        ("then", 22, 200000),
        ("restarts", 27, 220000),
    ]
    .map(|(text, char, start_frame)| Word { text: text.into(), char, start_frame })
    .to_vec();
    Narration {
        sample_rate: 24000.0,
        duration_seconds: 12.0,
        chapters: vec![
            narration::Chapter { first_cue: 0, start_frame: 0, end_frame: 48000 },
            narration::Chapter { first_cue: 1, start_frame: 48000, end_frame: 288000 },
        ],
        cues: vec![
            cue("Title.", 0, 2400, 40000, vec![]),
            cue("A heading.", 48000, 50000, 90000, vec![]),
            cue("A line ends there. It then restarts.", 96000, 100000, 280000, words),
        ],
    }
}

fn label(content: &str, size: f64) -> Mob {
    text(content, size, WHITE, false)
}

fn theme() -> Theme {
    Theme {
        background: Color::hex("#000000"),
        heading: WHITE,
        accent: WHITE,
        docked: WHITE,
        heading_size: 52.0,
        kicker_size: 20.0,
        docked_size: 24.0,
        number_size: 16.0,
    }
}

struct Count(Rc<RefCell<usize>>);
impl FrameSink for Count {
    fn frame(&mut self, _: &[Mob]) {
        *self.0.borrow_mut() += 1;
    }
}

/// The chapter of `meta()`: the heading, then one paragraph of two `say`
/// rows. `between` runs after the first `say` ("A line ends there.").
/// Returns what `finish` returned.
fn written(s: &mut Chapter, between: &dyn Fn(&mut Chapter)) -> Result<(), Diagnostic> {
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "something appears").unwrap();
    between(s);
    s.say(&here!(), "It then restarts.").unwrap();
    s.open(&here!(), "the second line rises").unwrap();
    s.finish()
}

fn text_with(between: &dyn Fn(&mut Chapter)) -> ChapterText {
    let mut s = Chapter::text_pass(1, 2, theme());
    written(&mut s, between).unwrap();
    s.text().clone()
}

fn text_of() -> ChapterText {
    text_with(&|_| {})
}

/// Runs `between` in the render pass of [`written`] (lint mode unless `sink`).
fn run(sink: Option<Box<dyn FrameSink>>, between: &dyn Fn(&mut Chapter)) -> Chapter {
    let (s, finished) = run_finish(sink, between);
    finished.unwrap();
    s
}

/// [`run`], returning what `finish` returned.
fn run_finish(
    sink: Option<Box<dyn FrameSink>>,
    between: &dyn Fn(&mut Chapter),
) -> (Chapter, Result<(), Diagnostic>) {
    let options =
        Options { fps: 15.0, lint: sink.is_none(), text: Some(text_with(between)), partial: false };
    let mut s = Chapter::new(&meta(), 1, theme(), options, sink).unwrap();
    let finished = written(&mut s, between);
    (s, finished)
}

fn layout(s: &Chapter) -> Vec<String> {
    s.report()
        .iter()
        .filter(|d| !d.message.contains("after its first word"))
        .map(|d| d.message.clone())
        .collect()
}

#[test]
fn chapter_has_exactly_its_frames() {
    for fps in [15.0, 5.0] {
        let count = Rc::new(RefCell::new(0));
        let options = Options { fps, lint: false, text: Some(text_of()), partial: false };
        let mut s =
            Chapter::new(&meta(), 1, theme(), options, Some(Box::new(Count(count.clone()))))
                .unwrap();
        written(&mut s, &|s| s.play(&here!(), fade_in(&label("label", 21.0)))).unwrap();
        // round(288000/24000*fps) - round(48000/24000*fps)
        let expected = (12.0 * fps).round() as usize - (2.0 * fps).round() as usize;
        assert_eq!(*count.borrow(), expected);
        assert_eq!(s.frames_drawn(), expected);
    }
}

/// Runs `body` twice, as the build does: the text pass, then the render pass.
fn two_passes(body: &dyn Fn(&mut Chapter)) -> Chapter {
    let mut t = Chapter::text_pass(1, 2, theme());
    body(&mut t);
    let options = Options { fps: 15.0, lint: true, text: Some(t.text().clone()), partial: false };
    let mut s = Chapter::new(&meta(), 1, theme(), options, None).unwrap();
    body(&mut s);
    s
}

#[test]
fn code_below_a_say_starts_on_its_first_word() {
    let start = std::cell::Cell::new(0.0);
    two_passes(&|s| {
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.say(&here!(), "It then restarts.").unwrap();
        start.set(s.time());
        s.show(&here!(), "the second line appears").unwrap();
        s.finish().unwrap();
    });
    // "It" at sample 190000 is frame round(118.75) = 119; the chapter starts at frame 30.
    assert!((start.get() - (119.0 - 30.0) / 15.0).abs() < 1e-9, "{}", start.get());
}

#[test]
fn the_text_pass_collects_script_and_storyboard() {
    let text = text_of();
    assert_eq!(text.heading, "A heading");
    assert_eq!(text.metaphor, "a sheet");
    let p = &text.paragraphs[0];
    assert_eq!(p.text(), "A line ends there. It then restarts.");
    assert_eq!(p.moves.len(), 2);
    assert!(p.moves[0].done && !p.moves[1].done);
    assert_eq!(p.moves[1].say, 1);
    assert_eq!(text.open_moves().len(), 1);
    assert!(text.place.unwrap().file.ends_with("clock_and_audits.rs"));
}

#[test]
fn late_code_is_reported_at_its_say() {
    // "It" (frame 119, 5.9 s) comes while the 6 s hold runs; the play after it is late.
    let s = two_passes(&|s| {
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.hold(&here!(), 6.0);
        s.say(&here!(), "It then restarts.").unwrap();
        s.show(&here!(), "the label appears").unwrap();
        s.play(&here!(), fade_in(&label("label", 21.0)));
        s.finish().unwrap();
    });
    assert!(s.report().iter().any(|d| d.message.contains("starts 2.")), "{:?}", s.report());
}

#[test]
fn a_play_that_changes_a_group_and_its_member_warns_at_its_line() {
    // The line of `here!()` in the first play.
    let line = line!() + 6;
    let s = run(None, &|s| {
        let label = label("label", 21.0);
        let group = Mob::group([rectangle(2.0, 1.0), label.clone()]);
        s.add(&group);
        s.play(
            &here!(),
            vec![
                animate(&group, |g| {
                    g.scale(0.5);
                }),
                animate(&label, |l| {
                    l.set_color(WHITE);
                }),
            ],
        );
        // Two members of one group are not one object.
        let (a, b) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0));
        s.add(&Mob::group([a.clone(), b.clone()]));
        s.play(
            &here!(),
            vec![
                animate(&a, |m| {
                    m.shift([0.5, 0.0]);
                }),
                fade_out(&b),
            ],
        );
    });
    let warnings: Vec<_> =
        s.report().iter().filter(|d| d.message.contains("same object")).collect();
    assert_eq!(warnings.len(), 1, "{:#?}", s.report());
    assert_eq!(warnings[0].location.as_ref().map(|l| l.line), Some(line));
    assert_eq!(
        warnings[0].message,
        "animations 1 and 2 of this play change the same object: animation 2 wins for it, and the change of animation 1 is lost there"
    );
}

#[test]
fn overrun_fails() {
    let (_, finished) = run_finish(None, &|s| s.hold(&here!(), 20.0));
    let error = finished.unwrap_err();
    assert!(error.message.contains("overran its narration"), "{error:?}");
}

#[test]
fn stale_narration_fails() {
    let mut text = text_of();
    text.paragraphs[0].says[1].text.push_str(" More.");
    let options = Options { fps: 15.0, lint: true, text: Some(text), partial: false };
    let Err(error) = Chapter::new(&meta(), 1, theme(), options, None) else {
        panic!("a stale narration must fail");
    };
    assert!(error.message.contains("older than the text"), "{error:?}");
}

/// Plays `objects` in after "A line ends there.", holds 2 s, and returns the LAYOUT lines.
fn audit(objects: Vec<Mob>) -> Vec<String> {
    let s = run(None, &|s| {
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>().run_time(0.5));
        s.hold(&here!(), 2.0);
    });
    layout(&s)
}

#[test]
fn clean_frame_has_no_warnings() {
    let big = rectangle(9.0, 4.0).move_to([0.0, 0.0]);
    assert!(audit(vec![big, label("label", 21.0).move_to([0.0, 0.0])]).is_empty());
}

#[test]
fn messages_name_the_chapter_line() {
    let s = run(None, &|s| {
        let objects = [rectangle(9.0, 4.0), label("edge", 21.0).move_to([7.0, -1.5])];
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>().run_time(0.5));
        s.hold(&here!(), 2.0);
    });
    assert!(!s.report().is_empty());
    assert!(
        s.report().iter().all(|d| d
            .location
            .as_ref()
            .is_some_and(|l| l.file.ends_with("clock_and_audits.rs") && l.line > 0)),
        "{:#?}",
        s.report()
    );
}

#[test]
fn text_rules() {
    let lines = audit(vec![
        rectangle(9.0, 4.0),
        label("tiny", 10.0).move_to([0.0, -1.0]),
        label("edge", 21.0).move_to([7.0, -1.5]),
    ]);
    let want = ["tiny text (10): \"tiny\"", "off-frame: \"edge\""];
    for w in want {
        assert!(lines.iter().any(|l| l.ends_with(w)), "missing {w:?} in {lines:#?}");
    }
}

#[test]
fn overlap_and_crossings() {
    let lines = audit(vec![
        rectangle(9.0, 4.0),
        label("cash", 21.0).move_to([0.0, 1.0]),
        label("debt", 21.0).move_to([0.1, 1.05]),
        arrow([-3.0, -1.0], [3.0, -1.0], ArrowOpts::default()),
        label("bonds", 21.0).move_to([0.0, -1.0]),
    ]);
    for w in ["text overlap: \"cash\" / \"debt\"", "arrow crosses text: \"bonds\""] {
        assert!(lines.iter().any(|l| l.ends_with(w)), "missing {w:?} in {lines:#?}");
    }
}

/// A code block with a long line 1 and a short line 2 (no line numbers), centred on the origin.
fn code_block() -> Mob {
    let line = |s: &str| vec![(s.to_string(), WHITE)];
    let panel = Panel {
        buff: 0.3,
        fill: Color::hex("#222222"),
        fill_opacity: 1.0,
        stroke: WHITE,
        stroke_width: 1.0,
        corner_radius: 0.2,
    };
    let options = CodeOptions {
        font_size: 24.0,
        line_spacing: 0.5,
        line_numbers: None,
        background: Background::Rectangle,
        panel,
    };
    code(&[line("export default defineChapter({"), line("f(x)")], &options)
}

#[test]
fn a_label_in_the_empty_space_of_a_code_line_does_not_overlap() {
    let block = code_block();
    let lines = block.child(1);
    let second = lines.child(1);
    // Right of the short line 2, below the long line 1: inside the bounds of the code text.
    let tag = label("tag", 18.0).next_to(&second, aula_core::RIGHT, 0.5);
    assert!(tag.right() < lines.right(), "the tag must be inside the code text");
    assert!(audit(vec![block.clone(), tag]).iter().all(|l| !l.contains("text overlap")));
    // On the characters of line 2: an overlap.
    let over = label("over", 18.0).move_to_mob(&second);
    let found = audit(vec![block, over]);
    assert!(found.iter().any(|l| l.contains("text overlap")), "{found:#?}");
}

#[test]
fn brief() {
    let s = run(None, &|s| {
        let note = label("cash", 21.0);
        s.play(&here!(), fade_in(&note));
        s.play(&here!(), fade_out(&note));
    });
    let lines = layout(&s);
    assert!(lines.iter().any(|l| l.contains("brief: \"cash\" visible")), "{lines:#?}");
}
