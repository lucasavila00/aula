//! The stills of a drawn chapter: its card frame, its review stills and the view of each
//! paragraph (`drawn-timeline`).

use aula_script::storyboard::paragraph_frames;
use aula_stage::timeline::ChapterTimeline;
use aula_stage::{Chapter, ChapterText};

use crate::bindings::exports::aula::engine::engine::{
    DrawnTimeline, ParagraphView, Still, StillEmbed,
};
use crate::check::fixed;
use crate::convert::{kind, location, timeline_record};

/// The timeline of a drawn chapter, with its card frame, its stills and its paragraphs.
pub(crate) fn drawn_timeline(chapter: &Chapter) -> DrawnTimeline {
    let timeline = chapter.timeline();
    let title = chapter.position().0 == 0;
    let text = chapter.text();
    DrawnTimeline {
        card_frame: card_frame(title, &timeline) as u32,
        stills: stills(title, text, &timeline),
        paragraphs: paragraphs(text, &timeline),
        ..timeline_record(timeline)
    }
}

/// The frame of the card: 60 % of the frames of the title card, or 60 % of the end of the
/// heading cue of a chapter; at most the last frame.
fn card_frame(title: bool, timeline: &ChapterTimeline) -> i64 {
    let end = if title {
        timeline.frames
    } else {
        timeline.narration.cues.first().map_or(0, |cue| timeline.clock.frame(cue.end_frame))
    };
    ((0.6 * end as f64).floor() as i64).clamp(0, (timeline.frames - 1).max(0))
}

/// The review stills of a chapter. A move's still is its end state: the last frame before the
/// next move of the chapter starts, or the last frame of the chapter. Each `embed` item that
/// plays gets one at the first frame of its clip. The title card gets one at its card frame.
fn stills(title: bool, text: &ChapterText, timeline: &ChapterTimeline) -> Vec<Still> {
    let frames = timeline.frames;
    if title {
        return vec![Still {
            name: "title".into(),
            cue: 0,
            place: None,
            note: "title card".into(),
            frame: (0.6 * frames as f64).floor() as u32,
            embed: None,
        }];
    }
    let narrated = paragraph_frames(&timeline.narration, text).len();
    let moves: Vec<_> = text.paragraphs[..narrated]
        .iter()
        .enumerate()
        .flat_map(|(k, p)| p.moves.iter().map(move |m| (k + 1, m)))
        .zip(&timeline.moves)
        .collect();
    let of_moves = moves.iter().enumerate().map(|(i, &((cue, m), &start))| {
        let next = moves.get(i + 1).map_or(frames, |&(_, &s)| s);
        Still {
            name: format!("L{:04}", m.place.line),
            cue: cue as u32,
            place: Some(location(&m.place)),
            note: m.note.clone(),
            frame: start.max(next - 1) as u32,
            embed: None,
        }
    });
    let of_embeds = text
        .paragraphs
        .iter()
        .enumerate()
        .flat_map(|(k, p)| p.embeds.iter().map(move |e| (k + 1, e)))
        .zip(&timeline.clips)
        .map(|((cue, e), clip)| Still {
            name: format!("E{:04}", e.place.line),
            cue: cue as u32,
            place: Some(location(&e.place)),
            note: format!("embed: {}", e.note),
            frame: clip.frame.min((frames - 1).max(0)) as u32,
            embed: Some(StillEmbed {
                path: clip.path.clone(),
                image: clip.image.clone(),
                kind: kind(clip.kind),
                length: format!("{} s", fixed(clip.seconds, 1)),
            }),
        });
    let mut all: Vec<Still> = of_moves.chain(of_embeds).collect();
    all.sort_by_key(|s| s.frame);
    all
}

/// The view of each paragraph of a chapter. A paragraph past the narrated ones has the window
/// and the still of the last narrated one; with none narrated, the whole chapter and frame 0.
fn paragraphs(text: &ChapterText, timeline: &ChapterTimeline) -> Vec<ParagraphView> {
    let cues = paragraph_frames(&timeline.narration, text);
    text.paragraphs
        .iter()
        .enumerate()
        .map(|(at, p)| {
            let (window, still) = match (at + 1).min(cues.len()) {
                0 => ((0, timeline.frames), 0),
                cue => {
                    (window(text, &cues, cue, timeline), still_frame(text, &cues, cue, timeline))
                }
            };
            ParagraphView {
                window: (window.0 as u32, window.1 as u32),
                still: still as u32,
                alt: p.moves.iter().map(|m| m.note.as_str()).collect::<Vec<_>>().join(" "),
                has_embed: !p.embeds.is_empty(),
            }
        })
        .collect()
}

/// The frame where move number `k` of the text starts (`timeline.moves`): the first move of
/// paragraph `k`, none when it has no move or the drawing stopped before it.
fn first_move(text: &ChapterText, k: usize, timeline: &ChapterTimeline) -> Option<i64> {
    if text.paragraphs.get(k).is_some_and(|p| p.moves.is_empty()) {
        return None;
    }
    let before: usize =
        text.paragraphs[..k.min(text.paragraphs.len())].iter().map(|p| p.moves.len()).sum();
    timeline.moves.get(before).copied()
}

/// The frames `[from, to)` of paragraph `cue` (1 is the first, narrated): from its start to the
/// start of the next paragraph, or to the end of the chapter. A paragraph starts at its cue
/// (`cues`, the frame of each narrated paragraph), or at its first move when the lead of the
/// move starts it earlier.
fn window(text: &ChapterText, cues: &[i64], cue: usize, timeline: &ChapterTimeline) -> (i64, i64) {
    let start_of =
        |k: usize| cues.get(k).map(|&at| at.min(first_move(text, k, timeline).unwrap_or(at)));
    (start_of(cue - 1).expect("a narrated paragraph"), start_of(cue).unwrap_or(timeline.frames))
}

/// The frame of the still of paragraph `cue` (1 is the first, narrated): the last frame that
/// shows only its completed picture, after its last move has ended and before the next move
/// starts. The window ends at the start of the next paragraph (its cue, or its first move when
/// a lead starts that move before the cue), and the frame is also before that first move even
/// when the window ends later: a still that shows the first frames of the next move does not
/// show this paragraph. The last paragraph's still is the last frame of the chapter.
fn still_frame(text: &ChapterText, cues: &[i64], cue: usize, timeline: &ChapterTimeline) -> i64 {
    let (_, to) = window(text, cues, cue, timeline);
    let last = match first_move(text, cue, timeline) {
        Some(next) => (to - 1).min(next - 1),
        None => to - 1,
    };
    last.max(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_stage::narration::{Cue, Narration};
    use aula_stage::timeline::Clip;
    use aula_stage::{Clock, Embed, EmbedKind, Move, ParagraphText, Place};

    /// A cue from frame `start` to frame `end` (one sample a frame).
    fn cue(start: i64, end: i64) -> Cue {
        Cue {
            text: String::new(),
            start_frame: start,
            speech_start_frame: start,
            end_frame: end,
            words: vec![],
            spoken: None,
            sentences: vec![],
        }
    }

    fn show(line: u32, note: &str) -> Move {
        Move {
            place: Place::new("chapter.js", line, 3),
            note: note.into(),
            timing: String::new(),
            done: true,
            say: 0,
        }
    }

    fn paragraph(line: u32, moves: Vec<Move>) -> ParagraphText {
        ParagraphText {
            place: Some(Place::new("chapter.js", line, 3)),
            moves,
            ..ParagraphText::default()
        }
    }

    /// A timeline of `frames` frames with these cues (the heading first) and move starts, at
    /// one sample a frame.
    fn timeline(frames: i64, cues: Vec<Cue>, moves: Vec<i64>, clips: Vec<Clip>) -> ChapterTimeline {
        let rate = aula_stage::chapter::FPS;
        ChapterTimeline {
            clock: Clock { rate, fps: rate },
            samples: frames,
            frames,
            narration: Narration { sample_rate: rate, end_frame: frames, cues },
            cues: vec![],
            clips,
            moves,
        }
    }

    fn text(paragraphs: Vec<ParagraphText>) -> ChapterText {
        ChapterText { paragraphs, ..ChapterText::default() }
    }

    #[test]
    fn the_still_of_a_move_is_the_frame_before_the_next_move() {
        let t = text(vec![
            paragraph(4, vec![show(5, "a"), show(6, "b")]),
            paragraph(8, vec![show(9, "c")]),
        ]);
        let tl = timeline(
            300,
            vec![cue(0, 50), cue(60, 150), cue(160, 290)],
            vec![70, 100, 170],
            vec![],
        );
        let got: Vec<_> =
            stills(false, &t, &tl).into_iter().map(|s| (s.name, s.cue, s.frame)).collect();
        assert_eq!(
            got,
            [("L0005".into(), 1, 99), ("L0006".into(), 1, 169), ("L0009".into(), 2, 299)]
        );
    }

    #[test]
    fn the_title_card_has_one_still_and_its_card_at_60_percent() {
        let tl = timeline(100, vec![cue(0, 90)], vec![], vec![]);
        let s = stills(true, &ChapterText::default(), &tl);
        assert_eq!(s.len(), 1);
        assert_eq!(
            (s[0].name.as_str(), s[0].cue, s[0].frame, s[0].note.as_str()),
            ("title", 0, 60, "title card")
        );
        assert_eq!(card_frame(true, &tl), 60);
        // A chapter's card is 60 % of the end of its heading cue, at most the last frame.
        assert_eq!(card_frame(false, &tl), 54);
        assert_eq!(card_frame(false, &timeline(10, vec![cue(0, 90)], vec![], vec![])), 9);
    }

    #[test]
    fn a_lead_before_a_cue_starts_the_paragraph_and_ends_the_still_before_it() {
        // The move of paragraph 2 starts at frame 140, before its cue at 160 (a J-cut).
        let t = text(vec![paragraph(4, vec![show(5, "a")]), paragraph(8, vec![show(9, "b")])]);
        let tl =
            timeline(300, vec![cue(0, 50), cue(60, 150), cue(160, 290)], vec![70, 140], vec![]);
        let p = paragraphs(&t, &tl);
        assert_eq!(p[0].window, (60, 140));
        assert_eq!(p[0].still, 139);
        assert_eq!(p[1].window, (140, 300));
        assert_eq!(p[1].still, 299);
        assert_eq!(p[0].alt, "a");
        // A next move that starts after its cue: the still is the last frame before the cue.
        let late =
            timeline(300, vec![cue(0, 50), cue(60, 150), cue(160, 290)], vec![70, 170], vec![]);
        assert_eq!(
            (paragraphs(&t, &late)[0].window, paragraphs(&t, &late)[0].still),
            ((60, 160), 159)
        );
    }

    #[test]
    fn a_paragraph_with_no_move_holds_its_picture_to_the_next_cue() {
        let t = text(vec![
            paragraph(4, vec![show(5, "a")]),
            paragraph(8, vec![]),
            paragraph(12, vec![show(13, "c")]),
        ]);
        let tl = timeline(
            400,
            vec![cue(0, 50), cue(60, 150), cue(160, 250), cue(260, 390)],
            vec![70, 250],
            vec![],
        );
        let p = paragraphs(&t, &tl);
        // Paragraph 1 ends at the cue of paragraph 2, which has no move.
        assert_eq!((p[0].window, p[0].still), ((60, 160), 159));
        // Paragraph 2 ends at the lead of the move of paragraph 3 (250, before its cue at 260).
        assert_eq!((p[1].window, p[1].still), ((160, 250), 249));
        assert_eq!(p[1].alt, "");
        assert_eq!((p[2].window, p[2].still), ((250, 400), 399));
    }

    #[test]
    fn a_paragraph_past_the_narrated_ones_has_the_view_of_the_last_one() {
        let t = text(vec![paragraph(4, vec![show(5, "a")]), paragraph(8, vec![show(9, "b")])]);
        let tl = timeline(200, vec![cue(0, 50), cue(60, 150)], vec![70], vec![]);
        let p = paragraphs(&t, &tl);
        assert_eq!((p[1].window, p[1].still), (p[0].window, p[0].still));
        assert_eq!((p[0].window, p[0].still), ((60, 200), 199));
        // With none narrated: the whole chapter and frame 0.
        let none = paragraphs(&t, &timeline(200, vec![cue(0, 50)], vec![], vec![]));
        assert_eq!((none[0].window, none[0].still), ((0, 200), 0));
    }

    #[test]
    fn a_clip_at_the_last_frame_has_its_still_on_the_last_frame() {
        let mut p = paragraph(4, vec![]);
        p.embeds = vec![Embed {
            place: Place::new("chapter.js", 7, 3),
            note: "the demo plays".into(),
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            frames: 135,
            say: 0,
        }];
        let clip = Clip {
            path: "clips/demo.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            at: 300,
            samples: 135,
            frame: 300,
            frames: 135,
            seconds: 2.25,
        };
        let t = text(vec![p]);
        let tl = timeline(300, vec![cue(0, 50), cue(60, 290)], vec![], vec![clip]);
        let s = stills(false, &t, &tl);
        assert_eq!((s[0].name.as_str(), s[0].cue, s[0].frame), ("E0007", 1, 299));
        assert_eq!(s[0].note, "embed: the demo plays");
        // 2.25 s is a tie: it goes up, as JavaScript's toFixed does.
        assert_eq!(s[0].embed.as_ref().map(|e| e.length.as_str()), Some("2.3 s"));
        assert!(paragraphs(&t, &tl)[0].has_embed);
    }
}
