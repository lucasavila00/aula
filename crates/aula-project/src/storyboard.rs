//! The storyboard of a project: the notes its chapters write (the chapter metaphor, the
//! notes of the open moves and of the moves), the engine's checks on them (the structure of
//! the chapter), and the timeline of a chapter on its narration. Every finding names its
//! chapter line. Style rules belong to the kit (paragraph checks); the reviewer decides
//! whether a storyboard is *good*.

use aula_engine::chapter::FPS;
use aula_engine::narration::{frame_at, sample_at};
use aula_engine::{ChapterText, Diagnostic, Narration, Place};

/// A spoken line or an embed in the review script.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptBeatKind {
    /// A `say` row.
    Say,
    /// An `embed` clip between says.
    Embed,
}

/// One beat of `aula script`: its time on the engine clock, its kind, and its text.
#[derive(Debug, Clone, PartialEq)]
pub struct ScriptBeat {
    /// Seconds from the chapter start, on the frame grid of the picture.
    pub seconds: f64,
    /// A say, or an embed.
    pub kind: ScriptBeatKind,
    /// The spoken words, or the embed note.
    pub text: String,
    /// Show/open notes of the moves of this say (empty for an embed).
    pub on_screen: Vec<String>,
}

/// The frame where each paragraph of a chapter (`text`, against its `narration`) starts: its
/// cue start, from the chapter start on the engine's frame grid, in order, up to the last
/// narrated one. The frame where each move starts is the drawing's (`Chapter::move_starts`).
pub fn paragraph_frames(narration: &Narration, text: &ChapterText) -> Vec<i64> {
    let at = |sample: i64| frame_at(sample, narration.sample_rate, FPS);
    (0..text.paragraphs.len())
        .map_while(|n| narration.cues.get(n + 1).map(|cue| at(cue.start_frame)))
        .collect()
}

/// Seconds on the picture frame grid for audio sample `sample`.
fn seconds_at(narration: &Narration, sample: i64) -> f64 {
    frame_at(sample, narration.sample_rate, FPS) as f64 / FPS
}

/// The review beats of a chapter: each say and each embed, with the notes of its moves.
/// Times use the engine clock (`frame_at`, `sample_at`, and `Embed::held`).
pub fn script_beats(narration: &Narration, text: &ChapterText) -> Vec<ScriptBeat> {
    let mut beats = Vec::new();
    for (n, p) in text.paragraphs.iter().enumerate() {
        let Some(cue) = narration.cues.get(n + 1) else { break };
        let at = |word: usize| seconds_at(narration, sample_at(cue, word));
        for (k, say) in p.says.iter().enumerate() {
            let on_screen: Vec<String> =
                p.moves.iter().filter(|m| m.say == k).map(|m| m.note.clone()).collect();
            beats.push(ScriptBeat {
                seconds: at(p.first_word(k)),
                kind: ScriptBeatKind::Say,
                text: say.text.clone(),
                on_screen,
            });
            for e in p.embeds.iter().filter(|e| e.say == k) {
                beats.push(ScriptBeat {
                    seconds: at(p.first_word(k + 1)) - e.held() as f64 / FPS,
                    kind: ScriptBeatKind::Embed,
                    text: e.note.clone(),
                    on_screen: vec![],
                });
            }
        }
    }
    beats
}

/// The timeline of a chapter (`text`, against its `narration`): its heading and file, then
/// each paragraph with its notes, and each `say`, move and embed with its chapter line and its
/// second after the chapter start, on the frame grid. The `narration` is the one on the clock
/// of the picture (`Chapter::narration`), with the waits for the moves and for the clips: a
/// clip starts before the words of the next `say` by its length and its tail. `starts` is the
/// frame where each move started in the drawing (`Chapter::move_starts`), in order: a move
/// with a lead starts before its `say`. A move that is not in it (the drawing stopped before
/// it) gets the second of its `say`.
pub fn timeline(narration: &Narration, text: &ChapterText, starts: &[i64]) -> Vec<String> {
    let file = text.place.as_ref().map_or("", |p| p.file.as_str());
    // Rounded as JavaScript's `toFixed(1)` rounds (a tie goes up), so `aula script` and the
    // timeline give the same length: `{:.1}` sends a tie such as 18.25 to the even digit.
    let tenths = (narration.seconds() * 10.0).round() / 10.0;
    let mut out = vec![format!("{} ({tenths:.1} s)  {file}", text.heading)];
    let mut starts = starts.iter();
    for (n, p) in text.paragraphs.iter().enumerate() {
        let Some(cue) = narration.cues.get(n + 1) else { break };
        let at = |word: usize| seconds_at(narration, sample_at(cue, word));
        let line = p.place.as_ref().map_or(0, |p| p.line);
        out.push(format!(
            "{line:>5} {:6.1}s paragraph",
            seconds_at(narration, cue.speech_start_frame)
        ));
        for (key, values) in &p.notes {
            out.push(format!("        {key}: {}", values.join(", ")));
        }
        for (k, say) in p.says.iter().enumerate() {
            out.push(format!(
                "{:>5} {:6.1}s   say  {}",
                say.place.line,
                at(p.first_word(k)),
                say.text
            ));
            for m in p.moves.iter().filter(|m| m.say == k) {
                let state = if m.done { "show" } else { "open" };
                let start = starts.next().map_or(at(p.first_word(k)), |&f| f as f64 / FPS);
                out.push(format!(
                    "{:>5} {start:6.1}s   {state} {} ({})",
                    m.place.line, m.note, m.timing
                ));
            }
            for e in p.embeds.iter().filter(|e| e.say == k) {
                out.push(format!(
                    "{:>5} {:6.1}s   embed {} ({}, {})",
                    e.place.line,
                    at(p.first_word(k + 1)) - e.held() as f64 / FPS,
                    e.note,
                    e.path,
                    e.length()
                ));
            }
        }
    }
    out
}

/// More than this many spoken lines for each picture change is a warning. Measured on the
/// chapters in `projects/` and `examples/`: their ratios sit near 1.0 (p90 about 1.3; one
/// clip example reaches 3.5). A good chapter is about one spoken line for each picture.
const MAX_SAYS_PER_PICTURE: f64 = 2.0;

/// Two or more spoken lines in a row with no new picture is a warning. Measured chapters
/// keep at most one bare `say` between picture changes.
const MAX_BARE_SAYS: usize = 1;

/// When one picture covers two or more spoken lines, more than this many seconds of speech
/// (from a word count at 2.5 words a second) is a warning. Measured multi-say holds stay at
/// or under 12.8 s. A quiet hold with no speech is not speech, so it does not warn.
const MAX_HELD_SPEECH_SECS: f64 = 14.0;

/// Spoken words per second for the held-speech estimate (no narrator clock in this pass).
const WORDS_PER_SECOND: f64 = 2.5;

/// The findings of the engine's rules on the text of a chapter, each at its chapter line. They
/// need no narration. Sparse-picture warnings use the row counts and a word-count estimate of
/// speech, so they run in `aula check` with the other text rules (not only in `preview`).
pub fn check(text: &ChapterText) -> Vec<Diagnostic> {
    let mut problems = Vec::new();
    let mut push = |at: &Option<Place>, code: &str, message: String, hint: &str| {
        let d = Diagnostic::warning(message).code(code).at_opt(at.clone());
        problems.push(if hint.is_empty() { d } else { d.hint(hint) });
    };
    if text.metaphor.trim().is_empty() {
        push(
            &text.place,
            "no-metaphor",
            "defineChapter: no metaphor".into(),
            "name the one recurring picture of the chapter",
        );
    }
    let mut says = 0usize;
    let mut pictures = 0usize;
    for p in &text.paragraphs {
        if p.moves.is_empty() && p.embeds.is_empty() {
            push(
                &p.place,
                "paragraph-no-move",
                "the paragraph has no move".into(),
                "add a show`…` with what changes on screen",
            );
        }
        says += p.says.len();
        pictures += p.moves.len() + p.embeds.len();
        sparse_picture_holds(p, &mut push);
    }
    if pictures > 0 {
        let ratio = says as f64 / pictures as f64;
        if ratio > MAX_SAYS_PER_PICTURE {
            push(
                &text.place,
                "sparse-pictures",
                format!(
                    "this chapter has {says} spoken lines for {pictures} picture changes ({ratio:.1} lines each)"
                ),
                "write about one spoken line for each picture change; split long holds into new shows",
            );
        }
    }
    problems
}

/// Warns when several spoken lines share one picture, or when that hold is long in speech.
fn sparse_picture_holds(
    p: &aula_engine::ParagraphText,
    push: &mut impl FnMut(&Option<Place>, &str, String, &str),
) {
    let has_picture =
        |say: usize| p.moves.iter().any(|m| m.say == say) || p.embeds.iter().any(|e| e.say == say);
    let mut bare = 0usize;
    let mut hold_from: Option<usize> = None;
    let mut ends: Vec<(usize, usize)> = Vec::new();
    for (i, say) in p.says.iter().enumerate() {
        if has_picture(i) {
            if let Some(from) = hold_from
                && i > from
            {
                ends.push((from, i - 1));
            }
            hold_from = Some(i);
            bare = 0;
            continue;
        }
        bare += 1;
        if bare == MAX_BARE_SAYS + 1 {
            let at = Some(say.place.clone());
            push(
                &at,
                "held-picture-says",
                format!("{bare} spoken lines in a row have no new picture"),
                "add a show under a spoken line, or join lines that share one still picture",
            );
        }
    }
    if let (Some(from), Some(last)) = (hold_from, p.says.len().checked_sub(1)) {
        ends.push((from, last));
    }
    for (from, until) in ends {
        let count = until - from + 1;
        if count < 2 {
            continue;
        }
        let words: usize =
            p.says[from..=until].iter().map(|s| aula_engine::words(&s.text).len()).sum();
        let seconds = words as f64 / WORDS_PER_SECOND;
        if seconds > MAX_HELD_SPEECH_SECS {
            let at = Some(p.says[until].place.clone());
            push(
                &at,
                "held-picture-speech",
                format!(
                    "this picture holds for about {seconds:.0} s of speech across {count} spoken lines"
                ),
                "add a show for a later spoken line, or shorten the words on this still picture",
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_engine::{Move, ParagraphText, Say};

    fn at() -> Place {
        Place::new("chapter.js", 7, 3)
    }

    fn paragraph(says: &[&str], moves: &[(usize, &str)]) -> ParagraphText {
        ParagraphText {
            place: Some(at()),
            notes: vec![],
            says: says.iter().map(|t| Say::plain(at(), t)).collect(),
            embeds: vec![],
            moves: moves
                .iter()
                .map(|(k, note)| Move {
                    place: at(),
                    note: note.to_string(),
                    timing: "25%".into(),
                    done: false,
                    say: *k,
                })
                .collect(),
        }
    }

    fn chapter(paragraphs: Vec<ParagraphText>) -> ChapterText {
        ChapterText {
            place: Some(at()),
            heading: "Funding".into(),
            heading_spoken: "Funding".into(),
            metaphor: "the sheet".into(),
            paragraphs,
        }
    }

    /// The estimated narration of the one chapter of `text`.
    fn estimate(text: &ChapterText) -> Narration {
        let script = crate::narration::script("T", "T", std::slice::from_ref(text));
        crate::narration::estimate(&script[1])
    }

    #[test]
    fn a_clean_chapter_passes() {
        let text = chapter(vec![
            paragraph(
                &[
                    "A new square joins the row",
                    "and the row grows by the same width, so its height stays.",
                ],
                &[(0, "a square appears"), (1, "the row grows")],
            ),
            paragraph(&["So the height stays."], &[(0, "the top line holds")]),
        ]);
        assert_eq!(check(&text), Vec::<Diagnostic>::new());
    }

    #[test]
    fn a_paragraph_with_no_move() {
        let text = chapter(vec![
            paragraph(&["A square", "joins the row."], &[(0, "a square appears")]),
            paragraph(&["So."], &[]),
        ]);
        let problems = check(&text);
        // The empty second paragraph warns first; the chapter ratio (3 says, 1 picture) warns after.
        assert_eq!(
            problems.iter().map(|p| p.code.as_deref()).collect::<Vec<_>>(),
            [Some("paragraph-no-move"), Some("sparse-pictures")]
        );
        assert_eq!(problems[0].message, "the paragraph has no move");
    }

    #[test]
    fn too_many_spoken_lines_per_picture_warns() {
        let text = chapter(vec![paragraph(
            &[
                "One line names the square.",
                "Two keeps the same picture.",
                "Three still has no change.",
                "Four is still the first picture.",
            ],
            &[(0, "a square appears")],
        )]);
        let problems = check(&text);
        let codes: Vec<_> = problems.iter().map(|p| p.code.as_deref()).collect();
        assert!(codes.contains(&Some("sparse-pictures")), "{problems:?}");
        assert!(codes.contains(&Some("held-picture-says")), "{problems:?}");
    }

    #[test]
    fn two_bare_says_in_a_row_warn() {
        let text = chapter(vec![paragraph(
            &[
                "A square appears on the left.",
                "Then the narrator keeps talking.",
                "And still no new picture shows.",
            ],
            &[(0, "a square appears")],
        )]);
        let problems = check(&text);
        assert_eq!(
            problems.iter().map(|p| p.code.as_deref()).collect::<Vec<_>>(),
            [Some("held-picture-says"), Some("sparse-pictures")]
        );
    }

    #[test]
    fn one_bare_say_is_allowed() {
        let text = chapter(vec![paragraph(
            &["A square appears on the left of the screen.", "It stays while we name it."],
            &[(0, "a square appears")],
        )]);
        assert_eq!(check(&text), Vec::<Diagnostic>::new());
    }

    #[test]
    fn a_long_multi_say_hold_warns_on_speech() {
        let long = "The same still picture stays on screen while the narrator reads this long line and then the next long line with no new change.";
        let text = chapter(vec![paragraph(&[long, long], &[(0, "a square appears")])]);
        let problems = check(&text);
        let codes: Vec<_> = problems.iter().map(|p| p.code.as_deref()).collect();
        assert!(codes.contains(&Some("held-picture-speech")), "{problems:?}");
    }

    #[test]
    fn a_paragraph_with_only_a_clip_needs_no_move() {
        let mut clip = paragraph(&["A clip plays."], &[]);
        clip.embeds.push(aula_engine::Embed {
            place: at(),
            note: "a test pattern".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: aula_engine::EmbedKind::Video,
            frames: 20,
            say: 0,
        });
        assert_eq!(check(&chapter(vec![clip])), Vec::<Diagnostic>::new());
    }

    #[test]
    fn a_move_after_an_emoji_starts_on_the_first_word_of_its_say() {
        use crate::narration::{Spoken, narration, script};
        let text = chapter(vec![paragraph(&["🙂 𝑥 is here.", "Then it grows."], &[(1, "x")])]);
        let lines = &script("T", "T", std::slice::from_ref(&text))[1];
        // Word i starts at second i.
        let spoken: Vec<Spoken> = lines
            .iter()
            .map(|l| Spoken {
                samples: 10_000,
                words: None,
                starts: Some((0..l.words.len()).map(|i| i as f64).collect()),
            })
            .collect();
        let n = narration(lines, &spoken, 1000.0).unwrap();
        let start = n.cues[1].speech_start_frame;
        // "Then" is word 4: 4 s after the start of the speech.
        assert_eq!(paragraph_frames(&n, &text), [frame_at(n.cues[1].start_frame, 1000.0, FPS)]);
        let lines = timeline(&n, &text, &[]);
        let seconds = frame_at(start + 4000, 1000.0, FPS) as f64 / FPS;
        assert!(lines[3].contains(&format!("{seconds:6.1}s   say  Then it grows.")), "{lines:?}");
    }

    #[test]
    fn timeline_prints_a_move_at_the_frame_where_it_started() {
        let text =
            chapter(vec![paragraph(&["A square joins the row."], &[(0, "a square appears")])]);
        let lines = timeline(&estimate(&text), &text, &[126]);
        let show = lines.iter().find(|l| l.contains("a square appears")).expect("a show line");
        assert!(show.contains("    2.1s   open a square appears (25%)"), "{lines:?}");
    }

    #[test]
    fn timeline_prints_the_file_and_the_notes() {
        let mut p = paragraph(&["A square joins the row."], &[(0, "a square appears")]);
        p.notes = vec![
            ("mechanism".into(), vec!["the row grows.".into()]),
            ("labels".into(), vec!["row".into(), "$250,000".into()]),
        ];
        let text = chapter(vec![p]);
        let lines = timeline(&estimate(&text), &text, &[]);
        assert!(lines[0].starts_with("Funding ("), "{lines:?}");
        assert!(lines[0].ends_with(")  chapter.js"), "{lines:?}");
        assert!(lines[1].ends_with("s paragraph"), "{lines:?}");
        assert_eq!(lines[2], "        mechanism: the row grows.");
        assert_eq!(lines[3], "        labels: row, $250,000");
    }

    #[test]
    fn script_beats_list_each_say_and_embed_on_the_engine_clock() {
        use aula_engine::{Embed, EmbedKind};
        let mut p = paragraph(&["A square joins the row.", "Then it grows."], &[(0, "a square")]);
        p.embeds = vec![Embed {
            place: Place::new("chapter.js", 9, 3),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            frames: 120,
            say: 0,
        }];
        let text = chapter(vec![p]);
        use crate::narration::{Spoken, narration, script};
        let lines = &script("T", "T", std::slice::from_ref(&text))[1];
        let spoken: Vec<Spoken> = lines
            .iter()
            .map(|l| Spoken {
                samples: 10_000,
                words: None,
                starts: Some((0..l.words.len()).map(|i| i as f64).collect()),
            })
            .collect();
        let before = narration(lines, &spoken, 1000.0).unwrap();
        let held = 135 * 1000 / 60;
        let next = sample_at(&before.cues[1], 5);
        let after = before.delayed(&[(next, held)]);
        let beats = script_beats(&after, &text);
        assert_eq!(beats.len(), 3);
        assert_eq!(beats[0].kind, ScriptBeatKind::Say);
        assert_eq!(beats[0].text, "A square joins the row.");
        assert_eq!(beats[0].on_screen, ["a square"]);
        assert_eq!(beats[1].kind, ScriptBeatKind::Embed);
        assert_eq!(beats[1].text, "the demo plays");
        assert!(beats[1].on_screen.is_empty());
        assert_eq!(beats[2].kind, ScriptBeatKind::Say);
        assert_eq!(beats[2].text, "Then it grows.");
        let start = frame_at(next, 1000.0, FPS) as f64 / FPS;
        assert!((beats[1].seconds - start).abs() < 1e-9);
        assert!((beats[2].seconds - (start + held as f64 / 1000.0)).abs() < 1e-9);
    }

    #[test]
    fn script_beats_use_character_weight_when_the_cue_has_no_word_times() {
        let text = chapter(vec![paragraph(
            &["Hi there.", "Next line now."],
            &[(0, "first"), (1, "second")],
        )]);
        let n = estimate(&text);
        assert!(n.cues[1].words.is_empty());
        let beats = script_beats(&n, &text);
        assert_eq!(beats.len(), 2);
        let cue = &n.cues[1];
        let expected = |word: usize| seconds_at(&n, sample_at(cue, word));
        assert!((beats[0].seconds - expected(0)).abs() < 1e-9);
        assert!((beats[1].seconds - expected(2)).abs() < 1e-9);
        // The old TypeScript copy split by word count; the engine uses character weight.
        let word_count = aula_engine::words(&cue.text).len().max(1) as i64;
        let by_words = seconds_at(
            &n,
            cue.speech_start_frame + 2 * (cue.end_frame - cue.speech_start_frame) / word_count,
        );
        assert!((beats[1].seconds - by_words).abs() > 1e-6, "engine weight must win");
    }

    #[test]
    fn timeline_prints_an_embed_at_the_start_of_its_clip() {
        use aula_engine::{Embed, EmbedKind};
        let mut p = paragraph(&["A square joins the row.", "Then it grows."], &[(0, "a square")]);
        p.embeds = vec![Embed {
            place: Place::new("chapter.js", 9, 3),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            frames: 120,
            say: 0,
        }];
        let text = chapter(vec![p]);
        use crate::narration::{Spoken, narration, script};
        let lines = &script("T", "T", std::slice::from_ref(&text))[1];
        let spoken: Vec<Spoken> = lines
            .iter()
            .map(|l| Spoken {
                samples: 10_000,
                words: None,
                starts: Some((0..l.words.len()).map(|i| i as f64).collect()),
            })
            .collect();
        let before = narration(lines, &spoken, 1000.0).unwrap();
        // 135 frames: 120 of the clip and 15 of the tail.
        let held = 135 * 1000 / 60;
        let next = sample_at(&before.cues[1], 5);
        let after = before.delayed(&[(next, held)]);
        let lines = timeline(&after, &text, &[]);
        let start = frame_at(next, 1000.0, FPS) as f64 / FPS;
        let embed = lines.iter().find(|l| l.contains("embed")).expect("an embed line");
        assert_eq!(
            embed,
            &format!("    9 {start:6.1}s   embed the demo plays (clips/demo.mp4, 2.0 s)")
        );
        let say = lines.iter().find(|l| l.contains("Then it grows.")).expect("the second say");
        assert!(say.contains(&format!("{:6.1}s", start + 135.0 / 60.0)), "{lines:?}");
    }
}
