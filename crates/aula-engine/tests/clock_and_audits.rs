//! The narration clock and the layout audits: their rules and messages.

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
    let options = Options { lint: sink.is_none(), text: Some(text_with(between)) };
    let mut s = Chapter::new(&meta(), 1, 2, theme(), options, sink);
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
    let count = Rc::new(RefCell::new(0));
    let options = Options { lint: false, text: Some(text_of()) };
    let mut s = Chapter::new(&meta(), 1, 2, theme(), options, Some(Box::new(Count(count.clone()))));
    written(&mut s, &|s| s.play(&here!(), fade_in(&label("label", 21.0)))).unwrap();
    // round(240000/24000*15)
    assert_eq!(*count.borrow(), 150);
    assert_eq!(s.frames_drawn(), 150);
}

/// Runs `body` twice, as the build does: the text pass, then the render pass.
fn two_passes(body: &dyn Fn(&mut Chapter)) -> Chapter {
    let mut t = Chapter::text_pass(1, 2, theme());
    body(&mut t);
    let options = Options { lint: true, text: Some(t.text().clone()) };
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
    let s = run(None, &|s| {
        let note = label("cash", 21.0);
        s.play(&here!(), fade_in(&note));
        s.play(&here!(), fade_out(&note));
    });
    let lines = layout(&s);
    assert!(lines.iter().any(|l| l.contains("brief: \"cash\" visible")), "{lines:#?}");
}

/// What [`Gaps`] saw on each frame where the chapter number is drawn: the gap from the end of
/// the title to the number, and the opacity of the number.
type Seen = Rc<RefCell<Vec<(f64, f64)>>>;

/// A sink that measures the gap between the docked title `heading` and the number `01 / 01`.
struct Gaps {
    heading: &'static str,
    seen: Seen,
}
impl FrameSink for Gaps {
    fn frame(&mut self, mobjects: &[Mob]) {
        let all: Vec<Mob> = mobjects.iter().flat_map(Mob::family).collect();
        // A text keeps no spaces. The kicker of the card has the same text as the number, at
        // `kicker_size`; the number has `number_size`.
        let find = |s: &str, size: Option<f64>| {
            let s = s.replace(' ', "");
            let sized = |m: &Mob| size.is_none_or(|size| (m.font_size() - size).abs() < 1.0);
            all.iter().find(|m| m.is_text() && m.text() == s && sized(m)).cloned()
        };
        if let (Some(title), Some(number)) =
            (find(self.heading, None), find("01 / 01", Some(theme().number_size)))
            && number.drawn_fill_opacity() > 0.0
        {
            let gap = number.left() - title.right();
            self.seen.borrow_mut().push((gap, number.drawn_fill_opacity()));
        }
    }
}

#[test]
fn the_number_keeps_its_gap_while_a_long_heading_docks() {
    // 28 characters at the default theme sizes (issue #333).
    const HEADING: &str = "A buffer for each column set";
    let body = |s: &mut Chapter| {
        s.header(&here!(), Header { heading: HEADING, metaphor: "a sheet" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.say(&here!(), "It then restarts.").unwrap();
        s.open(&here!(), "the second line rises").unwrap();
        s.finish().unwrap();
    };
    let mut t = Chapter::text_pass(1, 2, theme());
    body(&mut t);
    let mut narration = meta();
    narration.cues[0].text = format!("{HEADING}.");
    let seen: Seen = Rc::default();
    let options = Options { lint: false, text: Some(t.text().clone()) };
    let sink = Gaps { heading: HEADING, seen: seen.clone() };
    let mut s = Chapter::new(&narration, 1, 2, theme(), options, Some(Box::new(sink)));
    body(&mut s);
    let seen = seen.borrow();
    // The docking frames, where the number fades in.
    let docking = seen.iter().filter(|(_, opacity)| *opacity < 0.999).count();
    assert!(docking >= 3, "only {docking} docking frames: {seen:?}");
    for (gap, opacity) in seen.iter() {
        assert!(
            *gap > 0.25,
            "the number is {gap:.3} after the title at opacity {opacity:.2}: {seen:?}"
        );
    }
}
