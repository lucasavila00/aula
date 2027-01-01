//! The stills of a drawn chapter: its card frame, its review stills and the view of each
//! paragraph (`drawn-timeline`).

use aula_stage::Chapter;
use aula_timing::ChapterText;
use aula_timing::narration::Narration;
use aula_timing::timeline::ChapterTimeline;

use crate::bindings::exports::aula::engine::engine::{
    DrawnTimeline, ParagraphView, Still, StillEmbed,
};
use crate::convert::{kind, timeline_record};

/// The timeline of a drawn chapter, with its card frame, its stills and its paragraphs.
pub(crate) fn drawn_timeline(chapter: &Chapter) -> DrawnTimeline {
    let timeline = chapter.timeline();
    let title = chapter.is_title();
    let text = chapter.text();
    DrawnTimeline {
        card_frame: card_frame(&timeline) as u32,
        stills: stills(title, text, &timeline, chapter.full_frames()),
        paragraphs: paragraphs(text, &timeline, chapter.full_frames()),
        ..timeline_record(timeline)
    }
}

/// The seconds from the start of cue 0 in which the card of `@beff/aula` (`m.card`) comes in.
const CARD_IN: f64 = 0.8;

/// The frame of the card: 60 % of the end of the cue of the heading, or of the title of the
/// video, so the card is still there. In a short cue, the frame where the card is completely in. At most the last frame.
fn card_frame(timeline: &ChapterTimeline) -> i64 {
    let clock = &timeline.clock;
    let frame = timeline.narration.cues.first().map_or(0, |cue| {
        let complete = clock.frame(cue.speech_start) + (CARD_IN * clock.fps).ceil() as i64;
        complete.max((0.6 * clock.frame(cue.end) as f64).floor() as i64)
    });
    frame.clamp(0, (timeline.frames - 1).max(0))
}

/// The review stills of a chapter. A move's still is its end state: the last frame before the
/// next move of the chapter starts, or the last frame of the chapter before its last picture fades
/// (`full` frames: [`Chapter::full_frames`]). Each `embed` item that
/// plays gets one at the first frame of its clip. The card gets one at its card frame.
fn stills(title: bool, text: &ChapterText, timeline: &ChapterTimeline, full: i64) -> Vec<Still> {
    let frames = timeline.frames;
    let card = |name: &str, note: &str| Still {
        name: name.into(),
        cue: 0,
        note: note.into(),
        frame: card_frame(timeline) as u32,
        embed: None,
    };
    if title {
        return vec![card("title", "title card")];
    }
    let narrated = paragraph_frames(&timeline.narration, text).len();
    let moves: Vec<_> = text.paragraphs[..narrated]
        .iter()
        .enumerate()
        .flat_map(|(k, p)| p.moves.iter().map(move |m| (k + 1, m)))
        .zip(&timeline.moves)
        .collect();
    let of_moves = moves.iter().enumerate().map(|(i, &((cue, m), &start))| {
        let next = moves.get(i + 1).map_or(full, |&(_, &s)| s);
        Still {
            name: format!("L{:04}", m.place.line),
            cue: cue as u32,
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
            note: format!("embed: {}", e.note),
            frame: clip.frame.min((frames - 1).max(0)) as u32,
            embed: Some(StillEmbed {
                path: clip.path.clone(),
                image: clip.image.clone(),
                kind: kind(clip.kind),
                length: format!("{:.1} s", clip.seconds),
            }),
        });
    let card = card("card", "chapter card");
    let mut all: Vec<Still> = std::iter::once(card).chain(of_moves).chain(of_embeds).collect();
    all.sort_by_key(|s| s.frame);
    all
}

/// The view of each paragraph of a chapter. A paragraph past the narrated ones has the window
/// and the still of the last narrated one; with none narrated, the whole chapter and frame 0.
/// The last picture fades after `full` frames.
fn paragraphs(text: &ChapterText, timeline: &ChapterTimeline, full: i64) -> Vec<ParagraphView> {
    let cues = paragraph_frames(&timeline.narration, text);
    text.paragraphs
        .iter()
        .enumerate()
        .map(|(at, p)| {
            let (window, still) = match (at + 1).min(cues.len()) {
                0 => ((0, timeline.frames), 0),
                cue => (
                    window(text, &cues, cue, timeline),
                    still_frame(text, &cues, cue, timeline, full),
                ),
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
/// show this paragraph. The last paragraph's still is the last frame of the chapter before its
/// picture fades (`full` frames).
fn still_frame(
    text: &ChapterText,
    cues: &[i64],
    cue: usize,
    timeline: &ChapterTimeline,
    full: i64,
) -> i64 {
    let to = window(text, cues, cue, timeline).1.min(full);
    let last = match first_move(text, cue, timeline) {
        Some(next) => (to - 1).min(next - 1),
        None => to - 1,
    };
    last.max(0)
}

/// The frame where each paragraph of a chapter (`text`, against its `narration`) starts: its
/// cue start, from the chapter start on the engine's frame grid, in order, up to the last
/// narrated one. The frame where each move starts is the drawing's (`Chapter::move_starts`).
fn paragraph_frames(narration: &Narration, text: &ChapterText) -> Vec<i64> {
    let clock = narration.clock();
    let at = |sample: i64| clock.frame(sample);
    (0..text.paragraphs.len())
        .map_while(|n| narration.cues.get(n + 1).map(|cue| at(cue.speech_start)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_diagnostic::Location;
    use aula_timing::narration::{Cue, Narration};
    use aula_timing::timeline::Clip;
    use aula_timing::{Clock, Embed, EmbedKind, Move, ParagraphText};

    /// A cue from frame `start` to frame `end` (one sample a frame).
    fn cue(start: i64, end: i64) -> Cue {
        Cue {
            text: String::new(),
            speech_start: start,
            end,
            words: vec![],
            spoken: None,
            sentences: vec![],
        }
    }

    fn show(line: u32, note: &str) -> Move {
        Move {
            place: Location::new("chapter.js", line, 3),
            note: note.into(),
            timing: String::new(),
            done: true,
            say: 0,
        }
    }

    fn paragraph(line: u32, moves: Vec<Move>) -> ParagraphText {
        ParagraphText {
            place: Some(Location::new("chapter.js", line, 3)),
            moves,
            ..ParagraphText::default()
        }
    }

    /// A timeline of `frames` frames with these cues (the heading first) and move starts, at
    /// one sample a frame.
    fn timeline(frames: i64, cues: Vec<Cue>, moves: Vec<i64>, clips: Vec<Clip>) -> ChapterTimeline {
        let rate = aula_timing::FPS;
        ChapterTimeline {
            clock: Clock { rate, fps: rate },
            samples: frames,
            frames,
            narration: Narration { sample_rate: rate, end: frames, cues },
            cues: vec![],
            clips,
            moves,
            lights: vec![],
        }
    }

    fn text(paragraphs: Vec<ParagraphText>) -> ChapterText {
        ChapterText { paragraphs, ..ChapterText::default() }
    }

    #[test]
    fn the_title_card_has_one_still_and_its_card_at_60_percent() {
        let tl = timeline(100, vec![cue(0, 90)], vec![], vec![]);
        let s = stills(true, &ChapterText::default(), &tl, tl.frames);
        assert_eq!(s.len(), 1);
        assert_eq!(
            (s[0].name.as_str(), s[0].cue, s[0].frame, s[0].note.as_str()),
            ("title", 0, 54, "title card")
        );
        // 60 % of the end of the heading cue, at most the last frame.
        assert_eq!(card_frame(&tl), 54);
        assert_eq!(card_frame(&timeline(10, vec![cue(0, 90)], vec![], vec![])), 9);
        // A short heading: after the 0.8 seconds in which the card comes in.
        assert_eq!(card_frame(&timeline(100, vec![cue(6, 40)], vec![], vec![])), 54);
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
        let p = paragraphs(&t, &tl, tl.frames);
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
        let p = paragraphs(&t, &tl, tl.frames);
        assert_eq!((p[1].window, p[1].still), (p[0].window, p[0].still));
        assert_eq!((p[0].window, p[0].still), ((60, 200), 199));
        // With none narrated: the whole chapter and frame 0.
        let none = paragraphs(&t, &timeline(200, vec![cue(0, 50)], vec![], vec![]), 200);
        assert_eq!((none[0].window, none[0].still), ((0, 200), 0));
    }

    #[test]
    fn a_clip_at_the_last_frame_has_its_still_on_the_last_frame() {
        let mut p = paragraph(4, vec![]);
        p.embeds = vec![Embed {
            place: Location::new("chapter.js", 7, 3),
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
        let s = stills(false, &t, &tl, tl.frames);
        assert_eq!((s[0].name.as_str(), s[0].cue, s[0].note.as_str()), ("card", 0, "chapter card"));
        assert_eq!((s[1].name.as_str(), s[1].cue, s[1].frame), ("E0007", 1, 299));
        assert_eq!(s[1].note, "embed: the demo plays");
        assert_eq!(s[1].embed.as_ref().map(|e| e.length.as_str()), Some("2.2 s"));
        assert!(paragraphs(&t, &tl, tl.frames)[0].has_embed);
    }
}
