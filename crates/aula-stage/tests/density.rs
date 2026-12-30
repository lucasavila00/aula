//! The facts of the narrator's clock of the render pass (#798, #1392): the words that the
//! narrator spoke for each paragraph, the seconds of its speech, and the start of each say. The
//! density rules that read them (`long-paragraph`, `fast-chapter`, `held-picture-speech`) are in
//! `@beff/aula-method`.

use aula_diagnostic::Location;
use aula_mobject::color::BLACK;
use aula_stage::{Chapter, Header, Options, TimedParagraph};
use aula_timing::Narration;
use aula_timing::narration::{Cue, Word};

/// A sentence of `n` words.
fn sentence(n: usize) -> String {
    let mut text = vec!["word"; n].join(" ");
    text.push('.');
    text
}

/// Draws a chapter (lint mode) of the heading "A heading" and one paragraph of `n` written
/// words. The narrator spoke `spoken` words for the paragraph and 2 for the heading (none: an
/// estimate, with no count). The heading speaks 1 s, then 1 s of pause; the paragraph speaks
/// `speech` seconds; the audio ends at `length` seconds (its pause is the rest).
fn drawn(n: usize, spoken: Option<usize>, speech: f64, length: f64) -> Chapter {
    let rate = 100.0;
    let at = |seconds: f64| (seconds * rate) as i64;
    let text = sentence(n);
    let cue = |text: &str, spoken: Option<usize>, start: f64, end: f64| Cue {
        sentences: vec![],
        text: text.into(),
        spoken,
        start_frame: at(start),
        speech_start_frame: at(start),
        end_frame: at(end),
        words: vec![],
    };
    let narration = Narration {
        sample_rate: rate,
        end_frame: at(length),
        cues: vec![
            cue("A heading.", spoken.map(|_| 2), 0.0, 1.0),
            cue(&text, spoken, 2.0, 2.0 + speech),
        ],
    };
    let mut s = Chapter::new(&narration, 1, 2, BLACK, Options { lint: true }, None);
    let place = Location::new("chapter.ts", 3, 1);
    s.header(&place, Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "off" });
    s.paragraph(&Location::new("chapter.ts", 7, 1), vec![]).unwrap();
    s.say(&Location::new("chapter.ts", 8, 1), &text).unwrap();
    s.open(&Location::new("chapter.ts", 9, 1), "a word appears", Some("25%")).unwrap();
    s.finish().unwrap();
    s
}

#[test]
fn a_paragraph_gives_the_words_that_the_narrator_spoke_and_its_seconds() {
    let s = drawn(40, Some(46), 14.0, 60.0);
    let timed = s.timed_paragraphs();
    assert_eq!(timed.len(), 1);
    assert_eq!(timed[0].spoken_words, Some(46));
    assert!((timed[0].seconds - 14.0).abs() < 1e-9);
    assert!(!timed[0].word_times);
    // The engine holds no style rule: no finding.
    assert!(s.report().is_empty());
    // An estimate has no count.
    assert_eq!(drawn(80, None, 9.0, 12.0).timed_paragraphs()[0].spoken_words, None);
}

#[test]
fn the_pace_gives_the_words_and_the_seconds_of_the_chapter() {
    // 2 heading words and 40 paragraph words in 12 s: 210 words a minute.
    let s = drawn(40, Some(40), 9.0, 12.0);
    let pace = s.pace().expect("a counted narration");
    assert_eq!(pace.words, 42);
    assert!((pace.seconds - 12.0).abs() < 1e-9);
    assert!((pace.words_a_minute() - 210.0).abs() < 1e-9);
}

/// Draws a chapter (lint mode) with one paragraph of two says of two words each: a move under
/// the first say, none under the second. The paragraph speaks `speech` seconds, and the narrator
/// gives its word times (one word each quarter of the speech).
fn held(speech: f64) -> TimedParagraph {
    let rate = 100.0;
    let at = |seconds: f64| (seconds * rate) as i64;
    let text = "One square. It stays.";
    let words = text
        .split(' ')
        .enumerate()
        .map(|(i, w)| Word { text: w.into(), start_frame: at(2.0 + speech * i as f64 / 4.0) })
        .collect();
    let narration = Narration {
        sample_rate: rate,
        end_frame: at(2.0 + speech + 1.0),
        cues: vec![
            Cue {
                sentences: vec![],
                text: "A heading.".into(),
                spoken: Some(2),
                start_frame: 0,
                speech_start_frame: 0,
                end_frame: at(1.0),
                words: vec![],
            },
            Cue {
                sentences: vec![],
                text: text.into(),
                spoken: Some(4),
                start_frame: at(2.0),
                speech_start_frame: at(2.0),
                end_frame: at(2.0 + speech),
                words,
            },
        ],
    };
    let mut s = Chapter::new(&narration, 1, 2, BLACK, Options { lint: true }, None);
    s.header(
        &Location::new("chapter.ts", 3, 1),
        Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "off" },
    );
    s.paragraph(&Location::new("chapter.ts", 7, 1), vec![]).unwrap();
    s.say(&Location::new("chapter.ts", 8, 1), "One square.").unwrap();
    s.open(&Location::new("chapter.ts", 9, 1), "a square appears", Some("25%")).unwrap();
    s.say(&Location::new("chapter.ts", 10, 1), "It stays.").unwrap();
    s.finish().unwrap();
    s.timed_paragraphs().remove(0)
}

#[test]
fn each_say_starts_at_its_first_word_on_the_narrator_clock() {
    let p = held(16.0);
    assert!(p.word_times);
    // The says start at 2 s and 10 s (word 2 of 4), and the speech ends at 18 s.
    assert_eq!(p.says, [2.0, 10.0, 18.0]);
}
