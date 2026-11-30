//! The narration clock and the layout audits: their rules and messages.

use std::cell::RefCell;
use std::rc::Rc;

use lonim_core::anim::{fade_in, fade_out};
use lonim_core::color::WHITE;
use lonim_core::mobject::{Component, Kind};
use lonim_core::shapes::{ArrowOpts, arrow, line, rectangle};
use lonim_core::text::text;
use lonim_core::{Color, Mob};
use lonim_engine::{
    Chapter, Diagnostic, FrameSink, Meta, Options, Paragraph, Scene, SectionText, Theme, Timed,
};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        lonim_engine::Place::new(file!(), line!(), column!())
    };
}

/// A two-section narration at 24 kHz: section 0 is a 2 s title, section 1 has a
/// heading cue (2 s) and one paragraph cue with word timings, 10 s in all.
fn meta() -> Meta {
    let json = r#"{
      "sample_rate": 24000,
      "sections": [
        {"first_cue": 0, "start_frame": 0, "end_frame": 48000},
        {"first_cue": 1, "start_frame": 48000, "end_frame": 288000}
      ],
      "cues": [
        {"text": "Title.", "start_frame": 0, "speech_start_frame": 2400, "end_frame": 40000},
        {"text": "A heading.", "start_frame": 48000, "speech_start_frame": 50000, "end_frame": 90000},
        {"text": "A bank owns loans. It owes deposits.", "start_frame": 96000,
         "speech_start_frame": 100000, "end_frame": 280000,
         "words": [
           {"text": "A", "char": 0, "start_frame": 100000},
           {"text": "bank", "char": 2, "start_frame": 110000},
           {"text": "owns", "char": 7, "start_frame": 130000},
           {"text": "loans", "char": 12, "start_frame": 150000},
           {"text": "It", "char": 19, "start_frame": 190000},
           {"text": "owes", "char": 22, "start_frame": 200000},
           {"text": "deposits", "char": 27, "start_frame": 220000}
         ]}
      ]
    }"#;
    Meta::parse(json).unwrap()
}

fn label(content: &str, size: f64) -> Mob {
    let t = text(content, size, WHITE, false);
    if let Kind::Text(info) = &mut t.node_mut().kind {
        info.source = Some(content.to_string());
    }
    t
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

/// The section of `meta()` as a scene: the heading, then one paragraph of two `say`
/// rows. `between` runs after the first `say` ("A bank owns loans.").
/// Returns what `finish` returned.
fn written(s: &mut Scene, labels: &[&str], between: &dyn Fn(&mut Scene)) -> Result<(), Diagnostic> {
    s.chapter(&here!(), Chapter { heading: "A heading", metaphor: "a sheet" }).unwrap();
    s.paragraph(
        &here!(),
        Paragraph { sources: &["a.md"], mechanism: "loans and deposits", labels },
    )
    .unwrap();
    s.say(&here!(), "A bank owns loans.").unwrap();
    s.show(&here!(), "something appears").unwrap();
    between(s);
    s.say(&here!(), "It owes deposits.").unwrap();
    s.todo(&here!(), "the deposits block rises").unwrap();
    s.finish()
}

fn text_with(labels: &[&str], between: &dyn Fn(&mut Scene)) -> SectionText {
    let mut s = Scene::text_pass(1, 2, theme());
    written(&mut s, labels, between).unwrap();
    s.text().clone()
}

fn text_of(labels: &[&str]) -> SectionText {
    text_with(labels, &|_| {})
}

/// Runs `between` in the render pass of [`written`] (lint mode unless `sink`).
fn run(
    labels: &[&str],
    cues: Option<&str>,
    sink: Option<Box<dyn FrameSink>>,
    between: &dyn Fn(&mut Scene),
) -> Scene {
    let (s, finished) = run_finish(labels, cues, sink, between);
    finished.unwrap();
    s
}

/// [`run`], returning what `finish` returned.
fn run_finish(
    labels: &[&str],
    cues: Option<&str>,
    sink: Option<Box<dyn FrameSink>>,
    between: &dyn Fn(&mut Scene),
) -> (Scene, Result<(), Diagnostic>) {
    let options = Options {
        fps: 15.0,
        lint: sink.is_none(),
        cues: cues.map(String::from),
        text: Some(text_with(labels, between)),
    };
    let mut s = Scene::new(&meta(), 1, theme(), options, sink).unwrap();
    let finished = written(&mut s, labels, between);
    (s, finished)
}

const ALL: &[&str] = &[
    "loans",
    "cash",
    "debt",
    "bonds",
    "stock",
    "x0",
    "x1",
    "x2",
    "x3",
    "x4",
    "x5",
    "x6",
    "x7",
    "tiny",
    "edge",
    "raw",
    "one two three four",
    "owns loans it",
];

fn layout(s: &Scene) -> Vec<String> {
    s.report().iter().filter(|d| d.code != "W-LINT-LATE").map(|d| d.message.clone()).collect()
}

#[test]
fn section_has_exactly_its_frames() {
    for fps in [15.0, 5.0] {
        let count = Rc::new(RefCell::new(0));
        let options = Options { fps, lint: false, cues: None, text: Some(text_of(&["loans"])) };
        let mut s =
            Scene::new(&meta(), 1, theme(), options, Some(Box::new(Count(count.clone())))).unwrap();
        written(&mut s, &["loans"], &|s| s.play(&here!(), fade_in(&label("loans", 21.0)))).unwrap();
        // round(288000/24000*fps) - round(48000/24000*fps)
        let expected = (12.0 * fps).round() as usize - (2.0 * fps).round() as usize;
        assert_eq!(*count.borrow(), expected);
        assert_eq!(s.frames_drawn(), expected);
    }
}

/// Runs `scene` twice, as the build does: the text pass, then the render pass.
fn two_passes(scene: &dyn Fn(&mut Scene)) -> Scene {
    let mut t = Scene::text_pass(1, 2, theme());
    scene(&mut t);
    let options = Options { fps: 15.0, lint: true, cues: None, text: Some(t.text().clone()) };
    let mut s = Scene::new(&meta(), 1, theme(), options, None).unwrap();
    scene(&mut s);
    s
}

#[test]
fn code_below_a_say_starts_on_its_first_word() {
    let start = std::cell::Cell::new(0.0);
    two_passes(&|s| {
        s.chapter(&here!(), Chapter { heading: "A heading", metaphor: "a sheet" }).unwrap();
        s.paragraph(&here!(), Paragraph { sources: &["a.md"], mechanism: "m", labels: ALL })
            .unwrap();
        s.say(&here!(), "A bank owns loans.").unwrap();
        s.say(&here!(), "It owes deposits.").unwrap();
        start.set(s.time());
        s.show(&here!(), "deposits appear").unwrap();
        s.finish().unwrap();
    });
    // "It" at sample 190000 is frame round(118.75) = 119; the section starts at frame 30.
    assert!((start.get() - (119.0 - 30.0) / 15.0).abs() < 1e-9, "{}", start.get());
}

#[test]
fn the_text_pass_collects_script_and_storyboard() {
    let text = text_of(&["loans"]);
    assert_eq!(text.heading, "A heading");
    assert_eq!(text.metaphor, "a sheet");
    let p = &text.paragraphs[0];
    assert_eq!(p.text(), "A bank owns loans. It owes deposits.");
    assert_eq!(p.sources, ["a.md"]);
    assert_eq!(p.moves.len(), 2);
    assert!(p.moves[0].done && !p.moves[1].done);
    assert_eq!(p.moves[1].say, Some(1));
    assert_eq!(text.todos().len(), 1);
    assert!(text.place.unwrap().file.ends_with("clock_and_audits.rs"));
}

#[test]
fn late_code_is_reported_at_its_say() {
    // "It" (frame 119, 5.9 s) comes while the 6 s hold runs; the play after it is late.
    let s = two_passes(&|s| {
        s.chapter(&here!(), Chapter { heading: "A heading", metaphor: "a sheet" }).unwrap();
        s.paragraph(&here!(), Paragraph { sources: &["a.md"], mechanism: "m", labels: ALL })
            .unwrap();
        s.say(&here!(), "A bank owns loans.").unwrap();
        s.hold(&here!(), 6.0);
        s.say(&here!(), "It owes deposits.").unwrap();
        s.show(&here!(), "loans appear").unwrap();
        s.play(&here!(), fade_in(&label("loans", 21.0)));
        s.finish().unwrap();
    });
    assert!(
        s.report().iter().any(|d| d.code == "W-LINT-LATE" && d.message.contains("starts 2.")),
        "{:?}",
        s.report()
    );
}

#[test]
fn overrun_fails() {
    let (_, finished) = run_finish(ALL, None, None, &|s| s.hold(&here!(), 20.0));
    let error = finished.unwrap_err();
    assert_eq!(error.code, "E-SCENE-OVERRUN", "{error:?}");
    assert!(error.message.contains("overran its narration"), "{error:?}");
}

#[test]
fn stale_narration_fails() {
    let mut text = text_of(ALL);
    text.paragraphs[0].says[1].text.push_str(" More.");
    let options = Options { fps: 15.0, lint: true, cues: None, text: Some(text) };
    let Err(error) = Scene::new(&meta(), 1, theme(), options, None) else {
        panic!("a stale narration must fail");
    };
    assert_eq!(error.code, "E-NARRATION-STALE", "{error:?}");
    assert!(error.message.contains("out of date"), "{error:?}");
}

#[test]
fn cue_window_draws_only_its_cues() {
    let count = Rc::new(RefCell::new(0));
    let s = run(ALL, Some("1"), Some(Box::new(Count(count.clone()))), &|_| {});
    // cue 1 starts at sample 96000 (frame 60, section frame 30) and runs to the end (150).
    assert_eq!(*count.borrow(), 150 - 30);
    assert_eq!(s.window_start(), Some(2.0));
}

/// Plays `objects` in after "A bank owns loans.", holds 2 s, and returns the LAYOUT lines.
fn audit_with(labels: &[&str], objects: Vec<Mob>) -> Vec<String> {
    let s = run(labels, None, None, &|s| {
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>().run_time(0.5));
        s.hold(&here!(), 2.0);
    });
    layout(&s)
}

fn audit(objects: Vec<Mob>) -> Vec<String> {
    audit_with(ALL, objects)
}

#[test]
fn clean_frame_has_no_warnings() {
    let big = rectangle(9.0, 4.0).move_to([0.0, 0.0]);
    assert!(audit(vec![big, label("loans", 21.0).move_to([0.0, 0.0])]).is_empty());
}

#[test]
fn messages_name_the_scene_line() {
    let s = run(ALL, None, None, &|s| {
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
fn labels_must_be_in_the_paragraph() {
    let lines = audit_with(&["loans"], vec![rectangle(9.0, 4.0), label("cash", 21.0)]);
    assert!(
        lines.iter().any(|l| l.ends_with("label not in the paragraph's labels: 'cash'")),
        "{lines:#?}"
    );
}

#[test]
fn text_rules() {
    let lines = audit(vec![
        rectangle(9.0, 4.0),
        label("one two three four", 21.0).move_to([0.0, 1.5]),
        label("owns loans it", 21.0).move_to([0.0, 0.5]),
        text("raw", 21.0, WHITE, false).move_to([0.0, -0.5]),
        label("tiny", 10.0).move_to([0.0, -1.0]),
        label("edge", 21.0).move_to([7.0, -1.5]),
    ]);
    let want = [
        "label over 3 words: 'one two three four'",
        "label repeats narration: 'owns loans it'",
        "raw Text, use kit.T: 'raw'",
        "tiny text (10): 'tiny'",
        "off-frame: 'edge'",
    ];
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
        line([-3.0, 0.0], [3.0, 0.0]),
        label("stock", 21.0).move_to([0.0, 0.0]),
    ]);
    for w in [
        "text overlap: 'cash' / 'debt'",
        "arrow crosses text: 'bonds'",
        "line crosses text: 'stock'",
    ] {
        assert!(lines.iter().any(|l| l.ends_with(w)), "missing {w:?} in {lines:#?}");
    }
}

#[test]
fn arrow_through_box_and_straddle() {
    let node = rectangle(1.0, 1.0).move_to([0.0, -1.0]).mark_node(true);
    let lines = audit(vec![
        rectangle(9.0, 4.0),
        node,
        arrow([-3.0, -1.0], [3.0, -1.0], ArrowOpts::default()),
        label("loans", 21.0).move_to([0.5, -0.5]),
    ]);
    assert!(
        lines.iter().any(|l| l.ends_with("arrow passes through box (0.0, -1.0)")),
        "{lines:#?}"
    );
    assert!(lines.iter().any(|l| l.ends_with("label 'loans' collides with box ''")), "{lines:#?}");
}

#[test]
fn ghosts_duplicates_and_crowds() {
    let mut objects = vec![
        rectangle(9.0, 4.0),
        rectangle(1.0, 1.0).move_to([3.0, 1.0]).set_stroke(WHITE, 4.0, 0.3),
    ];
    objects.push(label("cash", 21.0).move_to([-3.0, 1.5]));
    objects.push(label("cash", 21.0).move_to([3.0, -1.5]));
    for i in 0..8 {
        objects.push(label(&format!("x{i}"), 18.0).move_to([-3.0 + i as f64 * 0.8, -0.5]));
    }
    let lines = audit(objects);
    for w in [
        "ghost at opacity 0.30: 'Rectangle' (remove it, or mark it dim_ok)",
        "duplicate label: 'cash' names two objects",
        "10 labels on screen (max 8): retire some",
    ] {
        assert!(lines.iter().any(|l| l.ends_with(w)), "missing {w:?} in {lines:#?}");
    }
}

#[test]
fn brief_and_small_canvas() {
    let s = run(ALL, None, None, &|s| {
        let note = label("cash", 21.0);
        s.play(&here!(), fade_in(&note));
        s.play(&here!(), fade_out(&note));
    });
    let lines = layout(&s);
    assert!(lines.iter().any(|l| l.contains("brief: 'cash' visible")), "{lines:#?}");
    assert!(
        lines
            .iter()
            // The heading is chrome: only the label counts as canvas.
            .any(|l| l.contains("small canvas 0.6×0.2 (reach 8.0×3.6): scale the diagram up")),
        "{lines:#?}"
    );
}

struct Broken;
impl Component for Broken {
    fn still_problem(&self) -> Option<String> {
        Some("balance sheet is unbalanced (column tops differ by 0.50)".into())
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }
}

#[test]
fn component_problems_on_held_frames() {
    let sheet = Mob::group([rectangle(9.0, 4.0)]).set_component(Rc::new(Broken));
    let lines = audit(vec![sheet]);
    assert!(
        lines
            .iter()
            .any(|l| l
                .ends_with("balance sheet is unbalanced (column tops differ by 0.50) for 2.0s")),
        "{lines:#?}"
    );
}
