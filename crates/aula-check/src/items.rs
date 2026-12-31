//! The items of a chapter on its narration: each paragraph, `say`, move and `embed`, with its line and its second.

use aula_contract::ItemKind;
use aula_diagnostic::Location;
use aula_timing::narration::sample_at;
use aula_timing::timeline::ChapterTimeline;
use aula_timing::{ChapterText, Narration};

use crate::types::ItemClip;

/// One item of the timeline of a chapter: a paragraph, a `say`, a move or an `embed`, with its
/// chapter line and its second.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct TimelineEntry {
    /// What the item is.
    pub kind: ItemKind,
    /// The chapter line of the item (a paragraph can have none).
    pub place: Option<Location>,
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

/// Seconds on the picture frame grid for audio sample `sample`.
fn seconds_at(narration: &Narration, sample: i64) -> f64 {
    let clock = narration.clock();
    clock.frame_seconds(clock.frame(sample))
}

/// The items of a chapter timeline (`text`): each paragraph with its notes, and each `say`, move and
/// embed, in order, with its chapter line and, when the chapter is `drawn`, its second after the
/// chapter start on the frame grid. The second of a paragraph and of a `say` is that of its first
/// word. The second of a move and of an embed is the frame where the drawing started it. With a
/// drawing, the items stop at the last narrated paragraph; with none (an error stopped the clock),
/// every item is there with no second.
pub(crate) fn timeline(drawn: Option<&ChapterTimeline>, text: &ChapterText) -> Vec<TimelineEntry> {
    let mut out = Vec::new();
    let narration = drawn.map(|d| &d.narration);
    let mut moves = drawn.map_or(&[][..], |d| &d.moves).iter();
    let mut clips = drawn.map_or(&[][..], |d| &d.clips).iter();
    let second = |frame: i64| drawn.map(|d| d.clock.frame_seconds(frame));
    for (n, p) in text.paragraphs.iter().enumerate() {
        let cue = match narration {
            Some(narration) => match narration.cues.get(n + 1) {
                Some(cue) => Some((narration, cue)),
                None => break,
            },
            None => None,
        };
        let at = |word: usize| cue.map(|(n, cue)| seconds_at(n, sample_at(cue, word)));
        let item = |kind, place: &Location, seconds, text: &str| TimelineEntry {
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
                let start = moves.next().and_then(|&frame| second(frame));
                out.push(TimelineEntry {
                    timing: m.timing.clone(),
                    ..item(kind, &m.place, start, &m.note)
                });
            }
            for e in p.embeds.iter().filter(|e| e.say == k) {
                let start = clips.next().and_then(|clip| second(clip.frame));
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
    use aula_script::narration::Pauses;
    use aula_timing::{Clock, FPS};

    const C: Clock = Clock { rate: 1000.0, fps: FPS };
    /// The defaults of the theme of the video.
    const PAUSES: Pauses = Pauses { paragraphs: 2.0, sentences: 1.0 };

    use super::*;
    use aula_timing::timeline::Clip;
    use aula_timing::{Move, ParagraphText, Say};

    fn at() -> Location {
        Location::new("chapter.js", 7, 3)
    }

    fn paragraph(says: &[&str], moves: &[(usize, &str)]) -> ParagraphText {
        ParagraphText {
            place: Some(at()),
            notes: vec![],
            pause: None,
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
            heading_parts: vec![],
            metaphor: "the sheet".into(),
            paragraphs,
        }
    }

    /// The estimated narration of the one chapter of `text`.
    fn estimate(text: &ChapterText) -> Narration {
        use aula_script::narration::{Text, Texts};
        let texts = vec![Texts::written(text)];
        let script = aula_script::narration::script(Text::written("T"), texts, PAUSES);
        aula_script::narration::estimate(&script[1], aula_contract::NarrationLanguage::En)
    }

    /// The narration of `text` where word i of each cue starts at second i, at 1000 samples a
    /// second.
    fn one_word_a_second(text: &ChapterText) -> Narration {
        use aula_script::narration::{Text, Texts, narration, script};
        use aula_timing::narration::Spoken;
        let texts = vec![Texts::written(text)];
        let lines = &script(Text::written("T"), texts, PAUSES)[1];
        let spoken: Vec<Spoken> = lines
            .iter()
            .map(|l| Spoken {
                samples: 10_000,
                words: Some((0..l.words.len() as i64).map(|i| i * 1000).collect()),
                sentences: None,
                spoken: None,
            })
            .collect();
        narration(lines, &spoken, 1000.0).unwrap()
    }

    /// The chapter with `narration`, drawn with a start of each of its `moves` and with no clip.
    fn drawn(narration: Narration, moves: Vec<i64>) -> ChapterTimeline {
        let clock = narration.clock();
        let samples = narration.end_frame;
        ChapterTimeline {
            clock,
            samples,
            frames: clock.frame(samples),
            narration,
            cues: vec![],
            clips: vec![],
            moves,
            lights: vec![],
        }
    }

    /// A video clip of 120 frames at line 9, after say 0.
    fn clip() -> aula_timing::Embed {
        aula_timing::Embed {
            place: Location::new("chapter.js", 9, 3),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: aula_timing::EmbedKind::Video,
            frames: 120,
            say: 0,
        }
    }

    #[test]
    fn a_say_after_an_emoji_starts_on_its_first_word() {
        let text = chapter(vec![paragraph(&["🙂 𝑥 is here.", "Then it grows."], &[])]);
        let n = one_word_a_second(&text);
        let start = n.cues[1].speech_start_frame;
        let items = timeline(Some(&drawn(n, vec![])), &text);
        // "Then" is word 4: 4 s after the start of the speech.
        let seconds = C.frame(start + 4000) as f64 / FPS;
        assert_eq!(items[2].kind, ItemKind::Say);
        assert_eq!(items[2].text, "Then it grows.");
        assert_eq!(items[2].seconds, Some(seconds));
    }

    #[test]
    fn a_move_is_at_the_frame_where_it_started() {
        let text =
            chapter(vec![paragraph(&["A square joins the row."], &[(0, "a square appears")])]);
        let items = timeline(Some(&drawn(estimate(&text), vec![126])), &text);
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
        let items = timeline(Some(&drawn(estimate(&text), vec![0])), &text);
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
        let items = timeline(None, &text);
        assert_eq!(items.len(), 6);
        assert!(items.iter().all(|r| r.seconds.is_none()), "{items:?}");
        assert_eq!(items[5].text, "the row grows");
    }

    #[test]
    fn an_embed_is_at_the_frame_where_its_clip_starts() {
        let mut p = paragraph(&["A square joins the row.", "Then it grows."], &[(0, "a square")]);
        p.embeds = vec![clip()];
        let text = chapter(vec![p]);
        let played = Clip {
            path: "clips/demo.mp4".into(),
            image: None,
            kind: aula_timing::EmbedKind::Video,
            at: 3500,
            samples: 2000,
            frame: 210,
            frames: 120,
            seconds: 2.0,
        };
        let drawn =
            ChapterTimeline { clips: vec![played], ..drawn(one_word_a_second(&text), vec![126]) };
        let items = timeline(Some(&drawn), &text);
        let embed = items.iter().find(|r| r.kind == ItemKind::Embed).expect("an embed item");
        assert_eq!(embed.place.as_ref().map(|p| p.line), Some(9));
        assert_eq!(embed.text, "the demo plays");
        let clip = ItemClip { path: "clips/demo.mp4".into(), length: "2.0 s".into() };
        assert_eq!(embed.clip, Some(clip));
        // Not the length of the clip and its silence before the next words.
        assert_eq!(embed.seconds, Some(3.5));
    }

    #[test]
    fn a_say_starts_at_its_first_word_by_character_weight_with_no_word_times() {
        let text = chapter(vec![paragraph(
            &["Hi there.", "Next line now."],
            &[(0, "first"), (1, "second")],
        )]);
        let n = estimate(&text);
        assert!(n.cues[1].words.is_empty());
        let says: Vec<f64> = timeline(Some(&drawn(n.clone(), vec![0, 1])), &text)
            .into_iter()
            .filter(|r| r.kind == ItemKind::Say)
            .filter_map(|r| r.seconds)
            .collect();
        let cue = &n.cues[1];
        let expected = |word: usize| seconds_at(&n, sample_at(cue, word));
        assert_eq!(says, [expected(0), expected(2)]);
        // A split by word count would give another second: the engine uses character weight.
        let word_count = aula_timing::words(&cue.text).len().max(1) as i64;
        let by_words = seconds_at(
            &n,
            cue.speech_start_frame + 2 * (cue.end_frame - cue.speech_start_frame) / word_count,
        );
        assert!((says[1] - by_words).abs() > 1e-6, "engine weight must win");
    }
}
