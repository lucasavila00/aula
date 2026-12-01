//! A chapter drawn against its first cues (a partial render, as the web app draws a chapter
//! while it is narrated) looks the same as the whole chapter, frame by frame, up to its last
//! frame. The Lottie of a prefix is not the start of the whole Lottie (the recorder decides
//! keyframes and layers for a whole span), so the test compares rasters.

use std::cell::RefCell;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::rc::Rc;

use aula_core::Color;
use aula_core::anim::fade_in;
use aula_core::color::WHITE;
use aula_core::shapes::{circle, square};
use aula_engine::narration::{self, Cue, Word};
use aula_engine::{
    Chapter, ChapterText, Diagnostic, Header, Narration, Options, Place, Theme, Timed,
};
use aula_lottie::{Recorder, Recording};

use crate::Player;

const FPS: f64 = 15.0;
const RATE: i64 = 1000;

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

/// The cues of the chapter, in samples at 1000 a second: the text, the start, the speech
/// start and the end of the speech. The pause after the heading is 1.1 s, after a paragraph
/// 0.25 s. Cue 2 is 0.25 s long: the 2 s play on its first word runs past its narrated end.
const CUES: [(&str, i64, i64, i64); 4] = [
    ("A heading.", 0, 1400, 2900),
    ("First a square appears.", 4000, 4000, 5500),
    ("Then it grows.", 5750, 5750, 6000),
    ("And a circle comes.", 6250, 6250, 9250),
];

/// The narration of the first `k` cues of chapter 1 of 2, narrated alone.
fn meta(k: usize) -> Narration {
    let end = CUES.get(k).map_or(CUES[3].3, |c| c.1);
    let cues = CUES[..k]
        .iter()
        .map(|&(text, start, speech, end)| {
            let words: Vec<&str> = text.split(' ').collect();
            let step = (end - speech) / words.len() as i64;
            let mut at = 0;
            let words = words
                .iter()
                .enumerate()
                .map(|(i, w)| {
                    let word =
                        Word { text: (*w).into(), char: at, start_frame: speech + i as i64 * step };
                    at += w.len() + 1;
                    word
                })
                .collect();
            Cue {
                text: text.into(),
                start_frame: start,
                speech_start_frame: speech,
                end_frame: end,
                words,
            }
        })
        .collect();
    Narration {
        sample_rate: RATE as f64,
        duration_seconds: end as f64 / RATE as f64,
        cues,
        chapters: vec![
            narration::Chapter { first_cue: 0, start_frame: 0, end_frame: 0 },
            narration::Chapter { first_cue: 0, start_frame: 0, end_frame: end },
        ],
    }
}

fn here() -> Place {
    Place::new(file!(), line!(), column!())
}

/// The rows of the chapter, as the runner gives them: it stops before the first paragraph
/// that is not narrated. The text pass (`narrated` = all) runs no moves.
fn write(c: &mut Chapter, narrated: usize, moves: bool) -> Result<(), Diagnostic> {
    c.header(&here(), Header { heading: "A heading", metaphor: "shapes" });
    let paragraphs: [(&str, Box<dyn Fn(&mut Chapter)>); 3] = [
        ("First a square appears.", Box::new(|c| c.play(&here(), fade_in(&square(2.0))))),
        ("Then it grows.", Box::new(|c| c.play(&here(), fade_in(&circle(1.5)).run_time(2.0)))),
        ("And a circle comes.", Box::new(|c| c.play(&here(), fade_in(&circle(0.5))))),
    ];
    for (n, (say, play)) in paragraphs.iter().enumerate() {
        if n >= narrated {
            break;
        }
        c.paragraph(&here(), vec![])?;
        c.say(&here(), say)?;
        c.show(&here(), "a shape appears")?;
        if moves {
            play(c);
        }
    }
    c.finish()
}

fn text() -> ChapterText {
    let mut c = Chapter::text_pass(1, 2, theme());
    write(&mut c, usize::MAX, false).unwrap();
    c.text().clone()
}

/// The Lottie of chapter 1 drawn against its first `k` cues, and the narrated end in frames.
fn lottie(k: usize, partial: bool) -> Result<(Vec<u8>, usize), Diagnostic> {
    let recording = Rc::new(RefCell::new(Recording::default()));
    let options = Options { fps: FPS, lint: false, text: Some(text()), partial };
    let sink = Box::new(Recorder(recording.clone()));
    let mut c = Chapter::new(&meta(k), 1, theme(), options, Some(sink))?;
    let narrated = c.narrated_paragraphs();
    write(&mut c, narrated, true)?;
    let end = (c.chapter_seconds() * FPS).round() as usize;
    let json = recording.borrow().lottie("prefix", FPS, [0.0, 0.0, 0.0]);
    Ok((serde_json::to_vec(&json).unwrap(), end))
}

fn digest(rgba: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    rgba.hash(&mut hasher);
    hasher.finish()
}

#[test]
fn a_prefix_looks_like_the_whole_chapter_up_to_its_last_frame() {
    let (whole, _) = lottie(4, false).unwrap();
    let mut whole = Player::parse(&whole).unwrap();
    let mut frames: Vec<u64> = Vec::new();
    for k in 1..=3 {
        let (prefix, end) = lottie(k, true).unwrap();
        let mut prefix = Player::parse(&prefix).unwrap();
        let count = prefix.frames();
        if k == 3 {
            // The 2 s play of cue 2 runs to its end, past the narrated end.
            assert!(count > end + 20, "{count} frames, the narration ends at {end}");
        } else {
            // The picture holds to the narrated end; the chapter card ends before it.
            assert_eq!(count, end, "cue {k}");
        }
        while frames.len() < count {
            frames.push(digest(whole.frame(frames.len() as f64)));
        }
        for (f, expected) in frames.iter().enumerate().take(count) {
            assert_eq!(digest(prefix.frame(f as f64)), *expected, "prefix of {k} cues, frame {f}");
        }
    }
}

#[test]
fn a_prefix_is_an_error_unless_the_render_is_partial() {
    let Err(error) = lottie(2, false) else { panic!("a prefix must fail without partial") };
    assert!(error.message.contains("older than the text"), "{error:?}");
    assert!(lottie(2, true).is_ok());
}
