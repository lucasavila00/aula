//! The lead of a paragraph: each move starts a little before the first word of its say (a
//! J-cut), but never before the end of the move before it or before the frame that the chapter
//! reached (the card). Only the start moves.

use aula_core::color::BLACK;
use aula_engine::narration::{Cue, Sentence, Word};
use aula_engine::{Chapter, Diagnostic, Header, Narration, Options};

macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

/// A heading cue (2 s) and one paragraph cue at 24 kHz, 10 s in all. At 60 frames a second,
/// "A" (the first word) is frame 130 and "It" (the first word of the second say) is frame 355.
fn narration() -> Narration {
    with_margin(0)
}

/// [`narration`] where the samples of each sentence of the paragraph start `margin` samples
/// before its first word: a voice keeps some of its audio before the first sound of a sentence.
/// The sentences start at word 0 ("A") and word 4 ("It").
fn with_margin(margin: i64) -> Narration {
    let text = "A line ends there. It then restarts.";
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_engine::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words, sentences| Cue {
        sentences,
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![], vec![]),
            cue(
                text,
                48000,
                52000 - margin,
                232000,
                words,
                vec![
                    Sentence { word: 0, start_frame: 52000 - margin },
                    Sentence { word: 4, start_frame: 142000 - margin },
                ],
            ),
        ],
    }
}

/// What a drawing gives: the frame where each move started, and the waits of the narration
/// (audio sample, samples).
#[derive(Debug, PartialEq)]
struct Drawn {
    starts: Vec<i64>,
    waits: Vec<(i64, i64)>,
    seconds: f64,
}

/// Draws the chapter of [`narration`] with a lead of `lead` seconds: the card holds the picture
/// for `card` seconds, then one paragraph of two says, with a move of timing `first` (one
/// part: a wait) under the first say and a move of `25%` under the second.
fn draw(lead: f64, card: f64, first: &str) -> Result<Drawn, Diagnostic> {
    draw_on(&narration(), lead, card, first)
}

/// [`draw`] on the narration `n`.
fn draw_on(n: &Narration, lead: f64, card: f64, first: &str) -> Result<Drawn, Diagnostic> {
    let mut s = Chapter::new(n, 1, 2, BLACK, Options { lint: true }, None);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.hold(&here!(), Some(card))?;
    s.paragraph_with_lead(&here!(), vec![], lead)?;
    s.say(&here!(), "A line ends there.")?;
    s.show(&here!(), "something appears", Some(first))?;
    s.hold(&here!(), None)?;
    s.say(&here!(), "It then restarts.")?;
    s.show(&here!(), "the second line rises", Some("25%"))?;
    s.finish()?;
    Ok(Drawn { starts: s.move_starts().to_vec(), waits: s.waits(), seconds: s.chapter_seconds() })
}

#[test]
fn with_no_lead_a_move_starts_on_its_first_word() {
    let drawn = draw(0.0, 0.0, "25%").unwrap();
    assert_eq!(drawn.starts, [130, 355]);
    assert_eq!(drawn.waits, []);
}

#[test]
fn a_lead_starts_each_move_that_much_before_its_first_word() {
    // 0.1 s is 6 frames.
    let drawn = draw(0.1, 0.0, "25%").unwrap();
    assert_eq!(drawn.starts, [124, 349]);
    assert_eq!(drawn.waits, []);
    // Only the start moves: the chapter keeps its length.
    assert_eq!(drawn.seconds, draw(0.0, 0.0, "25%").unwrap().seconds);
}

#[test]
fn a_move_does_not_start_before_the_move_before_it_ends() {
    // The first move runs 3.8 s (228 frames) from frame 124 to frame 352: after the start of
    // the lead of the second move (349), before its word (355). The second move starts when the
    // first one ends, and the narration does not wait.
    let drawn = draw(0.1, 0.0, "3.8s").unwrap();
    assert_eq!(drawn.starts, [124, 352]);
    assert_eq!(drawn.waits, []);
}

#[test]
fn the_narration_waits_only_for_a_move_that_ends_after_the_word() {
    // The first move runs 4 s (240 frames). With no lead it ends at frame 370, 15 frames after
    // "It"; with the lead it starts 6 frames earlier, so the narration waits 9 frames.
    let none = draw(0.0, 0.0, "4s").unwrap();
    assert_eq!(none.starts, [130, 370]);
    assert_eq!(none.waits, [(142000, 15 * 400)]);
    let led = draw(0.1, 0.0, "4s").unwrap();
    assert_eq!(led.starts, [124, 364]);
    assert_eq!(led.waits, [(142000, 9 * 400)]);
}

#[test]
fn a_move_does_not_start_before_the_card_docks() {
    // The card holds the picture to frame 130, the first word: the first move starts there,
    // with no lead and no wait.
    let drawn = draw(0.1, 130.0 / 60.0, "25%").unwrap();
    assert_eq!(drawn.starts, [130, 349]);
    assert_eq!(drawn.waits, []);
    // A card that docks after the first word: the narration waits for the card, as with no
    // lead.
    assert_eq!(draw(0.1, 2.5, "25%").unwrap().waits, draw(0.0, 2.5, "25%").unwrap().waits);
}

#[test]
fn a_move_does_not_start_before_the_chapter_start() {
    // A lead of 10 s: the first move starts at the chapter start, and the second one when the
    // first one ends (25% of its say of 225 frames: 56 frames).
    let drawn = draw(10.0, 0.0, "25%").unwrap();
    assert_eq!(drawn.starts, [0, 56]);
    assert_eq!(drawn.waits, []);
}

#[test]
fn a_lead_below_0_or_not_a_number_is_an_error_at_the_paragraph() {
    for lead in [-0.1, f64::NAN, f64::INFINITY] {
        let error = draw(lead, 0.0, "25%").unwrap_err();
        assert_eq!(error.code.as_deref(), Some("paragraph-bad-lead"), "{lead}");
    }
}

#[test]
fn a_wait_for_the_first_word_of_a_sentence_is_before_the_samples_of_the_sentence() {
    // The samples of each sentence start 150 ms (3600 samples) before its first word: the margin
    // before its first sound. A wait never comes between that margin and the word.
    // The card docks after the first word of the cue: the wait is before the first sentence.
    let card = draw_on(&with_margin(3600), 0.0, 2.5, "25%").unwrap();
    let plain = draw(0.0, 2.5, "25%").unwrap();
    assert_eq!(plain.waits.len(), 1);
    assert_eq!(card.waits, [(52000 - 3600, plain.waits[0].1)]);
    // A long move under the first say: the wait is before the second sentence.
    assert_eq!(
        draw_on(&with_margin(3600), 0.0, 0.0, "4s").unwrap().waits,
        [(142000 - 3600, 15 * 400)]
    );
    // The picture and the words stay where they were: only the place of the silence moves.
    assert_eq!(draw_on(&with_margin(3600), 0.0, 0.0, "4s").unwrap().starts, [130, 370]);
}
