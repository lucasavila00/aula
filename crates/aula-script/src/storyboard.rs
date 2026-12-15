//! The storyboard of a project: the notes its chapters write (the chapter metaphor, the
//! notes of the open moves and of the moves), and the timeline of a chapter on its narration.
//! The style rules of a storyboard belong to the kit (`@beff/aula-method`); the reviewer
//! decides whether a storyboard is *good*.

use aula_stage::narration::sample_at;
use aula_stage::{ChapterText, Narration, Place};

/// The kind of an item of the timeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemKind {
    /// The start of a paragraph: its cue.
    Paragraph,
    /// A `say` item.
    Say,
    /// A move with its function.
    Show,
    /// An open move: a `show` with no function.
    Open,
    /// An `embed`: a prepared clip between says.
    Embed,
}

/// The clip of an `embed` item: its file, as written, and its length (`2.0 s`).
#[derive(Debug, Clone, PartialEq)]
pub struct ItemClip {
    /// The file of the clip, as written, from the project folder.
    pub path: String,
    /// The length of the clip (`2.0 s`).
    pub length: String,
}

/// One item of the timeline of a chapter: a paragraph, a `say`, a move or an `embed`, with its
/// chapter line and its second.
#[derive(Debug, Clone, PartialEq)]
pub struct TimelineEntry {
    /// What the item is.
    pub kind: ItemKind,
    /// The chapter line of the item (a paragraph can have none).
    pub place: Option<Place>,
    /// Seconds from the start of the chapter, on the frame grid of the picture: none when the
    /// chapter has no narration (an error stopped the clock).
    pub seconds: Option<f64>,
    /// The words of a `say`, or the note of a move or an `embed`. Empty for a paragraph.
    pub text: String,
    /// The timing of a move as written (`25%`, `2s`). Empty for the other items.
    pub timing: String,
    /// The notes of a paragraph, in order. Empty for the other items.
    pub notes: Vec<(String, Vec<String>)>,
    /// The clip of an `embed` item.
    pub clip: Option<ItemClip>,
}

/// The frame where each paragraph of a chapter (`text`, against its `narration`) starts: its
/// cue start, from the chapter start on the engine's frame grid, in order, up to the last
/// narrated one. The frame where each move starts is the drawing's (`Chapter::move_starts`).
pub fn paragraph_frames(narration: &Narration, text: &ChapterText) -> Vec<i64> {
    let clock = narration.clock();
    let at = |sample: i64| clock.frame(sample);
    (0..text.paragraphs.len())
        .map_while(|n| narration.cues.get(n + 1).map(|cue| at(cue.start_frame)))
        .collect()
}

/// The frame where each cue of `narration` ends, in order, from the chapter start on the engine's
/// frame grid.
pub fn cue_end_frames(narration: &Narration) -> Vec<i64> {
    let clock = narration.clock();
    narration.cues.iter().map(|cue| clock.frame(cue.end_frame)).collect()
}

/// Seconds on the picture frame grid for audio sample `sample`.
fn seconds_at(narration: &Narration, sample: i64) -> f64 {
    let clock = narration.clock();
    clock.frame_seconds(clock.frame(sample))
}

/// The items of a chapter timeline (`text`): each paragraph with its notes, and each `say`, move and
/// embed, in order, with its chapter line and, with a `narration`, its second after the chapter
/// start on the frame grid. The `narration` is the one on the clock of the picture
/// (`Chapter::narration`), with the waits for the moves and for the clips: a clip starts before
/// the words of the next `say` by its length and its tail. `starts` is the frame where each move
/// started in the drawing (`Chapter::move_starts`), in order: a move with a lead starts before
/// its `say`. A move that is not in it (the drawing stopped before it) gets the second of its
/// `say`. With a narration, the items stop at the last narrated paragraph; with none (an error
/// stopped the clock), every item is there with no second.
pub fn timeline(
    narration: Option<&Narration>,
    text: &ChapterText,
    starts: &[i64],
) -> Vec<TimelineEntry> {
    let mut out = Vec::new();
    let mut starts = starts.iter();
    for (n, p) in text.paragraphs.iter().enumerate() {
        let cue = match narration {
            Some(narration) => match narration.cues.get(n + 1) {
                Some(cue) => Some((narration, cue)),
                None => break,
            },
            None => None,
        };
        let at = |word: usize| cue.map(|(n, cue)| seconds_at(n, sample_at(cue, word)));
        let item = |kind, place: &Place, seconds, text: &str| TimelineEntry {
            kind,
            place: Some(place.clone()),
            seconds,
            text: text.to_string(),
            timing: String::new(),
            notes: vec![],
            clip: None,
        };
        out.push(TimelineEntry {
            kind: ItemKind::Paragraph,
            place: p.place.clone(),
            seconds: cue.map(|(n, cue)| seconds_at(n, cue.speech_start_frame)),
            text: String::new(),
            timing: String::new(),
            notes: p.notes.clone(),
            clip: None,
        });
        for (k, say) in p.says.iter().enumerate() {
            out.push(item(ItemKind::Say, &say.place, at(p.first_word(k)), &say.text));
            for m in p.moves.iter().filter(|m| m.say == k) {
                let kind = if m.done { ItemKind::Show } else { ItemKind::Open };
                let start = match starts.next() {
                    Some(&f) => cue.map(|(n, _)| n.clock().frame_seconds(f)),
                    _ => at(p.first_word(k)),
                };
                out.push(TimelineEntry {
                    timing: m.timing.clone(),
                    ..item(kind, &m.place, start, &m.note)
                });
            }
            for e in p.embeds.iter().filter(|e| e.say == k) {
                let start = at(p.first_word(k + 1))
                    .zip(cue)
                    .map(|(s, (n, _))| s - n.clock().frame_seconds(e.held()));
                let clip = ItemClip { path: e.path.clone(), length: e.length() };
                out.push(TimelineEntry {
                    clip: Some(clip),
                    ..item(ItemKind::Embed, &e.place, start, &e.note)
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use aula_stage::Clock;
    use aula_stage::chapter::FPS;

    const C: Clock = Clock { rate: 1000.0, fps: FPS };
    use super::*;
    use aula_stage::{Move, ParagraphText, Say};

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
            heading_plain: aula_stage::words("Funding").into_iter().map(str::to_string).collect(),
            heading_readers: Vec::new(),
            metaphor: "the sheet".into(),
            paragraphs,
        }
    }

    /// The estimated narration of the one chapter of `text`.
    fn estimate(text: &ChapterText) -> Narration {
        let script = crate::narration::script(
            "T",
            "T",
            std::slice::from_ref(text),
            crate::narration::Pauses::default(),
        );
        crate::narration::estimate(&script[1])
    }

    /// The narration of `text` where word i of each cue starts at second i, at 1000 samples a
    /// second.
    fn one_word_a_second(text: &ChapterText) -> Narration {
        use crate::narration::{Spoken, narration, script};
        let lines =
            &script("T", "T", std::slice::from_ref(text), crate::narration::Pauses::default())[1];
        let spoken: Vec<Spoken> = lines
            .iter()
            .map(|l| Spoken {
                samples: 10_000,
                words: Some((0..l.words.len() as i64).map(|i| i * 1000).collect()),
                sentences: None,
                sounds: None,
                spoken: None,
            })
            .collect();
        narration(lines, &spoken, 1000.0).unwrap()
    }

    /// A video clip of 120 frames at line 9, after say 0.
    fn clip() -> aula_stage::Embed {
        aula_stage::Embed {
            place: Place::new("chapter.js", 9, 3),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: aula_stage::EmbedKind::Video,
            frames: 120,
            say: 0,
        }
    }

    #[test]
    fn a_move_after_an_emoji_starts_on_the_first_word_of_its_say() {
        let text = chapter(vec![paragraph(&["🙂 𝑥 is here.", "Then it grows."], &[(1, "x")])]);
        let n = one_word_a_second(&text);
        let start = n.cues[1].speech_start_frame;
        assert_eq!(paragraph_frames(&n, &text), [C.frame(n.cues[1].start_frame)]);
        let items = timeline(Some(&n), &text, &[]);
        // "Then" is word 4: 4 s after the start of the speech.
        let seconds = C.frame(start + 4000) as f64 / FPS;
        assert_eq!(items[2].kind, ItemKind::Say);
        assert_eq!(items[2].text, "Then it grows.");
        assert_eq!(items[2].seconds, Some(seconds));
        assert_eq!((items[3].kind, items[3].seconds), (ItemKind::Open, Some(seconds)));
    }

    #[test]
    fn a_move_is_at_the_frame_where_it_started() {
        let text =
            chapter(vec![paragraph(&["A square joins the row."], &[(0, "a square appears")])]);
        let items = timeline(Some(&estimate(&text)), &text, &[126]);
        let open = items.iter().find(|r| r.text == "a square appears").expect("a move item");
        assert_eq!((open.kind, open.seconds), (ItemKind::Open, Some(2.1)));
        assert_eq!(open.timing, "25%");
    }

    #[test]
    fn a_paragraph_item_has_its_notes() {
        let mut p = paragraph(&["A square joins the row."], &[(0, "a square appears")]);
        p.notes = vec![
            ("mechanism".into(), vec!["the row grows.".into()]),
            ("labels".into(), vec!["row".into(), "$250,000".into()]),
        ];
        let text = chapter(vec![p.clone()]);
        let items = timeline(Some(&estimate(&text)), &text, &[]);
        let kinds: Vec<ItemKind> = items.iter().map(|r| r.kind).collect();
        assert_eq!(kinds, [ItemKind::Paragraph, ItemKind::Say, ItemKind::Open]);
        assert_eq!(items[0].notes, p.notes);
        assert_eq!(items[0].text, "");
        assert!(items[1].notes.is_empty());
    }

    #[test]
    fn with_no_narration_every_item_is_there_with_no_second() {
        let text = chapter(vec![
            paragraph(&["A square joins the row."], &[(0, "a square appears")]),
            paragraph(&["So it grows."], &[(0, "the row grows")]),
        ]);
        let items = timeline(None, &text, &[]);
        assert_eq!(items.len(), 6);
        assert!(items.iter().all(|r| r.seconds.is_none()), "{items:?}");
        assert_eq!(items[5].text, "the row grows");
    }

    #[test]
    fn an_embed_is_at_the_start_of_its_clip() {
        let mut p = paragraph(&["A square joins the row.", "Then it grows."], &[(0, "a square")]);
        p.embeds = vec![clip()];
        let text = chapter(vec![p]);
        let before = one_word_a_second(&text);
        // 135 frames: 120 of the clip and 15 of the tail.
        let held = 135 * 1000 / 60;
        let next = sample_at(&before.cues[1], 5);
        let after = before.delayed(&[(next, held)]);
        let items = timeline(Some(&after), &text, &[]);
        let start = C.frame(next) as f64 / FPS;
        let embed = items.iter().find(|r| r.kind == ItemKind::Embed).expect("an embed item");
        assert_eq!(embed.place.as_ref().map(|p| p.line), Some(9));
        assert_eq!(embed.text, "the demo plays");
        let clip = ItemClip { path: "clips/demo.mp4".into(), length: "2.0 s".into() };
        assert_eq!(embed.clip, Some(clip));
        assert!((embed.seconds.unwrap() - start).abs() < 1e-9);
        let say = items.iter().find(|r| r.text == "Then it grows.").expect("the second say");
        assert!((say.seconds.unwrap() - (start + 135.0 / 60.0)).abs() < 1e-9);
    }

    #[test]
    fn a_say_starts_at_its_first_word_by_character_weight_with_no_word_times() {
        let text = chapter(vec![paragraph(
            &["Hi there.", "Next line now."],
            &[(0, "first"), (1, "second")],
        )]);
        let n = estimate(&text);
        assert!(n.cues[1].words.is_empty());
        let says: Vec<f64> = timeline(Some(&n), &text, &[])
            .into_iter()
            .filter(|r| r.kind == ItemKind::Say)
            .filter_map(|r| r.seconds)
            .collect();
        let cue = &n.cues[1];
        let expected = |word: usize| seconds_at(&n, sample_at(cue, word));
        assert_eq!(says, [expected(0), expected(2)]);
        // A split by word count would give another second: the engine uses character weight.
        let word_count = aula_stage::words(&cue.text).len().max(1) as i64;
        let by_words = seconds_at(
            &n,
            cue.speech_start_frame + 2 * (cue.end_frame - cue.speech_start_frame) / word_count,
        );
        assert!((says[1] - by_words).abs() > 1e-6, "engine weight must win");
    }
}
