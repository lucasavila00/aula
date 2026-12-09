//! The density warnings of the render pass (#798): a long paragraph, a fast chapter, and a
//! picture held over a long speech.

use aula_core::color::BLACK;
use aula_engine::narration::{Cue, Word};
use aula_engine::{
    Chapter, Diagnostic, FAST_CHAPTER, HELD_SPEECH, Header, LONG_PARAGRAPH, Narration, Options,
    Place,
};

/// A sentence of `n` words.
fn sentence(n: usize) -> String {
    let mut text = vec!["word"; n].join(" ");
    text.push('.');
    text
}

/// Draws a chapter (lint mode) of the heading "A heading" and one paragraph of `n` written
/// words. The narrator spoke `spoken` words for the paragraph and 2 for the heading (none: an
/// estimate, with no count). The heading speaks 1 s, then 1 s of pause; the paragraph speaks
/// `speech` seconds; the audio ends at `length` seconds (its pause is the rest). It returns the
/// warnings.
fn spoken_warnings(n: usize, spoken: Option<usize>, speech: f64, length: f64) -> Vec<Diagnostic> {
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
    let place = Place::new("chapter.ts", 3, 1);
    s.header(&place, Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.paragraph(&Place::new("chapter.ts", 7, 1), vec![]).unwrap();
    s.say(&Place::new("chapter.ts", 8, 1), &text).unwrap();
    s.open(&Place::new("chapter.ts", 9, 1), "a word appears", Some("25%")).unwrap();
    s.finish().unwrap();
    s.report().to_vec()
}

/// [`spoken_warnings`] where the narrator spoke each written word.
fn warnings(n: usize, speech: f64, length: f64) -> Vec<Diagnostic> {
    spoken_warnings(n, Some(n), speech, length)
}

fn codes(report: &[Diagnostic]) -> Vec<&str> {
    report.iter().filter_map(|d| d.code.as_deref()).collect()
}

#[test]
fn a_paragraph_of_more_than_45_words_is_a_warning_at_the_paragraph() {
    assert_eq!(LONG_PARAGRAPH, 45);
    // A long chapter: the rate is low, so only the paragraph is checked.
    let report = warnings(46, 14.0, 60.0);
    assert_eq!(codes(&report), ["long-paragraph"]);
    let warning = &report[0];
    assert_eq!(warning.message, "this paragraph speaks 46 words (14 s) with no pause");
    assert_eq!(warning.location.as_ref().map(|l| l.line), Some(7));
    assert!(warning.hint.as_deref().is_some_and(|h| h.starts_with("split it")));
    // 45 words: no warning.
    assert!(warnings(45, 14.0, 60.0).is_empty());
}

#[test]
fn a_chapter_of_more_than_185_words_a_minute_is_a_warning_at_the_chapter() {
    assert_eq!(FAST_CHAPTER, 185.0);
    // 2 heading words and 40 paragraph words in 12 s: 210 words a minute.
    let report = warnings(40, 9.0, 12.0);
    assert_eq!(codes(&report), ["fast-chapter"]);
    assert_eq!(report[0].message, "this chapter speaks 210 words a minute (42 words in 12 s)");
    assert_eq!(report[0].location.as_ref().map(|l| l.line), Some(3));
    // The same words with a longer pause at the end (14 s): 180 words a minute, no warning.
    assert!(warnings(40, 9.0, 14.0).is_empty());
}

#[test]
fn the_count_is_the_words_that_the_narrator_spoke() {
    // 40 written words that the narrator speaks as 46 (numbers are their words): a warning.
    let report = spoken_warnings(40, Some(46), 14.0, 60.0);
    assert_eq!(report[0].message, "this paragraph speaks 46 words (14 s) with no pause");
    // 46 written words that the narrator speaks as 45: none.
    assert!(spoken_warnings(46, Some(45), 14.0, 60.0).is_empty());
    // An estimate has no count: no warning, also for a long and fast paragraph.
    assert!(spoken_warnings(80, None, 9.0, 12.0).is_empty());
}

/// Draws a chapter (lint mode) with one paragraph of two says of two words each: a move under
/// the first say, none under the second, so one picture holds over both. The paragraph speaks
/// `speech` seconds; with `timed`, the narrator gives its word times (one word each quarter of
/// the speech), else it is an estimate. It returns the warnings.
fn held_warnings(speech: f64, timed: bool) -> Vec<Diagnostic> {
    let rate = 100.0;
    let at = |seconds: f64| (seconds * rate) as i64;
    let text = "One square. It stays.";
    let words = if timed {
        text.split(' ')
            .enumerate()
            .map(|(i, w)| Word { text: w.into(), start_frame: at(2.0 + speech * i as f64 / 4.0) })
            .collect()
    } else {
        vec![]
    };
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
        &Place::new("chapter.ts", 3, 1),
        Header { heading: "A heading", metaphor: "a sheet", camera: "off" },
    );
    s.paragraph(&Place::new("chapter.ts", 7, 1), vec![]).unwrap();
    s.say(&Place::new("chapter.ts", 8, 1), "One square.").unwrap();
    s.open(&Place::new("chapter.ts", 9, 1), "a square appears", Some("25%")).unwrap();
    s.say(&Place::new("chapter.ts", 10, 1), "It stays.").unwrap();
    s.finish().unwrap();
    s.report()
        .iter()
        .filter(|d| d.code.as_deref() == Some("held-picture-speech"))
        .cloned()
        .collect()
}

#[test]
fn a_picture_held_over_a_long_speech_is_a_warning_on_the_narrator_clock() {
    assert_eq!(HELD_SPEECH, 14.0);
    // The two says speak 15 s on the narrator's clock: a warning at the last say of the hold.
    let report = held_warnings(15.0, true);
    assert_eq!(report.len(), 1);
    assert_eq!(report[0].message, "this picture holds for 15 s of speech across 2 spoken lines");
    assert_eq!(report[0].location.as_ref().map(|l| l.line), Some(10));
    // 13 s: no warning.
    assert!(held_warnings(13.0, true).is_empty());
    // An estimate has no word times: no warning, also for a long speech.
    assert!(held_warnings(30.0, false).is_empty());
}
