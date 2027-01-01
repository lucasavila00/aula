//! The pace of a chapter and of a video (#811), on a small chapter with known pauses, moves
//! and waits.

use aula_diagnostic::Location;
use aula_mobject::color::BLACK;
use aula_stage::Chapter;
use aula_timing::SayPart;
use aula_timing::narration::Narration;
use aula_timing::narration::{NarrationCue, Word};
use aula_timing::pace::{Pace, PaceParagraph, PaceStretch};

/// 24 kHz: 400 samples a frame at 60 frames a second.
const RATE: f64 = 24000.0;

fn at(seconds: f64) -> i64 {
    (seconds * RATE) as i64
}

fn line(n: u32) -> Location {
    Location::new("chapter.ts", n, 1)
}

/// A cue whose words start at `starts` (seconds), with its speech from the first word to `end`.
fn cue(text: &str, spoken: Option<usize>, starts: &[f64], end: f64) -> NarrationCue {
    let words = aula_timing::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, &s)| Word { text: text.into(), start: at(s) })
        .collect();
    NarrationCue {
        sentences: vec![],
        text: text.into(),
        spoken,
        speech_start: at(starts[0]),
        end: at(end),
        words,
    }
}

/// The narration of the chapter: the heading speaks from 0 s to 1 s (2 words), then 1 s of
/// pause. Paragraph 1 speaks from 2 s to 5 s: "A line ends there." from 2 s, and "It then
/// restarts." from 4 s. Then 1 s of pause. Paragraph 2 speaks "The end comes." from 6 s to 7 s,
/// then 4 s of pause: the audio is 11 s. The narrator spoke `second` words for paragraph 2.
fn narration(spoken: bool, second: usize) -> Narration {
    let count = |n: usize| spoken.then_some(n);
    Narration {
        sample_rate: RATE,
        end: at(11.0),
        cues: vec![
            cue("A heading.", count(2), &[0.0, 0.5], 1.0),
            cue(
                "A line ends there. It then restarts.",
                count(7),
                &[2.0, 2.25, 2.5, 2.75, 4.0, 4.25, 4.5],
                5.0,
            ),
            cue("The end comes.", count(second), &[6.0, 6.25, 6.5], 7.0),
        ],
    }
}

/// Draws the chapter with no sink as chapter `chapter`. The first move runs 3 s under a say of
/// 2 s: the narration waits 1 s before "It". The other two moves take a quarter of their say.
/// The picture changes at 0 s (the card), 2 s, 5 s (after the wait) and 7 s; the chapter ends
/// at 12 s.
fn draw(chapter: usize, narration: &Narration) -> Chapter {
    let mut s = Chapter::new(narration, chapter, 2, BLACK, None);
    s.header(&line(3), vec![SayPart::plain("A heading")], "a sheet", Some("off"));
    s.paragraph(&line(7), vec![], 0.0, None).unwrap();
    s.say(&line(8), vec![SayPart::plain("A line ends there.")]).unwrap();
    s.show(&line(9), "a line appears", Some("3s")).unwrap();
    s.wait(&line(10), None).unwrap();
    s.say(&line(10), vec![SayPart::plain("It then restarts.")]).unwrap();
    s.show(&line(11), "the line rises", Some("25%")).unwrap();
    s.wait(&line(12), None).unwrap();
    s.paragraph(&line(13), vec![], 0.0, None).unwrap();
    s.say(&line(14), vec![SayPart::plain("The end comes.")]).unwrap();
    s.show(&line(15), "the line fades", Some("25%")).unwrap();
    s.wait(&line(16), None).unwrap();
    s.finish().unwrap();
    s
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn the_pace_of_a_chapter_has_every_number() {
    let s = draw(1, &narration(true, 3));
    assert_eq!(s.move_starts(), [120, 300, 420]);
    // The narration waits 1 s before "It", which starts at 4 s.
    assert_eq!(s.timeline().cues[1].pieces[1].at, at(5.0));
    let pace = s.pace().expect("a counted narration has a pace");
    // 12 spoken words (2 + 7 + 3) in 12 s: 11 s of audio and the wait of 1 s.
    assert_eq!(pace.words, 12);
    assert!(close(pace.seconds, 12.0));
    assert!(close(pace.words_a_minute, 60.0));
    // The paragraph of 7 words speaks 3 s, at line 7.
    assert_eq!(
        pace.longest_paragraph,
        Some(PaceParagraph { words: 7, seconds: 3.0, place: Some(line(7)) })
    );
    // Silence: 1 s after the heading, the wait of 1 s, 1 s after paragraph 1, and 4 s after
    // paragraph 2. 7 s of 12 s.
    assert!(close(pace.silence, 7.0));
    assert!(close(pace.silence_share, 7.0 / 12.0));
    // The longest: the 4 s after paragraph 2, from 8 s (7 s of audio, after the wait).
    assert_eq!(
        pace.longest_silence,
        Some(PaceStretch { seconds: 4.0, at: 8.0, place: Some(line(13)) })
    );
    // The longest still picture: from the last move (7 s) to the end (12 s).
    assert_eq!(
        pace.longest_still,
        Some(PaceStretch { seconds: 5.0, at: 7.0, place: Some(line(15)) })
    );
    // Two shots: 2 s to 5 s, and 5 s to 7 s. The mean is 2.5 s.
    assert_eq!(pace.shots, 2);
    assert!(close(pace.shot_seconds, 5.0));
    assert_eq!(pace.mean_shot, Some(2.5));
    // One wait of 1 s.
    assert_eq!(pace.waits, 1);
    assert!(close(pace.wait_seconds, 1.0));
    // The chapter draws no picture at all, so each paragraph's slide is empty (#1262): the only
    // findings of the engine. The wait of 1 s is a fact of its move.
    let codes: Vec<_> = s.problems().filter_map(|d| d.code.as_deref()).collect();
    assert_eq!(codes, ["slide-empty", "slide-empty"]);
    assert!(s.timed_moves().iter().any(|m| close(m.narration_waits, 1.0)));
}

#[test]
fn a_wait_in_the_speech_is_a_silence_at_its_move() {
    // Short pauses (0.5 s each): the wait of 1 s, at 4 s for the move of line 9, is the
    // longest silence.
    let mut n = narration(true, 3);
    n.end = at(7.0);
    n.cues[0] = cue("A heading.", Some(2), &[0.0, 0.5], 1.5);
    n.cues[2] = cue("The end comes.", Some(3), &[5.5, 5.75, 6.0], 6.5);
    let s = draw(1, &n);
    let pace = s.pace().unwrap();
    assert_eq!(
        pace.longest_silence,
        Some(PaceStretch { seconds: 1.0, at: 4.0, place: Some(line(9)) })
    );
    // 0.5 s after the heading, the wait, 0.5 s after each paragraph.
    assert!(close(pace.silence, 2.5));
}

#[test]
fn the_pace_of_a_video_adds_its_chapters() {
    let a = draw(1, &narration(true, 3)).pace().cloned().unwrap();
    // The narrator speaks paragraph 2 of the second chapter as 9 words (a number is its words).
    let b = draw(2, &narration(true, 9)).pace().cloned().unwrap();
    let video = Pace::video(&[a.clone(), b]);
    assert_eq!(video.words, 30);
    assert!(close(video.seconds, 24.0));
    assert!(close(video.words_a_minute, 75.0));
    assert!(close(video.silence_share, 14.0 / 24.0));
    assert_eq!(
        video.longest_paragraph,
        Some(PaceParagraph { words: 9, seconds: 1.0, place: Some(line(13)) })
    );
    // Equal stretches: the first chapter's.
    assert_eq!(video.longest_silence, a.longest_silence);
    assert_eq!(video.longest_still, a.longest_still);
    assert_eq!(video.shots, 4);
    assert_eq!(video.mean_shot, Some(2.5));
    assert_eq!(video.waits, 2);
    assert!(close(video.wait_seconds, 2.0));
}

#[test]
fn an_estimate_and_an_intro_that_is_only_the_title_have_no_pace() {
    assert_eq!(draw(1, &narration(false, 3)).pace(), None);
    let mut title = Chapter::new(&narration(true, 3), 0, 2, BLACK, None);
    title.header(&line(3), vec![SayPart::plain("A title")], "", Some("off"));
    title.finish().unwrap();
    assert_eq!(title.pace(), None);
}

#[test]
fn the_title_is_not_in_the_pace_of_the_intro() {
    let pace = draw(0, &narration(true, 3)).pace().cloned().unwrap();
    // The 2 words of the title, its second and the pause of 1 s after it are not there.
    assert_eq!(pace.words, 10);
    assert!(close(pace.seconds, 10.0));
    assert!(close(pace.silence, 6.0));
}
