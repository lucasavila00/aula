//! The narration clock (a move takes a share of its say; the longer one wins), its facts, and
//! the facts of the stage after each animation of the order pass (#1392). The style rules that
//! read these facts are in `@beff/aula-method`, with their tests.

use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

use aula_mobject::anim::{animate, fade_in, fade_out};
use aula_mobject::code::{Background, CodeOptions, Panel, code};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::graphing::{NumberLineOpts, number_line};
use aula_mobject::shapes::{ArrowOpts, arrow, image, line, rectangle};
use aula_mobject::text::text;
use aula_mobject::{Color, ImageFile, Mob};
use aula_stage::narration::{Cue, Word};
use aula_stage::{
    Chapter, ChapterText, Diagnostic, FrameSink, Header, Length, Narration, Options, StageFacts,
    TextFact, Timed,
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
    fn frame(&mut self, _: &[Mob], _: Option<i64>, _: &HashSet<usize>) {
        *self.0.borrow_mut() += 1;
    }
}

/// The output times of the tape frames of each move.
struct Tape(Rc<RefCell<Vec<Vec<f64>>>>);
impl FrameSink for Tape {
    fn frame(&mut self, _: &[Mob], _: Option<i64>, _: &HashSet<usize>) {}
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
fn a_say_with_misakis_inline_form_is_an_error() {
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
        "say: the text has misaki's inline form `[…](/…/)`, and the narrator would read it as phonemes"
            .to_string(),
        Some(
            r#"to give a word a reading, use pronounce: ${pronounce("word", { say: "…" })} or ${pronounce("word", { say: "…", phonemes: { aula: "…" } })}"#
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
    assert_eq!(text.open_moves().len(), 1);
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
fn a_move_takes_a_share_of_its_say_and_its_parts_split_it() {
    // "A" starts at sample 52000 (frame 130) and "It" at 142000 (frame 355): the
    // say has 225 frames. A quarter is round(56.25) = 56 frames.
    let (ends, s) = part_ends("25%", 1, 56);
    assert_eq!(ends, [186]);
    assert!(s.waits().is_empty());
    assert!(s.report().is_empty(), "{:?}", s.report());
    // All of the say: three parts of 75 frames each, in order.
    let (ends, _) = part_ends("100%", 3, 225);
    assert_eq!(ends, [205, 280, 355]);
    // 60% (135 frames) in two parts.
    let (ends, _) = part_ends("60%", 2, 135);
    assert_eq!(ends, [197, 265]);
    // Seconds are seconds, whatever the length of the say: 2 s is 120 frames.
    let (ends, _) = part_ends("2s", 2, 120);
    assert_eq!(ends, [190, 250]);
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
fn a_timing_is_a_share_of_the_say_or_seconds() {
    assert_eq!(Length::parse("25%"), Some(Length::Share(0.25)));
    assert_eq!(Length::parse("12.5%"), Some(Length::Share(0.125)));
    assert_eq!(Length::parse("100%"), Some(Length::Share(1.0)));
    assert_eq!(Length::parse("3s"), Some(Length::Seconds(3.0)));
    assert_eq!(Length::parse("0.8s"), Some(Length::Seconds(0.8)));
    for wrong in [
        "", "25", "0%", "150%", "0s", "-1s", "+3s", " 3s", "3 s", ".5s", "5.s", "fast", "3m",
        "25%%", "3é",
    ] {
        assert_eq!(Length::parse(wrong), None, "{wrong}");
    }
}

#[test]
fn a_move_with_no_timing_or_a_wrong_one_is_an_error_at_its_line() {
    let s = &mut Chapter::text_pass(1, 2);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    let line = line!() + 1;
    let none = s.show(&here!(), "a label", None).unwrap_err();
    assert_eq!(none.message, "show: the move has no timing");
    assert_eq!(none.location.as_ref().map(|l| l.line), Some(line));
    assert_eq!(
        none.hint.as_deref(),
        Some(
            "add a share of the say (`25%`) or seconds (`3s`) after the note; see How long a move takes"
        )
    );
    let wrong = s.open(&here!(), "a label", Some("fast")).unwrap_err();
    assert_eq!(wrong.message, "show: `fast` is not a timing");
}

#[test]
fn a_pronounce_word_is_written_on_the_screen_and_spoken_in_the_inline_form() {
    use aula_stage::SayPart;
    let text = |t: &str| SayPart::Text(t.into());
    let word = |w: &str, p: &str| SayPart::Pronounce {
        written: w.into(),
        phonemes: Some(p.into()),
        said: None,
    };
    let s = &mut Chapter::text_pass(1, 2);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say_parts(&here!(), &[text("The file is 4 "), word("GB", "ɡˈɪɡə bˌIts"), text(".")]).unwrap();
    assert!(s.problems().is_empty(), "{:?}", s.problems());
    let say = &s.text().paragraphs[0].says[0];
    assert_eq!(say.text, "The file is 4 GB.");
    assert_eq!(say.spoken, "The file is 4 [GB](/ɡˈɪɡə bˌIts/).");
    // Marks around the word are allowed; a say with no pronounce is spoken as written.
    s.say_parts(&here!(), &[text("("), word("sin", "sˈIn"), text("'s)")]).unwrap();
    s.say(&here!(), "Plain text.").unwrap();
    let p = &s.text().paragraphs[0];
    assert_eq!(
        p.spoken_words(),
        ["The", "file", "is", "4", "[GB](/ɡˈɪɡə bˌIts/).", "([sin](/sˈIn/)'s)", "Plain", "text."]
    );
    assert_eq!(p.text(), "The file is 4 GB. (sin's) Plain text.");
    assert!(s.problems().is_empty(), "{:?}", s.problems());
}

#[test]
fn a_pronounce_word_that_is_not_one_word_or_has_unknown_phonemes_is_an_error() {
    use aula_stage::SayPart;
    let text = |t: &str| SayPart::Text(t.into());
    let word = |w: &str, p: &str| SayPart::Pronounce {
        written: w.into(),
        phonemes: Some(p.into()),
        said: None,
    };
    let problems = |parts: &[SayPart]| -> Vec<(String, Option<String>)> {
        let s = &mut Chapter::text_pass(1, 2);
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say_parts(&here!(), parts).unwrap();
        s.problems().iter().map(|d| (d.message.clone(), d.hint.clone())).collect()
    };
    let one_word = |w: &str| format!("pronounce: the written part must be one word: {w:?}");
    let hint = Some(
        "give one word with no space and no square bracket, and put a space or a mark between it and the words around it"
            .to_string(),
    );
    for parts in [
        vec![text("a "), word("two words", "tˈuː"), text(" b")],
        vec![text("a "), word("", "tˈuː"), text(" b")],
        vec![text("a "), word("[x]", "tˈuː"), text(" b")],
    ] {
        let SayPart::Pronounce { written, .. } = &parts[1] else { unreachable!() };
        assert_eq!(problems(&parts), [(one_word(written), hint.clone())]);
    }
    // A letter or a digit joined to the word, before or after it, or another word.
    assert_eq!(problems(&[text("x"), word("GB", "ɡˈɪɡə")]), [(one_word("GB"), hint.clone())]);
    assert_eq!(problems(&[word("GB", "ɡˈɪɡə"), text("s are")]), [(one_word("GB"), hint.clone())]);
    assert_eq!(
        problems(&[word("a", "ˈA"), word("b", "bˈiː")]),
        [(one_word("a"), hint.clone()), (one_word("b"), hint.clone())]
    );
    let unknown = problems(&[text("the "), word("Mobject", "ˈɛm ˈɒbʤɪkt/x"), text(" class")]);
    assert_eq!(
        unknown[0].0,
        r#"pronounce: the reading of "Mobject" has symbols that are not in Kokoro's token table: "/""#
    );
    assert_eq!(
        problems(&[text("the "), word("Mobject", "ɛ$g")])[0].0,
        r#"pronounce: the reading of "Mobject" has symbols that are not in Kokoro's token table: "$g""#
    );
    assert_eq!(
        problems(&[text("the "), word("Mobject", " ")])[0].0,
        r#"pronounce: the reading of "Mobject" has no phonemes"#
    );
}

#[test]
fn each_part_is_at_least_half_a_second() {
    // A quarter of the say is 56 frames; three parts of at least 30 frames take 90.
    let (ends, s) = part_ends("25%", 3, 56);
    assert_eq!(ends, [160, 190, 220]);
    assert!(s.waits().is_empty());
}

#[test]
fn each_move_gives_its_seconds_and_its_manim_length() {
    let line = line!() + 6;
    let run = |timing: &str, run_time: f64| {
        two_passes(&|s| {
            s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
            s.paragraph(&here!(), vec![]).unwrap();
            s.say(&here!(), "A line ends there.").unwrap();
            s.show(&here!(), "a label fades in", Some(timing)).unwrap();
            s.play(&here!(), fade_in(&label("label", 21.0)).with_run_time(run_time)).unwrap();
            s.say(&here!(), "It then restarts.").unwrap();
            s.finish().unwrap();
        })
    };
    // A quarter of the say is 56 frames (0.93 s), for a fade of 0.3 s.
    let s = run("25%", 0.3);
    let moves = s.timed_moves();
    assert_eq!(moves.len(), 1);
    assert_eq!(moves[0].place.line, line);
    assert!((moves[0].seconds - 56.0 / 60.0).abs() < 1e-9, "{moves:?}");
    assert!((moves[0].manim - 0.3).abs() < 1e-9);
    assert!(!moves[0].at_floor);
    assert_eq!(moves[0].narration_waits, 0.0);
    // Seconds: 3 s.
    assert!((run("3s", 0.3).timed_moves()[0].seconds - 3.0).abs() < 1e-9);
    // A part at the floor (0.5 s): 10% is 22 frames, so the part has 30.
    let floor = run("10%", 0.1);
    assert!(floor.timed_moves()[0].at_floor);
    assert!((floor.timed_moves()[0].seconds - 0.5).abs() < 1e-9);
    // The engine holds no style rule: no finding.
    assert!(s.report().is_empty());
}

#[test]
fn a_long_move_makes_the_narration_wait() {
    let line = line!() + 6;
    let run = |timing: &str, plays: usize| {
        two_passes(&|s| {
            s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
            s.paragraph(&here!(), vec![]).unwrap();
            s.say(&here!(), "A line ends there.").unwrap();
            s.show(&here!(), "it grows slowly", Some(timing)).unwrap();
            for _ in 0..plays {
                s.play(&here!(), fade_in(&label("label", 21.0))).unwrap();
            }
            s.say(&here!(), "It then restarts.").unwrap();
            s.finish().unwrap();
        })
    };
    // 6 s in three parts of 2 s, and the say has 225 frames: the narration waits 135 frames at
    // "It".
    let s = run("6s", 3);
    assert_eq!(s.waits(), [(142000, 135 * 400)]);
    assert!((s.chapter_seconds() - (600.0 + 135.0) / 60.0).abs() < 1e-9);
    let waited = &s.timed_moves()[0];
    assert!((waited.narration_waits - 2.25).abs() < 1e-9, "{waited:?}");
    assert_eq!(waited.place.line, line);
    // The word "It" comes later in the narration on the clock of the picture.
    assert_eq!(s.narration().cues[1].words[4].start_frame, 142000 + 135 * 400);
    // Ten parts of at least 0.5 s (30 frames) do not fit in 225 frames: the narration waits 75.
    let s = run("25%", 10);
    assert_eq!(s.waits(), [(142000, 75 * 400)]);
    // A short wait is no warning.
    let s = run("4s", 2);
    assert_eq!(s.waits(), [(142000, 15 * 400)]);
    assert!((s.timed_moves()[0].narration_waits - 0.25).abs() < 1e-9);
}

/// The move of `timing` on the first say (57 frames), with `body` as its function, and parts
/// of `sizes` frames on the tape: the end of each part (the output frame after its last tape
/// frame).
fn ends_of(timing: &str, sizes: &[usize], body: &dyn Fn(&mut Chapter)) -> Vec<i64> {
    let tapes = Rc::new(RefCell::new(vec![]));
    drawn(
        &|s| {
            s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
            s.paragraph(&here!(), vec![]).unwrap();
            s.say(&here!(), "A line ends there.").unwrap();
            s.show(&here!(), "labels appear", Some(timing)).unwrap();
            body(s);
            s.say(&here!(), "It then restarts.").unwrap();
            s.finish().unwrap();
        },
        Some(Box::new(Tape(tapes.clone()))),
    );
    let tape = tapes.borrow().first().cloned().unwrap_or_default();
    assert_eq!(tape.len(), sizes.iter().sum::<usize>());
    let mut at = 0;
    sizes
        .iter()
        .map(|size| {
            at += size;
            tape[at - 1] as i64 + 1
        })
        .collect()
}

#[test]
fn the_parts_of_a_move_split_it_by_their_manim_lengths() {
    // All of the say (225 frames) for a play of 1 s, a wait of 0.5 s and a play of 1.5 s: 3
    // Manim seconds, 75 frames each.
    // The tapes: 225 frames, ceil(225 × 0.5 / 1.5) = 75 and ceil(225 × 1.5 / 3) = 113.
    let ends = ends_of("100%", &[225, 75, 113], &|s| {
        s.play(&here!(), fade_in(&label("one", 21.0))).unwrap();
        s.hold(&here!(), Some(0.5)).unwrap();
        s.play(&here!(), fade_in(&label("two", 21.0)).run_time(1.5)).unwrap();
    });
    // The wait has 37.5 frames: its end rounds down.
    assert_eq!(ends, [130 + 75, 130 + 75 + 37, 355]);
}

#[test]
fn a_run_time_or_seconds_that_are_not_above_0_are_errors_at_the_call() {
    let s = &mut Chapter::order_pass(1, 2, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label", Some("25%")).unwrap();
    // In a move, a run time and the seconds of a wait are Manim lengths.
    s.play(&here!(), fade_in(&label("label", 21.0)).run_time(2.0)).unwrap();
    s.hold(&here!(), Some(0.5)).unwrap();
    let line = line!() + 1;
    let played = s.play(&here!(), fade_in(&label("label", 21.0)).run_time(0.0)).unwrap_err();
    assert_eq!(played.message, "s.play: runTime must be a number above 0");
    assert_eq!(played.location.map(|l| l.line), Some(line));
    let played = s.play(&here!(), fade_in(&label("label", 21.0)).run_time(f64::NAN));
    assert_eq!(played.unwrap_err().message, "s.play: runTime must be a number above 0");
    let line = line!() + 1;
    let held = s.hold(&here!(), Some(0.0)).unwrap_err();
    assert_eq!(held.message, "s.wait: duration must be a number above 0");
    assert_eq!(held.location.map(|l| l.line), Some(line));
    let held = s.hold(&here!(), Some(f64::INFINITY));
    assert_eq!(held.unwrap_err().message, "s.wait: duration must be a number above 0");
    // A second show under the same say.
    let second = s.show(&here!(), "another label", Some("25%"));
    assert_eq!(second.unwrap_err().message, "show: the say above already has a move");
}

#[test]
fn a_play_that_changes_a_group_and_its_member_names_the_two_animations() {
    let shared = RefCell::new(vec![]);
    order(&|s| {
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
        shared.borrow_mut().push(s.stage_facts().shared);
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
        shared.borrow_mut().push(s.stage_facts().shared);
    });
    assert_eq!(*shared.borrow(), [Some((1, 2)), None]);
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
    assert_eq!(facts.margin, aula_stage::camera::safe_area().margin);
    assert_eq!(facts.safe_area.high, aula_stage::camera::safe_area().half());
    assert_eq!(facts.notice_band, None);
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
fn contrast_of_each_line_on_its_backdrop() {
    let ratio = |objects: Vec<Mob>, content: &str| {
        let (facts, _) = facts_of(objects);
        text_fact(&facts, content).contrast[0]
    };
    let near = |found: Option<f64>, want: f64| found.is_some_and(|r| (r - want).abs() < 0.05);
    // Dark text on the default (black) background: 1:1.
    assert!(near(ratio(vec![coloured("dark", BLACK)], "dark"), 1.0));
    // White on black: 21:1.
    assert!(near(ratio(vec![label("white", 21.0)], "white"), 21.0));
    // White at opacity 0.3: 2.5:1.
    assert!(near(ratio(vec![label("pale", 21.0).set_opacity(0.3)], "pale"), 2.5));
    // Dark text in a covering white box: 21:1; at fill opacity 0.2: 1.7:1.
    let white_box = rectangle(4.0, 2.0).set_fill(WHITE, 1.0);
    assert!(near(ratio(vec![white_box, coloured("dark", BLACK)], "dark"), 21.0));
    let faint_box = rectangle(4.0, 2.0).set_fill(WHITE, 0.2);
    assert!(near(ratio(vec![faint_box, coloured("dark", BLACK)], "dark"), 1.7));
    // A stroke-only box does not change the backdrop.
    let frame = rectangle(4.0, 2.0).set_fill(WHITE, 0.0).set_stroke(WHITE, 2.0, 1.0);
    assert!(near(ratio(vec![frame, coloured("dark", BLACK)], "dark"), 1.0));
    // Over a picture: none.
    let picture = image(ImageFile {
        path: "shot.png".into(),
        mime: "image/png".into(),
        width: 800,
        height: 400,
        bytes: vec![],
    });
    assert_eq!(ratio(vec![picture, coloured("dark", BLACK)], "dark"), None);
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
        face: aula_mobject::text::FaceStyle::of_role(aula_mobject::text::Role::Mono),
        font_size: 24.0,
        line_spacing: 0.5,
        line_numbers_from: 1,
        line_numbers: None,
        background: Background::Rectangle,
        panel,
    };
    code(&[line("export default AulaChapter({"), line("f(x)")], &options)
        .expect("the built-in mono face")
}

#[test]
fn a_label_in_the_empty_space_of_a_code_line_is_not_a_text_pair() {
    let pairs = |objects: Vec<Mob>| {
        let found = RefCell::new(vec![]);
        order(&|s| {
            s.play(&here!(), objects.iter().map(fade_in).collect::<Vec<_>>()).unwrap();
            s.stage_facts();
            found.replace(s.last_facts().text_pairs(0.06));
        });
        found.into_inner()
    };
    let block = code_block();
    let lines = block.child(1);
    let second = lines.child(1);
    // Right of the short line 2, below the long line 1: inside the bounds of the code text.
    let tag = label("tag", 18.0).next_to(&second, aula_mobject::RIGHT, 0.5);
    assert!(tag.right() < lines.right(), "the tag must be inside the code text");
    assert!(pairs(vec![block.clone(), tag]).is_empty());
    // On the characters of line 2: a pair.
    let over = label("over", 18.0).move_to_mob(&second);
    assert_eq!(pairs(vec![block, over]).len(), 1);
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

/// The hooks of the card: the times of the heading cue, and the chrome that `clear` and
/// `canvas` leave.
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
    assert_eq!(s.canvas().children(), vec![other.clone()]);
    assert_eq!(s.mobjects(), vec![other]);
    s.clear_stage();
    assert!(s.mobjects().is_empty());
}

/// The x of the centre of the leaf `id` at each output frame: from the frames at a whole
/// output frame and from the looks on the real clock after each move.
struct Track(usize, Rc<RefCell<Vec<(i64, f64)>>>);
impl FrameSink for Track {
    fn frame(&mut self, mobjects: &[Mob], at: Option<i64>, _: &HashSet<usize>) {
        if let Some(at) = at {
            self.real(at, &mobjects.iter().flat_map(Mob::family).collect::<Vec<_>>());
        }
    }
    fn real(&mut self, at: i64, leaves: &[Mob]) {
        if let Some(m) = leaves.iter().find(|m| m.id() == self.0) {
            self.1.borrow_mut().push((at, m.get_center()[0]));
        }
    }
}

#[test]
fn an_updater_on_the_real_clock_keeps_its_speed_in_the_move_and_the_hold() {
    use aula_mobject::Clock;
    // A dot that moves 1 unit a second on the real clock, and a move of all of the say in three
    // parts, compressed on its tape.
    let dot = aula_mobject::shapes::dot([0.0, 0.0], 0.1, WHITE);
    let track = Rc::new(RefCell::new(vec![]));
    let body = |s: &mut Chapter| {
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.show(&here!(), "labels appear while the dot runs", Some("100%")).unwrap();
        for k in 0..3 {
            s.play(&here!(), fade_in(&label(&format!("label {k}"), 21.0))).unwrap();
        }
        s.say(&here!(), "It then restarts.").unwrap();
        s.finish().unwrap();
    };
    let options = Options { lint: false };
    let sink = Box::new(Track(dot.id(), track.clone()));
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, options, Some(sink));
    dot.add_keyed_updater(1, false, Clock::Real, |m, dt| {
        m.shift([dt, 0.0]);
    });
    s.add(&dot);
    body(&mut s);
    let track = track.borrow();
    // One position for each output frame, in order: the move (frames 130 to 354) comes from the
    // looks on the real clock.
    let frames: Vec<i64> = track.iter().map(|p| p.0).collect();
    assert_eq!(frames, (0..600).collect::<Vec<_>>());
    for w in track.windows(2) {
        let speed = (w[1].1 - w[0].1) * 60.0;
        assert!((speed - 1.0).abs() < 1e-9, "frame {}: {speed} units a second", w[1].0);
    }
}

#[test]
fn a_move_does_not_animate_an_object_on_the_real_clock() {
    use aula_mobject::Clock;
    let s = &mut Chapter::order_pass(1, 2, BLACK);
    let dot = aula_mobject::shapes::dot([0.0, 0.0], 0.1, WHITE);
    dot.add_keyed_updater(1, false, Clock::Real, |m, dt| {
        m.shift([dt, 0.0]);
    });
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.add(&dot);
    s.show(&here!(), "the dot fades", Some("25%")).unwrap();
    assert_eq!(s.closed(), [dot.id()]);
    let line = line!() + 1;
    let played = s.play(&here!(), fade_out(&dot)).unwrap_err();
    assert_eq!(played.message, "s.play: this changes an object on the real clock in a move");
    assert_eq!(played.location.as_ref().map(|l| l.line), Some(line));
    assert_eq!(
        played.hint.as_deref(),
        Some(
            "Animate a ValueTracker that its updater reads (for example a rate or an opacity), then `s.remove` the object. If the object does not move by itself in a hold, give it an updater without `dt`."
        )
    );
    let faded = s.clear(&here!(), &[]).unwrap_err();
    assert_eq!(faded.message, "s.fadeAll: this changes an object on the real clock in a move");
    assert_eq!(faded.hint.as_deref(), played.hint.as_deref());
    // Outside a move, nothing is closed.
    s.say(&here!(), "It then restarts.").unwrap();
    assert!(s.closed().is_empty());
}

#[test]
fn real_clock_updater_reads_animated_value_tracker_at_each_frame_of_a_move() {
    use aula_mobject::Clock;
    use aula_mobject::motion::ValueTracker;
    use aula_mobject::rate::linear;
    let rate = ValueTracker::new(1.0);
    let dot = aula_mobject::shapes::dot([0.0, 0.0], 0.1, WHITE);
    let track = Rc::new(RefCell::new(vec![]));
    let seen = Rc::new(RefCell::new(vec![]));
    let sink = Box::new(Track(dot.id(), track.clone()));
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, Options { lint: false }, Some(sink));
    let rate_read = rate.clone();
    let seen_write = seen.clone();
    dot.add_keyed_updater(1, false, Clock::Real, move |m, dt| {
        let r = rate_read.get_value();
        seen_write.borrow_mut().push(r);
        m.shift([r * dt, 0.0]);
    });
    s.add(&dot);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "rate ramps up", Some("25%")).unwrap();
    s.play(&here!(), rate.animate_to(4.0).rate(linear)).unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.finish().unwrap();

    // Move runs on frames 130..186 (56 frames); before it rate is 1, after it rate is 4.
    let seen = seen.borrow();
    assert!((seen[129] - 1.0).abs() < 1e-9, "before move: {}", seen[129]);
    let expected_first = 1.0 + 3.0 / 56.0;
    assert!(
        (seen[130] - expected_first).abs() < 0.02,
        "first frame of move read rate {} instead of ~{expected_first:.4}",
        seen[130]
    );
    let expected_mid = 1.0 + 3.0 * 28.0 / 56.0;
    assert!(
        (seen[157] - expected_mid).abs() < 0.02,
        "mid frame of move read rate {} instead of ~{expected_mid:.4}",
        seen[157]
    );
    assert!((seen[185] - 4.0).abs() < 1e-9, "last frame of move: {}", seen[185]);
    assert!((seen[186] - 4.0).abs() < 1e-9, "hold after move: {}", seen[186]);
    // Keeps flowing at rate 4 through the hold and through the next say with no show.
    let track = track.borrow();
    for w in track[186..].windows(2) {
        let speed = (w[1].1 - w[0].1) * 60.0;
        assert!((speed - 4.0).abs() < 1e-9, "frame {}: {speed}", w[1].0);
    }
}

#[test]
fn real_clock_updater_tracks_multi_part_compressed_move_and_manual_sets() {
    use aula_mobject::Clock;
    use aula_mobject::motion::ValueTracker;
    use aula_mobject::rate::linear;
    let rate = ValueTracker::new(1.0);
    // Owned and mutated solely by the real-clock updater: must keep accumulating across moves.
    let phase = ValueTracker::new(0.0);
    let dot = aula_mobject::shapes::dot([0.0, 0.0], 0.1, WHITE);
    let track = Rc::new(RefCell::new(vec![]));
    let seen = Rc::new(RefCell::new(vec![]));
    let sink = Box::new(Track(dot.id(), track.clone()));
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, Options { lint: false }, Some(sink));
    let (rate_r, phase_rw, seen_w) = (rate.clone(), phase.clone(), seen.clone());
    dot.add_keyed_updater(1, false, Clock::Real, move |m, dt| {
        let r = rate_r.get_value();
        seen_w.borrow_mut().push(r);
        phase_rw.set_value(phase_rw.get_value() + r * dt);
        m.move_to([phase_rw.get_value(), 0.0]);
    });
    s.add(&dot);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    // 100% move: 225 frames (130..355) split across 3 equal parts (75, 75, 75 frames),
    // compressed from longer tapes (225, 113, 75).
    s.show(&here!(), "rate ramps, jumps, drains, waits", Some("100%")).unwrap();
    s.play(&here!(), rate.animate_to(4.0).rate(linear)).unwrap();
    rate.set_value(2.0);
    s.play(&here!(), rate.animate_to(0.0).rate(linear)).unwrap();
    s.hold(&here!(), Some(1.0)).unwrap();
    rate.set_value(0.5);
    s.say(&here!(), "It then restarts.").unwrap();
    s.finish().unwrap();

    let seen = seen.borrow();
    // Part 0 (frames 130..205, 75 frames): ramps smoothly 1.0 -> 4.0.
    assert!((seen[130] - (1.0 + 3.0 / 75.0)).abs() < 0.02, "part 0 start: {}", seen[130]);
    assert!((seen[204] - 4.0).abs() < 1e-9, "part 0 end: {}", seen[204]);
    // Part 1 (frames 205..280, 75 frames): discontinuous jump to 2.0, then ramps 2.0 -> 0.0.
    assert!((seen[205] - (2.0 - 2.0 / 75.0)).abs() < 0.02, "part 1 start: {}", seen[205]);
    assert!(seen[279].abs() < 1e-9, "part 1 end: {}", seen[279]);
    // Part 2 (frames 280..355, 75 frames): wait holds rate at 0.0.
    for (i, &r) in seen[280..355].iter().enumerate() {
        assert!(r.abs() < 1e-9, "part 2 frame {i}: {r}");
    }
    // After the move, `rate.set_value(0.5)` took effect for the hold and next say.
    assert!((rate.get_value() - 0.5).abs() < 1e-9);
    assert!((seen[355] - 0.5).abs() < 1e-9, "post-move hold: {}", seen[355]);
    // `phase` accumulated monotonically without ever resetting.
    let track = track.borrow();
    assert!(track.windows(2).all(|w| w[1].1 >= w[0].1 - 1e-12));
    assert!((phase.get_value() - track.last().unwrap().1).abs() < 1e-9);
}

#[test]
fn real_clock_updater_reads_tracker_ramped_in_later_part_after_other_animation() {
    use aula_mobject::Clock;
    use aula_mobject::anim::create;
    use aula_mobject::motion::ValueTracker;
    use aula_mobject::rate::linear;
    use aula_mobject::shapes::circle;
    let opacity = ValueTracker::new(1.0);
    let rate = ValueTracker::new(4.0);
    let dot = aula_mobject::shapes::dot([0.0, 0.0], 0.1, WHITE);
    let seen = Rc::new(RefCell::new(vec![]));
    let sink = Box::new(Count(Rc::new(RefCell::new(0))));
    let mut s = Chapter::new(&meta(), 1, 2, BLACK, Options { lint: false }, Some(sink));
    let (op_r, rate_r, seen_w) = (opacity.clone(), rate.clone(), seen.clone());
    dot.add_keyed_updater(1, false, Clock::Real, move |m, dt| {
        let op = op_r.get_value();
        let r = rate_r.get_value();
        seen_w.borrow_mut().push((r, op));
        m.shift([r * dt, 0.0]);
        let _ = op;
    });
    s.add(&dot);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    // Stream already at rate 4 / opacity 1. This move creates a circle, then fades opacity.
    s.show(&here!(), "valve closes and stream fades", Some("25%")).unwrap();
    let valve = circle(1.0);
    s.play(&here!(), create(&valve)).unwrap();
    s.play(&here!(), opacity.animate_to(0.0).rate(linear)).unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.finish().unwrap();

    let seen = seen.borrow();
    let ramping: Vec<f64> =
        seen.iter().map(|(_, op)| *op).filter(|op| *op > 0.05 && *op < 0.95).collect();
    assert!(
        ramping.len() > 10,
        "expected intermediate opacities while another object animates first; got {} intermediates from {} samples",
        ramping.len(),
        seen.len(),
    );
}
