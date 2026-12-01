//! The storyboard of a project: the notes its chapters write (the chapter metaphor, the
//! notes of the open moves and of the moves), and the engine's checks on them and on the narration
//! timings: the structure of the chapter and the timing of its moves. Every finding names
//! its `chapter.js` line. Style rules belong to the kit (paragraph checks); the reviewer decides
//! whether a storyboard is *good*.

use aula_engine::narration::{frame_at, sample_at};
use aula_engine::{ChapterText, Diagnostic, ParagraphText, Place};

use crate::narration::Narration;

/// The least seconds between consecutive moves in one cue.
pub const MIN_MOVE_GAP: f64 = aula_engine::chapter::MIN_GAP;

/// The narration length line `check` prints (4–6 min is a target, not a rule).
pub fn narration_length(seconds: f64) -> String {
    format!("Narration: {:.1} min ({:.0} s)", seconds / 60.0, seconds)
}

/// The chapter storyboards as one text for review: the project header, then per chapter
/// its heading and metaphor, and per paragraph its moves, each
/// with its `chapter.js` line and the first words of the `say` it starts on.
pub fn view(header: &str, texts: &[ChapterText]) -> String {
    let mut out = header.trim_end().to_string() + "\n";
    for (n, t) in texts.iter().enumerate() {
        let at = t.place.as_ref().map(|p| p.to_string()).unwrap_or_default();
        out += &format!("\n## Chapter {}: {}\n{at}\nMetaphor: {}\n", n + 1, t.heading, t.metaphor);
        for p in &t.paragraphs {
            let at = p.place.as_ref().map(|p| p.to_string()).unwrap_or_default();
            out += &format!("\n### {at}\n");
            for m in &p.moves {
                let word = head(&p.says[m.say].text, 40);
                let state = if m.done { "show" } else { "open" };
                out += &format!("- line {} {state} \"{word}…\": {}\n", m.place.line, m.note);
            }
        }
    }
    out
}

/// The frame at `fps` of character `char` of cue `cue` of chapter `index`, from the chapter
/// start, on the engine's frame grid: the frame nearest to the word that holds it or follows it.
/// None when the cue is not narrated.
fn frame(narration: &Narration, index: usize, cue: usize, char: usize, fps: f64) -> Option<i64> {
    let item = narration.chapter_cues(index).get(cue)?;
    let at = |sample: i64| frame_at(sample, narration.sample_rate, fps);
    Some(at(sample_at(&item.engine(), char)) - at(narration.chapters[index].start_frame))
}

/// The frame at `fps` where each move of chapter `index` starts, from the chapter start, on the
/// engine's frame grid, paragraph by paragraph. A paragraph that is not narrated has none.
pub fn move_frames(narration: &Narration, index: usize, text: &ChapterText, fps: f64) -> Vec<i64> {
    text.paragraphs
        .iter()
        .enumerate()
        .flat_map(|(n, p)| {
            p.moves.iter().filter_map(move |m| frame(narration, index, n + 1, p.move_start(m), fps))
        })
        .collect()
}

/// The timeline of chapter `index`: its heading and file, then each paragraph with its notes,
/// and each `say` and move with its `chapter.js` line and its second after the chapter start, on
/// the frame grid at `fps`.
pub fn timeline(narration: &Narration, index: usize, text: &ChapterText, fps: f64) -> Vec<String> {
    let rate = narration.sample_rate;
    let start = narration.chapters[index].start_frame;
    let cues = narration.chapter_cues(index);
    let file = text.place.as_ref().map_or("", |p| p.file.as_str());
    let mut out =
        vec![format!("{} ({:.1} s)  {file}", text.heading, narration.chapter_seconds(index))];
    for (n, p) in text.paragraphs.iter().enumerate() {
        let Some(cue) = cues.get(n + 1) else { break };
        let at = |char: usize| frame(narration, index, n + 1, char, fps).unwrap_or(0) as f64 / fps;
        let line = p.place.as_ref().map_or(0, |p| p.line);
        out.push(format!(
            "{line:>5} {:6.1}s paragraph",
            (frame_at(cue.speech_start(), rate, fps) - frame_at(start, rate, fps)) as f64 / fps
        ));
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

/// The findings of the engine's rules on the chapter texts of a project (chapters 1 on)
/// against `narration` (the real one or the estimate), each at its chapter line. The moves are
/// on the frame grid at `fps`.
pub fn check(texts: &[ChapterText], narration: &Narration, fps: f64) -> Vec<Diagnostic> {
    let mut problems = Vec::new();
    let mut push = |at: &Option<Place>, message: String, hint: &str| {
        let d = Diagnostic::warning(message).at_opt(at.clone());
        problems.push(if hint.is_empty() { d } else { d.hint(hint) });
    };
    for (n, t) in texts.iter().enumerate() {
        let index = n + 1;
        if t.metaphor.trim().is_empty() {
            push(
                &t.place,
                "defineChapter: no metaphor".into(),
                "name the one recurring picture of the chapter",
            );
        }
        if index >= narration.chapters.len()
            || narration.chapter_cues(index).len() != t.paragraphs.len() + 1
        {
            push(
                &t.place,
                "the narration is older than the text".into(),
                "narrate the current text: run the command again",
            );
            continue;
        }
        for (k, p) in t.paragraphs.iter().enumerate() {
            let at = &p.place;
            if p.moves.is_empty() {
                push(
                    at,
                    "the paragraph has no move".into(),
                    "add a show`…` with what changes on screen",
                );
            }
            let times: Vec<f64> = p
                .moves
                .iter()
                .filter_map(|m| frame(narration, index, k + 1, p.move_start(m), fps))
                .map(|f| f as f64 / fps)
                .collect();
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
    }
    problems
}

fn head(text: &str, n: usize) -> String {
    text.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_engine::{Move, Say};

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

    fn estimate(texts: &[ChapterText]) -> Narration {
        Narration::estimate(&crate::narration::script("T", texts))
    }

    #[test]
    fn a_clean_chapter_passes() {
        let texts = [chapter(vec![
            paragraph(
                &[
                    "A new square joins the row",
                    "and the row grows by the same width, so its height stays.",
                ],
                &[(0, "a square appears"), (1, "the row grows")],
            ),
            paragraph(&["So the height stays."], &[(0, "the top line holds")]),
        ])];
        assert_eq!(check(&texts, &estimate(&texts), 15.0), Vec::<Diagnostic>::new());
    }

    #[test]
    fn moves_too_close_and_no_move() {
        let texts = [chapter(vec![
            paragraph(
                &["A square", "joins the row."],
                &[(0, "a square appears"), (1, "a dashed outline")],
            ),
            paragraph(&["So."], &[]),
        ])];
        let problems = check(&texts, &estimate(&texts), 15.0);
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
        let texts = [chapter(vec![p])];
        let lines = timeline(&estimate(&texts), 1, &texts[0], 15.0);
        assert!(lines[0].starts_with("Funding ("), "{lines:?}");
        assert!(lines[0].ends_with(")  chapter.js"), "{lines:?}");
        assert!(lines[1].ends_with("s paragraph"), "{lines:?}");
        assert_eq!(lines[2], "        mechanism: the row grows.");
        assert_eq!(lines[3], "        labels: row, $250,000");
    }

    #[test]
    fn narration_length_is_printed_not_judged() {
        assert_eq!(narration_length(363.0), "Narration: 6.0 min (363 s)");
    }
}
