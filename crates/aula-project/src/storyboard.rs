//! The storyboard of a project: the notes its chapters write (the chapter metaphor, the
//! notes of the open moves and of the moves), and the engine's checks on them and on the narration
//! timings: the structure of the chapter and the timing of its moves. Every finding names
//! its chapter line. Style rules belong to the kit (paragraph checks); the reviewer decides
//! whether a storyboard is *good*.

use aula_engine::narration::{frame_at, sample_at};
use aula_engine::{ChapterText, Diagnostic, Narration, Place};

/// The least seconds between consecutive moves in one cue.
pub const MIN_MOVE_GAP: f64 = aula_engine::chapter::MIN_GAP;

/// Where a paragraph starts and where each of its moves starts: frames at `fps` from the
/// chapter start, on the engine's frame grid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParagraphFrames {
    /// The frame of the paragraph's cue start (its lead-in included).
    pub start: i64,
    /// The frame where each move starts, in order: the frame nearest to the word that holds
    /// the move's first character or follows it.
    pub moves: Vec<i64>,
}

/// The frames of each paragraph of a chapter (`text`, against its `narration`), in order, up
/// to the last narrated one.
pub fn move_frames(narration: &Narration, text: &ChapterText, fps: f64) -> Vec<ParagraphFrames> {
    let at = |sample: i64| frame_at(sample, narration.sample_rate, fps);
    text.paragraphs
        .iter()
        .enumerate()
        .map_while(|(n, p)| {
            let cue = narration.cues.get(n + 1)?;
            let moves = p.moves.iter().map(|m| at(sample_at(cue, p.move_start(m))));
            Some(ParagraphFrames { start: at(cue.start_frame), moves: moves.collect() })
        })
        .collect()
}

/// The timeline of a chapter (`text`, against its `narration`): its heading and file, then
/// each paragraph with its notes, and each `say` and move with its chapter line and its second
/// after the chapter start, on the frame grid at `fps`.
pub fn timeline(narration: &Narration, text: &ChapterText, fps: f64) -> Vec<String> {
    let seconds = |sample: i64| frame_at(sample, narration.sample_rate, fps) as f64 / fps;
    let file = text.place.as_ref().map_or("", |p| p.file.as_str());
    let mut out = vec![format!("{} ({:.1} s)  {file}", text.heading, narration.seconds())];
    for (n, p) in text.paragraphs.iter().enumerate() {
        let Some(cue) = narration.cues.get(n + 1) else { break };
        let at = |char: usize| seconds(sample_at(cue, char));
        let line = p.place.as_ref().map_or(0, |p| p.line);
        out.push(format!("{line:>5} {:6.1}s paragraph", seconds(cue.speech_start_frame)));
        for (key, values) in &p.notes {
            out.push(format!("        {key}: {}", values.join(", ")));
        }
        for (k, say) in p.says.iter().enumerate() {
            out.push(format!(
                "{:>5} {:6.1}s   say  {}",
                say.place.line,
                at(p.say_start(k)),
                say.text
            ));
            for m in p.moves.iter().filter(|m| m.say == k) {
                let state = if m.done { "show" } else { "open" };
                out.push(format!(
                    "{:>5} {:6.1}s   {state} {}",
                    m.place.line,
                    at(p.say_start(k)),
                    m.note
                ));
            }
        }
    }
    out
}

/// The findings of the engine's rules on the text of a chapter against its `narration` (the
/// real one or the estimate), each at its chapter line. The moves are on the frame grid at `fps`.
pub fn check(text: &ChapterText, narration: &Narration, fps: f64) -> Vec<Diagnostic> {
    let mut problems = Vec::new();
    let mut push = |at: &Option<Place>, message: String, hint: &str| {
        let d = Diagnostic::warning(message).at_opt(at.clone());
        problems.push(if hint.is_empty() { d } else { d.hint(hint) });
    };
    if text.metaphor.trim().is_empty() {
        push(
            &text.place,
            "defineChapter: no metaphor".into(),
            "name the one recurring picture of the chapter",
        );
    }
    let frames = move_frames(narration, text, fps);
    for (k, p) in text.paragraphs.iter().enumerate() {
        let at = &p.place;
        if p.moves.is_empty() {
            push(
                at,
                "the paragraph has no move".into(),
                "add a show`…` with what changes on screen",
            );
        }
        let times: Vec<f64> = frames
            .get(k)
            .map_or(vec![], |f| f.moves.iter().map(|&frame| frame as f64 / fps).collect());
        for (pair, m) in times.windows(2).zip(p.moves.iter().skip(1)) {
            let gap = pair[1] - pair[0];
            if gap < MIN_MOVE_GAP {
                push(
                    &Some(m.place.clone()),
                    format!("only {gap:.1}s after the move before (min {MIN_MOVE_GAP}s)"),
                    "merge into one move or start it on a later say",
                );
            }
        }
    }
    problems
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
            says: says.iter().map(|t| Say { place: at(), text: t.to_string() }).collect(),
            moves: moves
                .iter()
                .map(|(k, note)| Move { place: at(), note: note.to_string(), done: false, say: *k })
                .collect(),
        }
    }

    fn chapter(paragraphs: Vec<ParagraphText>) -> ChapterText {
        ChapterText {
            place: Some(at()),
            heading: "Funding".into(),
            metaphor: "the sheet".into(),
            paragraphs,
        }
    }

    /// The estimated narration of the one chapter of `text`.
    fn estimate(text: &ChapterText) -> Narration {
        let script = crate::narration::script("T", std::slice::from_ref(text));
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
        assert_eq!(check(&text, &estimate(&text), 15.0), Vec::<Diagnostic>::new());
    }

    #[test]
    fn moves_too_close_and_no_move() {
        let text = chapter(vec![
            paragraph(
                &["A square", "joins the row."],
                &[(0, "a square appears"), (1, "a dashed outline")],
            ),
            paragraph(&["So."], &[]),
        ]);
        let problems = check(&text, &estimate(&text), 15.0);
        let messages: Vec<&str> = problems.iter().map(|p| p.message.as_str()).collect();
        assert!(messages[0].contains("after the move before"), "{messages:?}");
        assert_eq!(messages[1], "the paragraph has no move");
        assert_eq!(messages.len(), 2);
    }

    #[test]
    fn timeline_prints_the_file_and_the_notes() {
        let mut p = paragraph(&["A square joins the row."], &[(0, "a square appears")]);
        p.notes = vec![
            ("mechanism".into(), vec!["the row grows.".into()]),
            ("labels".into(), vec!["row".into(), "$250,000".into()]),
        ];
        let text = chapter(vec![p]);
        let lines = timeline(&estimate(&text), &text, 15.0);
        assert!(lines[0].starts_with("Funding ("), "{lines:?}");
        assert!(lines[0].ends_with(")  chapter.js"), "{lines:?}");
        assert!(lines[1].ends_with("s paragraph"), "{lines:?}");
        assert_eq!(lines[2], "        mechanism: the row grows.");
        assert_eq!(lines[3], "        labels: row, $250,000");
    }
}
