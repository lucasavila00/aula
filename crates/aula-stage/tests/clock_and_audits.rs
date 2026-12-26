//! The narration clock (a move takes a share of its say; the longer one wins), its facts, and
//! the facts of the stage after each animation of the order pass (#1392). The style rules that
//! read these facts are in `@beff/aula-method`, with their tests.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::anim::{fade_in, fade_out};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::graphing::{NumberLineOpts, number_line};
use aula_mobject::shapes::{ArrowOpts, arrow, line, rectangle};
use aula_mobject::text::text;
use aula_mobject::{Color, Mob};
use aula_stage::narration::{Cue, Word};
use aula_stage::{
    Chapter, ChapterText, Diagnostic, FrameSink, Header, Narration, Options, StageFacts, TextFact,
};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

/// The narration of chapter 1 at 24 kHz: a heading cue (2 s) and one paragraph cue with word
/// timings, 10 s in all.
fn meta() -> Narration {
    meta_of("A line ends there. It then restarts.")
}

/// [`meta`] with the paragraph cue `text`: its 7 words start at the same samples.
fn meta_of(text: &str) -> Narration {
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
    let words = aula_stage::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue(text, 48000, 52000, 232000, words),
        ],
    }
}

fn label(content: &str, size: f64) -> Mob {
    text(content, size, WHITE).expect("the house font")
}

struct Count(Rc<RefCell<usize>>);
impl FrameSink for Count {
    fn frame(&mut self, _: &[Mob], _: Option<i64>) {
        *self.0.borrow_mut() += 1;
    }
}

/// The output times of the tape frames of each move.
struct Tape(Rc<RefCell<Vec<Vec<f64>>>>);
impl FrameSink for Tape {
    fn frame(&mut self, _: &[Mob], _: Option<i64>) {}
    fn retime(&mut self, times: &[f64]) {
        self.0.borrow_mut().push(times.to_vec());
    }
}

/// The chapter of `meta()`: the heading, then one paragraph of two `say`
/// rows. `between` runs after the first `say` ("A line ends there.").
/// Returns what `finish` returned.
fn written(s: &mut Chapter, between: &dyn Fn(&mut Chapter)) -> Result<(), Diagnostic> {
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "something appears", Some("25%")).unwrap();
    between(s);
    s.say(&here!(), "It then restarts.").unwrap();
    s.open(&here!(), "the second line rises", Some("25%")).unwrap();
    s.finish()
}

/// The order pass of [`written`] (`aula check`).
fn order(between: &dyn Fn(&mut Chapter)) -> Chapter {
    let mut s = Chapter::order_pass(1, 2, BLACK);
    written(&mut s, between).unwrap();
    s
}

fn text_with(between: &dyn Fn(&mut Chapter)) -> ChapterText {
    let mut s = Chapter::text_pass(1, 2);
    written(&mut s, between).unwrap();
    s.text().clone()
}

fn text_of() -> ChapterText {
    text_with(&|_| {})
}

/// Runs `between` in the render pass of [`written`] (lint mode unless `sink`), and gives what
/// `finish` returned.
fn run_finish(
    sink: Option<Box<dyn FrameSink>>,
    between: &dyn Fn(&mut Chapter),
) -> (Chapter, Result<(), Diagnostic>) {
    let options = Options { lint: sink.is_none() };
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, options, sink);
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
    // round(240000/24000*60)
    assert_eq!(*count.borrow(), 600);
    assert_eq!(s.frames_drawn(), 600);
}

/// Runs `body` in the render pass (lint mode unless `sink`).
fn drawn(body: &dyn Fn(&mut Chapter), sink: Option<Box<dyn FrameSink>>) -> Chapter {
    let options = Options { lint: sink.is_none() };
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, options, sink);
    body(&mut s);
    s
}

/// [`drawn`] in lint mode.
fn two_passes(body: &dyn Fn(&mut Chapter)) -> Chapter {
    drawn(body, None)
}

#[test]
fn code_below_a_say_starts_on_its_first_word() {
    let start = std::cell::Cell::new(0.0);
    two_passes(&|s| {
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.say(&here!(), "It then restarts.").unwrap();
        start.set(s.time());
        s.show(&here!(), "the second line appears", Some("25%")).unwrap();
        s.finish().unwrap();
    });
    // "It" at sample 142000 is frame 355.
    assert!((start.get() - 355.0 / 60.0).abs() < 1e-9, "{}", start.get());
}

#[test]
fn a_move_after_an_emoji_and_a_maths_letter_starts_on_its_word() {
    // 🙂 and 𝑥 are one character each, and two UTF-16 units each (#488).
    let start = std::cell::Cell::new(0.0);
    let options = Options { lint: true };
    let narration = meta_of("🙂 𝑥 ends there. It then restarts.");
    let mut s = Chapter::new(&narration, 1, 2, BLACK, options, None);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "🙂 𝑥 ends there.").unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    start.set(s.time());
    s.show(&here!(), "the second line appears", Some("25%")).unwrap();
    s.finish().unwrap();
    // On "It" (word 4), at sample 142000: frame 355.
    assert!((start.get() - 355.0 / 60.0).abs() < 1e-9, "{}", start.get());
}

#[test]
fn a_say_with_the_inline_form_is_an_error() {
    let problems = |says: &[&str]| -> Vec<(String, Option<String>)> {
        let s = &mut Chapter::text_pass(1, 2);
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.paragraph(&here!(), vec![]).unwrap();
        for say in says {
            s.say(&here!(), say).unwrap();
        }
        s.problems().iter().map(|d| (d.message.clone(), d.hint.clone())).collect()
    };
    let error = (
        "say: the text has the form `[…](/…/)`, which aula uses for a reading: the narrator would not say it as it is written"
            .to_string(),
        Some(
            r#"to give a word a reading, use pronounce: ${pronounce("word", { say: "…" })}"#
                .to_string(),
        ),
    );
    assert_eq!(problems(&["The [x](/y/) is here."]), std::slice::from_ref(&error));
    // Also when it starts in the say before: one error, at the say that ends it.
    assert_eq!(problems(&["A [x](/y", "z/) b."]), [error]);
    // Square brackets and links that are not the inline form are text.
    assert!(problems(&["A [x] (y) is [z](https://a.b)."]).is_empty());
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
    assert!(text.place.unwrap().file.ends_with("clock_and_audits.rs"));
}

/// The move of `timing` on the first say ("A line ends there.", 57 frames), with `plays`
/// plays (the second one is a wait), in the render pass: the output times of its tape frames,
/// and the chapter.
fn tape_of(timing: &str, plays: usize) -> (Vec<f64>, Chapter) {
    let tapes = Rc::new(RefCell::new(vec![]));
    let s = drawn(
        &|s| {
            s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
            s.paragraph(&here!(), vec![]).unwrap();
            s.say(&here!(), "A line ends there.").unwrap();
            s.show(&here!(), "labels appear", Some(timing)).unwrap();
            for k in 0..plays {
                if k == 1 {
                    s.hold(&here!(), None).unwrap();
                } else {
                    s.play(&here!(), fade_in(&label("one", 21.0))).unwrap();
                }
            }
            s.say(&here!(), "It then restarts.").unwrap();
            s.finish().unwrap();
        },
        Some(Box::new(Tape(tapes.clone()))),
    );
    let tape = tapes.borrow().first().cloned().unwrap_or_default();
    (tape, s)
}

/// The tape frames of part `i` (from 1) of a move of `frames` frames, whose parts have equal
/// Manim lengths: the most that the split can give it, `ceil(frames / i)`, at least 30 (0.5 s).
fn tape_part(frames: i64, i: i64) -> usize {
    ((frames + i - 1) / i).max(30) as usize
}

/// The end of each part of a move of `frames` frames with `plays` parts (the output frame
/// after its last frame), from its tape times. Each part is compressed by a factor of 1 or
/// less, and its last tape frame is on its last whole frame.
fn part_ends(timing: &str, plays: usize, frames: i64) -> (Vec<i64>, Chapter) {
    let (tape, s) = tape_of(timing, plays);
    let sizes: Vec<usize> = (1..=plays as i64).map(|i| tape_part(frames, i)).collect();
    assert_eq!(tape.len(), sizes.iter().sum::<usize>(), "the tape of {timing}");
    assert!(tape.windows(2).all(|w| w[0] < w[1]), "the tape times increase: {tape:?}");
    let mut ends = vec![];
    let mut at = 0;
    for (i, size) in sizes.iter().enumerate() {
        let start = if i == 0 { 129.0 } else { tape[at - 1] };
        at += size;
        let last = tape[at - 1];
        assert_eq!(last.fract(), 0.0, "part {i} ends on a whole frame");
        // The factor: the part's output frames over its tape frames.
        assert!(last - start <= *size as f64, "part {i} is compressed, not stretched");
        ends.push(last as i64 + 1);
    }
    (ends, s)
}

#[test]
fn a_move_with_one_part_is_not_compressed() {
    // A quarter of the say (56 frames) in one part: its tape is its frames, from frame 130.
    let (tape, _) = tape_of("25%", 1);
    assert_eq!(tape, (130..186).map(f64::from).collect::<Vec<_>>());
}

#[test]
fn a_compressed_part_has_its_frames_between_whole_frames() {
    // All of the say (225 frames) in three parts: the second part has ceil(225 / 2) = 113 frames
    // on the tape and 75 in the video, from frame 205 to 279.
    let (tape, _) = tape_of("100%", 3);
    let second = &tape[225..225 + 113];
    let step = 75.0 / 113.0;
    for (k, t) in second.iter().enumerate() {
        let expected = 204.0 + (k + 1) as f64 * step;
        assert!((t - expected).abs() < 1e-9, "tape frame {k}: {t}, not {expected}");
    }
    assert_eq!(second[112], 279.0);
}

#[test]
fn the_move_clock_counts_manim_seconds() {
    // `s.time()` in a move is the start of the move plus the Manim seconds played: a fade of
    // 1 s and a wait (1 s), whatever the length of the move.
    let times = Rc::new(RefCell::new(vec![]));
    let t = times.clone();
    two_passes(&move |s| {
        t.borrow_mut().clear();
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.show(&here!(), "a label fades in", Some("25%")).unwrap();
        t.borrow_mut().push(s.time());
        s.play(&here!(), fade_in(&label("one", 21.0))).unwrap();
        t.borrow_mut().push(s.time());
        s.hold(&here!(), None).unwrap();
        t.borrow_mut().push(s.time());
        s.say(&here!(), "It then restarts.").unwrap();
        t.borrow_mut().push(s.time());
        s.finish().unwrap();
    });
    let start = 130.0 / 60.0;
    let times = times.borrow();
    for (t, expected) in times.iter().zip([start, start + 1.0, start + 2.0, 355.0 / 60.0]) {
        assert!((t - expected).abs() < 1e-9, "{times:?}");
    }
}

#[test]
fn a_pronounce_word_is_written_on_the_screen_and_spoken_in_the_inline_form() {
    use aula_stage::SayPart;
    let text = |t: &str| SayPart::Text(t.into());
    let word = |w: &str, p: &str| SayPart::Pronounce {
        written: w.into(),
        phonemes: p.into(),
        said: w.into(),
    };
    let s = &mut Chapter::text_pass(1, 2);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say_parts(&here!(), &[text("The file is 4 "), word("GB", "ɡˈɪɡə bˌaɪts"), text(".")])
        .unwrap();
    assert!(s.problems().is_empty(), "{:?}", s.problems());
    let say = &s.text().paragraphs[0].says[0];
    assert_eq!(say.text, "The file is 4 GB.");
    assert_eq!(say.spoken, "The file is 4 [GB](/ɡˈɪɡə bˌaɪts/).");
    // Marks around the word are allowed; a say with no pronounce is spoken as written.
    s.say_parts(&here!(), &[text("("), word("sin", "sˈaɪn"), text("'s)")]).unwrap();
    s.say(&here!(), "Plain text.").unwrap();
    let p = &s.text().paragraphs[0];
    assert_eq!(
        p.spoken_words(),
        ["The", "file", "is", "4", "[GB](/ɡˈɪɡə bˌaɪts/).", "([sin](/sˈaɪn/)'s)", "Plain", "text."]
    );
    assert_eq!(p.text(), "The file is 4 GB. (sin's) Plain text.");
    assert!(s.problems().is_empty(), "{:?}", s.problems());
}

#[test]
fn each_part_is_at_least_half_a_second() {
    // A quarter of the say is 56 frames; three parts of at least 30 frames take 90.
    let (ends, s) = part_ends("25%", 3, 56);
    assert_eq!(ends, [160, 190, 220]);
    assert!(s.waits().is_empty());
}

/// The facts of the stage after `objects` fade in after "A line ends there." (the order
/// pass), and the line of that play.
fn facts_of(objects: Vec<Mob>) -> (StageFacts, u32) {
    facts_after(&|s| {
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>()).unwrap();
    })
}

/// The facts of the stage after `play` (the order pass), and the line of the last call.
fn facts_after(play: &dyn Fn(&mut Chapter)) -> (StageFacts, u32) {
    let facts = RefCell::new(None);
    order(&|s| {
        play(s);
        let copy = s.stage_facts().clone();
        let pairs = s.last_facts().text_pairs(0.06);
        facts.replace(Some((copy, pairs)));
    });
    let (facts, _) = facts.into_inner().expect("a play");
    let line = facts.place.line;
    (facts, line)
}

/// The text fact of `content` (as `Text.text`).
fn text_fact<'a>(facts: &'a StageFacts, content: &str) -> &'a TextFact {
    facts.texts.iter().find(|t| t.text == content).unwrap_or_else(|| panic!("no text {content:?}"))
}

#[test]
fn the_facts_name_the_line_of_the_play_and_the_moves_so_far() {
    let (facts, line) = facts_of(vec![label("label", 21.0)]);
    assert!(facts.place.file.ends_with("clock_and_audits.rs") && line > 0, "{:?}", facts.place);
    assert_eq!(facts.moves, 1);
    assert_eq!(text_fact(&facts, "label").object.place.line, line);
}

#[test]
fn a_text_gives_its_font_size_its_opacity_and_its_missing_glyphs() {
    let (facts, _) = facts_of(vec![
        label("tiny", 10.0).move_to([0.0, -1.0]),
        label("ʃˈɛlf ə→", 21.0).move_to([0.0, 1.0]),
        label("ok 日本", 21.0).move_to([0.0, -2.0]),
        label("pale", 21.0).set_opacity(0.3).move_to([2.0, 0.0]),
    ]);
    assert!((text_fact(&facts, "tiny").font_size - 10.0).abs() < 1e-9);
    assert!(text_fact(&facts, "ʃˈɛlfə→").missing_glyphs.is_empty());
    assert_eq!(text_fact(&facts, "ok日本").missing_glyphs, ['日', '本']);
    // The fact also gives the text as written, with its whitespace (#1400).
    assert_eq!(text_fact(&facts, "ok日本").content, "ok 日本");
    assert!((text_fact(&facts, "pale").opacity - 0.3).abs() < 1e-9);
    assert!((text_fact(&facts, "tiny").opacity - 1.0).abs() < 1e-9);
}

#[test]
fn the_frame_the_margin_and_the_bands() {
    let (facts, _) = facts_of(vec![label("label", 21.0)]);
    let half = [aula_mobject::FRAME_WIDTH / 2.0, aula_mobject::FRAME_HEIGHT / 2.0];
    assert_eq!(facts.frame.high, half);
    assert_eq!(facts.margin, aula_stage::camera::SAFE_AREA.margin);
    assert_eq!(facts.safe_area.high, aula_stage::camera::SAFE_AREA.half());
    assert_eq!(
        facts.notice_band,
        aula_stage::Bounds {
            low: [-half[0], -half[1]],
            high: [half[0], aula_mobject::NOTICE_BAND - half[1]],
        }
    );
    assert_eq!(facts.caption_band.high[1], -aula_mobject::CAPTION_BAND);
}

#[test]
fn near_and_text_pairs_query_the_boxes() {
    let facts = RefCell::new((vec![], vec![], vec![]));
    order(&|s| {
        let objects = [
            rectangle(3.2, 2.2).set_fill(WHITE, 0.45).move_to([0.0, 0.6]),
            label("cash", 21.0).move_to([0.0, 1.0]),
            label("debt", 21.0).move_to([0.1, 1.05]),
            label("far", 21.0).move_to([5.0, -3.0]),
        ];
        s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>()).unwrap();
        let f = s.stage_facts();
        let names: Vec<String> = f.texts.iter().map(|t| t.text.clone()).collect();
        let cash = f.texts.iter().find(|t| t.text == "cash").unwrap().object.bounds;
        let near = s.last_facts().near(&cash, 0.0);
        let pairs = s.last_facts().text_pairs(0.06);
        facts.replace((names, near, pairs));
    });
    let (names, near, pairs) = facts.into_inner();
    let at = |n: &str| names.iter().position(|t| t == n).unwrap();
    // The box of "cash" meets itself, "debt" and the rectangle (region 0, after the 3 texts).
    assert_eq!(near, [at("cash"), at("debt"), names.len()]);
    assert_eq!(pairs, [(at("cash"), at("debt"))]);
}

#[test]
fn a_region_is_a_closed_or_filled_shape_and_an_arrow_tip_is_marked() {
    let (facts, _) = facts_of(vec![
        rectangle(9.0, 4.0),
        line([-3.0, 2.0], [3.0, 2.0]),
        arrow([-3.0, -1.0], [3.0, -1.0], ArrowOpts::default()),
        label("bonds", 21.0).move_to([0.0, -1.0]),
    ]);
    let kinds: Vec<(&str, bool)> =
        facts.regions.iter().map(|r| (r.object.kind, r.in_arrow)).collect();
    assert_eq!(kinds.iter().filter(|(_, tip)| !tip).count(), 1, "{kinds:?}");
    assert!(kinds.iter().any(|(_, tip)| *tip), "{kinds:?}");
    assert_eq!(facts.arrows.len(), 1);
    assert_eq!(facts.arrows[0].start[1], -1.0);
}

/// A text in `colour` at size 21.
fn coloured(content: &str, colour: Color) -> Mob {
    text(content, 21.0, colour).expect("the house font")
}

#[test]
fn the_chrome_is_marked() {
    let (facts, _) = facts_after(&|s| {
        let card = coloured("card", BLACK).move_to([0.0, 1.0]);
        s.add(&card);
        s.set_chrome(vec![card]);
        s.play(&here!(), fade_in(&label("body", 21.0).move_to([0.0, -1.0]))).unwrap();
    });
    assert!(text_fact(&facts, "card").object.chrome);
    assert!(!text_fact(&facts, "body").object.chrome);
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
        number_face: Default::default(),
        label_direction: [0.0, -1.0],
        line_to_number_buff: 0.25,
        num_decimal_places: 0,
        numbers_to_exclude: vec![0.0],
        numbers_to_include: None,
    })
    .expect("the house font")
}

#[test]
fn axes_are_not_arrows_but_a_line_with_a_tip_is() {
    let tipped = line([-3.0, -3.0], [3.0, -3.0]);
    assert!(tipped.add_tip(0.35, 0.35, false));
    let (facts, _) = facts_of(vec![
        axis(8.0, 0.0),
        axis(4.0, std::f64::consts::FRAC_PI_2),
        label("x", 21.0).move_to([3.0, 0.0]),
        tipped,
    ]);
    assert_eq!(facts.arrows.len(), 1, "{:?}", facts.arrows);
    assert_eq!(facts.arrows[0].start, [-3.0, -3.0]);
}

#[test]
fn an_empty_paragraph_is_an_engine_error() {
    let s = order(&|s| {
        let note = label("cash", 21.0);
        s.play(&here!(), fade_in(&note)).unwrap();
        s.play(&here!(), fade_out(&note)).unwrap();
    });
    // The paragraph ends empty (the text left in its move): its slide is empty (#1262).
    assert_eq!(layout(&s), ["this paragraph ends with no picture: its last frame is empty"]);
}

/// The hooks of the card: the times of the heading cue, and the chrome that `clear` leaves.
#[test]
fn the_card_hooks_give_the_heading_cue_and_keep_the_chrome() {
    assert_eq!(Chapter::text_pass(1, 2).heading_cue(), None);
    let options = Options { lint: true };
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, options, None);
    // Cue 0 speaks from sample 2000 to 42000 at 24 kHz: frames 5 and 105 at 60 fps.
    assert_eq!(s.heading_cue(), Some((5.0 / 60.0, 105.0 / 60.0)));
    let (card, other) = (label("A heading", 24.0), label("other", 21.0));
    s.add(&card);
    s.add(&other);
    s.set_chrome(vec![card.clone()]);
    assert_eq!(s.mobjects(), vec![other]);
    s.clear_stage();
    assert!(s.mobjects().is_empty());
}
