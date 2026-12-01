//! The narration clock (a move fills its say; the longer one wins) and the layout audits of
//! the order pass: their rules and messages.

use std::cell::RefCell;
use std::rc::Rc;

use aula_core::anim::{animate, fade_in, fade_out};
use aula_core::code::{Background, CodeOptions, Panel, code};
use aula_core::color::WHITE;
use aula_core::graphing::{NumberLineOpts, number_line};
use aula_core::shapes::{ArrowOpts, arrow, line, rectangle};
use aula_core::text::text;
use aula_core::{Color, Mob};
use aula_engine::narration::{Cue, Word};
use aula_engine::{
    Chapter, ChapterText, Diagnostic, FrameSink, Header, Narration, Options, Theme, Timed,
};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

/// The narration of chapter 1 at 24 kHz: a heading cue (2 s) and one paragraph cue with word
/// timings, 10 s in all.
fn meta() -> Narration {
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        text: text.into(),
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    let words = [
        ("A", 0, 52000),
        ("line", 2, 62000),
        ("ends", 7, 82000),
        ("there", 12, 102000),
        ("It", 19, 142000),
        ("then", 22, 152000),
        ("restarts", 27, 172000),
    ]
    .map(|(text, char, start_frame)| Word { text: text.into(), char, start_frame })
    .to_vec();
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue("A line ends there. It then restarts.", 48000, 52000, 232000, words),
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
    s.show(&here!(), "something appears", None).unwrap();
    between(s);
    s.say(&here!(), "It then restarts.").unwrap();
    s.open(&here!(), "the second line rises").unwrap();
    s.finish()
}

/// The order pass of [`written`] (`aula check`).
fn order(between: &dyn Fn(&mut Chapter)) -> Chapter {
    let mut s = Chapter::order_pass(1, 2, theme());
    written(&mut s, between).unwrap();
    s
}

fn text_with(between: &dyn Fn(&mut Chapter)) -> ChapterText {
    let mut s = Chapter::text_pass(1, 2, theme());
    written(&mut s, between).unwrap();
    s.text().clone()
}

fn text_of() -> ChapterText {
    text_with(&|_| {})
}

/// Runs `between` in the render pass of [`written`] (lint mode unless `sink`), with the parts
/// of its order pass, and gives what `finish` returned.
fn run_finish(
    sink: Option<Box<dyn FrameSink>>,
    between: &dyn Fn(&mut Chapter),
) -> (Chapter, Result<(), Diagnostic>) {
    let parts = order(between).parts().to_vec();
    let options = Options { lint: sink.is_none(), text: Some(text_with(between)), parts };
    let mut s = Chapter::new(&meta(), 1, 2, theme(), options, sink);
    let finished = written(&mut s, between);
    (s, finished)
}

fn layout(s: &Chapter) -> Vec<String> {
    s.report().iter().map(|d| d.message.clone()).collect()
}

#[test]
fn chapter_has_exactly_its_frames() {
    let count = Rc::new(RefCell::new(0));
    let (s, finished) = run_finish(Some(Box::new(Count(count.clone()))), &|s| {
        s.play(&here!(), fade_in(&label("label", 21.0))).unwrap();
    });
    finished.unwrap();
    // round(240000/24000*15)
    assert_eq!(*count.borrow(), 150);
    assert_eq!(s.frames_drawn(), 150);
}

/// Runs `body` as the build does: the text pass, the order pass, then the render pass.
fn two_passes(body: &dyn Fn(&mut Chapter)) -> Chapter {
    let mut t = Chapter::text_pass(1, 2, theme());
    body(&mut t);
    let mut o = Chapter::order_pass(1, 2, theme());
    body(&mut o);
    let options = Options { lint: true, text: Some(t.text().clone()), parts: o.parts().to_vec() };
    let mut s = Chapter::new(&meta(), 1, 2, theme(), options, None);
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
        s.show(&here!(), "the second line appears", None).unwrap();
        s.finish().unwrap();
    });
    // "It" at sample 142000 is frame round(88.75) = 89.
    assert!((start.get() - 89.0 / 15.0).abs() < 1e-9, "{}", start.get());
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

/// The second of each part's end in the move of the first say, in the render pass.
fn part_ends(between: &dyn Fn(&mut Chapter, &dyn Fn(f64))) -> (Vec<f64>, Chapter) {
    let ends = RefCell::new(vec![]);
    let (s, finished) = run_finish(None, &|s| {
        ends.borrow_mut().clear();
        between(s, &|t| ends.borrow_mut().push(t));
    });
    finished.unwrap();
    (ends.into_inner(), s)
}

#[test]
fn a_move_fills_its_say_and_its_parts_share_it() {
    // "A" starts at sample 52000 (frame 32, ties to even) and "It" at 142000 (frame 89): 57
    // frames, three parts of 19.
    let (ends, s) = part_ends(&|s, end| {
        s.play(&here!(), fade_in(&label("one", 21.0))).unwrap();
        end(s.time());
        s.hold(&here!(), None).unwrap();
        end(s.time());
        s.play(&here!(), fade_in(&label("two", 21.0))).unwrap();
        end(s.time());
    });
    let frames: Vec<i64> = ends.iter().map(|t| (t * 15.0).round() as i64).collect();
    assert_eq!(frames, [51, 70, 89]);
    assert!(s.waits().is_empty());
    assert!(s.report().is_empty(), "{:?}", s.report());
}

#[test]
fn a_long_move_makes_the_narration_wait() {
    let line = line!() + 6;
    let run = |seconds: Option<f64>, plays: usize| {
        two_passes(&|s| {
            s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet" });
            s.paragraph(&here!(), vec![]).unwrap();
            s.say(&here!(), "A line ends there.").unwrap();
            s.show(&here!(), "it grows slowly", seconds).unwrap();
            for _ in 0..plays {
                s.play(&here!(), fade_in(&label("label", 21.0))).unwrap();
            }
            s.say(&here!(), "It then restarts.").unwrap();
            s.finish().unwrap();
        })
    };
    // Its own length: 6 s, and the say has 57 frames: the narration waits 33 frames at "It".
    let s = run(Some(6.0), 1);
    assert_eq!(s.waits(), [(142000, 33 * 1600)]);
    assert!((s.chapter_seconds() - (150.0 + 33.0) / 15.0).abs() < 1e-9);
    let warning = &s.report()[0];
    assert_eq!(warning.message, "the narration waits 2.2 s for this move");
    assert_eq!(warning.location.as_ref().map(|l| l.line), Some(line));
    // The word "It" comes later in the narration on the clock of the picture.
    assert_eq!(s.narration().cues[1].words[4].start_frame, 142000 + 33 * 1600);
    // Ten parts of at least 0.5 s (8 frames) do not fit in 57 frames: the narration waits 23.
    let s = run(None, 10);
    assert_eq!(s.waits(), [(142000, 23 * 1600)]);
    // A short wait is no warning.
    let s = run(Some(4.0), 1);
    assert_eq!(s.waits(), [(142000, 3 * 1600)]);
    assert!(s.report().is_empty());
}

#[test]
fn a_move_has_no_seconds_but_its_own_length() {
    let s = &mut Chapter::order_pass(1, 2, theme());
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label", None).unwrap();
    let played = s.play(&here!(), fade_in(&label("label", 21.0)).run_time(2.0));
    assert!(played.unwrap_err().message.contains("has no runTime"));
    let held = s.hold(&here!(), Some(1.0));
    assert!(held.unwrap_err().message.contains("has no seconds"));
    // A second show under the same say.
    let second = s.show(&here!(), "another label", None);
    assert_eq!(second.unwrap_err().message, "show: the say above already has a move");
}

#[test]
fn a_play_that_changes_a_group_and_its_member_warns_at_its_line() {
    // The line of `here!()` in the first play.
    let line = line!() + 6;
    let s = order(&|s| {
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
        )
        .unwrap();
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
        )
        .unwrap();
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

/// Plays `objects` in after "A line ends there." in the order pass, and returns the LAYOUT
/// lines.
fn audit(objects: Vec<Mob>) -> Vec<String> {
    let s = order(&|s| {
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>()).unwrap();
        s.hold(&here!(), None).unwrap();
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
    let s = order(&|s| {
        let objects = [rectangle(9.0, 4.0), label("edge", 21.0).move_to([7.0, -1.5])];
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>()).unwrap();
        s.hold(&here!(), None).unwrap();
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

/// An axis of `Axes`: a number line from -2 to 2 with a tip and numbers, at `rotation`.
fn axis(length: f64, rotation: f64) -> Mob {
    number_line(&NumberLineOpts {
        x_range: [-2.0, 2.0, 1.0],
        length: Some(length),
        unit_size: 1.0,
        include_ticks: true,
        tick_size: 0.1,
        numbers_with_elongated_ticks: vec![],
        longer_tick_multiple: 2.0,
        exclude_origin_tick: true,
        rotation,
        stroke_width: 2.0,
        color: WHITE,
        include_tip: true,
        tip_width: 0.35,
        tip_height: 0.35,
        include_numbers: true,
        font_size: 24.0,
        label_direction: [0.0, -1.0],
        line_to_number_buff: 0.25,
        num_decimal_places: 0,
        numbers_to_exclude: vec![0.0],
        numbers_to_include: None,
    })
}

#[test]
fn axes_are_not_arrows_but_a_line_with_a_tip_is() {
    let tipped = line([-3.0, -3.0], [3.0, -3.0]);
    assert!(tipped.add_tip(0.35, 0.35, false));
    let lines = audit(vec![
        axis(8.0, 0.0),
        axis(4.0, std::f64::consts::FRAC_PI_2),
        label("x", 21.0).move_to([3.0, 0.0]),
        label("y", 21.0).move_to([0.0, 1.5]),
        tipped,
        label("bonds", 21.0).move_to([0.0, -3.0]),
    ]);
    let crossings: Vec<&String> =
        lines.iter().filter(|l| l.contains("arrow crosses text")).collect();
    assert_eq!(crossings.len(), 1, "{lines:#?}");
    assert!(crossings[0].ends_with("arrow crosses text: \"bonds\""), "{lines:#?}");
}

/// A code block with a long line 1 and a short line 2 (no line numbers).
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
        line_numbers_from: 1,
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
    let s = order(&|s| {
        let note = label("cash", 21.0);
        s.play(&here!(), fade_in(&note)).unwrap();
        s.play(&here!(), fade_out(&note)).unwrap();
    });
    let lines = layout(&s);
    assert_eq!(lines, ["brief: \"cash\" leaves in the move that shows it"]);
}

/// The hooks of the card: the times of the heading cue, and the chrome that `clear` and
/// `canvas` leave.
#[test]
fn the_card_hooks_give_the_heading_cue_and_keep_the_chrome() {
    assert_eq!(Chapter::text_pass(1, 2, theme()).heading_cue(), None);
    let options = Options { lint: true, text: Some(text_of()), parts: vec![0, 0] };
    let mut s = Chapter::new(&meta(), 1, 2, theme(), options, None);
    // Cue 0 speaks from sample 2000 to 42000 at 24 kHz: frames 1 and 26 at 15 fps.
    assert_eq!(s.heading_cue(), Some((1.0 / 15.0, 26.0 / 15.0)));
    let (card, other) = (label("A heading", 24.0), label("other", 21.0));
    s.add(&card);
    s.add(&other);
    s.set_chrome(vec![card.clone()]);
    assert_eq!(s.canvas().children(), vec![other.clone()]);
    assert_eq!(s.mobjects(), vec![other]);
    s.clear_stage();
    assert!(s.mobjects().is_empty());
}
