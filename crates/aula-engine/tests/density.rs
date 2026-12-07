//! The density warnings of the render pass (#798): a long paragraph, and a fast chapter.

use aula_core::color::BLACK;
use aula_engine::narration::Cue;
use aula_engine::{
    Chapter, Diagnostic, FAST_CHAPTER, Header, LONG_PARAGRAPH, Narration, Options, Place,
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
