//! What a chapter writes besides its animations: the heading and metaphor, and
//! per paragraph its spoken lines and moves. The text pass
//! of a chapter collects it with no timing. It is the chapter's part of the narration
//! script and of the storyboard, and every entry knows its `chapter.js` line.

/// A place in a chapter file: `packages/aula/…/chapter.js:42:9` (the column of the
/// call). It displays as `file:line`.
pub use aula_diagnostic::Location as Place;

/// One `say` line: the next words of the narration.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Say {
    /// Where it is.
    pub place: Place,
    /// The words.
    pub text: String,
}

/// One move: an open move (no animation yet) or a `show` (animated below it).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Move {
    /// Where it is.
    pub place: Place,
    /// The storyboard note: what changes on screen.
    pub note: String,
    /// The timing text after the note: a share of its say (`25%`) or seconds (`3s`).
    pub timing: String,
    /// True for a move with a function, false for an open move.
    pub done: bool,
    /// The index of the `say` it follows in its paragraph: it starts on that say's
    /// first word.
    pub say: usize,
}

/// One paragraph: one narration cue.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ParagraphText {
    /// Where its `paragraph` call is.
    pub place: Option<Place>,
    /// The notes of its `paragraph` row: each key with its values, in order.
    pub notes: Vec<(String, Vec<String>)>,
    /// The spoken lines.
    pub says: Vec<Say>,
    /// The moves.
    pub moves: Vec<Move>,
}

impl ParagraphText {
    /// The spoken text: the `say` lines joined with one space.
    pub fn text(&self) -> String {
        self.says.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ")
    }

    /// The character index where `say` number `index` starts in [`ParagraphText::text`].
    pub fn say_start(&self, index: usize) -> usize {
        self.says[..index].iter().map(|s| s.text.chars().count() + 1).sum()
    }

    /// The character index where a move starts.
    pub fn move_start(&self, m: &Move) -> usize {
        self.say_start(m.say)
    }
}

/// The text of one chapter.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ChapterText {
    /// Where its `chapter` call is.
    pub place: Option<Place>,
    /// The `##` heading.
    pub heading: String,
    /// The one recurring picture of the chapter.
    pub metaphor: String,
    /// The paragraphs, in order.
    pub paragraphs: Vec<ParagraphText>,
}

impl ChapterText {
    /// The chapter's script for people to read: its `##` heading, then each paragraph,
    /// each after a comment with its `chapter.js` line. No tool parses it.
    pub fn markdown(&self) -> String {
        let at = |place: &Option<Place>| match place {
            Some(p) => format!("<!-- {p} -->\n"),
            None => String::new(),
        };
        let mut parts = vec![format!("{}## {}\n", at(&self.place), self.heading)];
        for p in &self.paragraphs {
            parts.push(format!("{}{}\n", at(&p.place), p.text()));
        }
        parts.join("\n")
    }

    /// The moves that have no animation yet.
    pub fn open_moves(&self) -> Vec<&Move> {
        self.paragraphs.iter().flat_map(|p| &p.moves).filter(|m| !m.done).collect()
    }

    /// The index of the paragraph that holds chapter line `line`: the last paragraph
    /// that starts at or before it.
    pub fn paragraph_at(&self, line: u32) -> Option<usize> {
        self.paragraphs.iter().rposition(|p| p.place.as_ref().is_some_and(|at| at.line <= line))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at() -> Place {
        Place::new("chapter.js", 3, 5)
    }

    fn say(text: &str) -> Say {
        Say { place: at(), text: text.into() }
    }

    #[test]
    fn says_join_with_one_space() {
        let p = ParagraphText {
            says: vec![say("A line ends there."), say("It then restarts.")],
            ..ParagraphText::default()
        };
        assert_eq!(p.text(), "A line ends there. It then restarts.");
        assert_eq!(p.say_start(1), 19);
    }

    #[test]
    fn markdown_has_the_chapter_lines() {
        let text = ChapterText {
            place: Some(at()),
            heading: "A line".into(),
            metaphor: String::new(),
            paragraphs: vec![
                ParagraphText { says: vec![say("A line ends there.")], ..ParagraphText::default() },
                ParagraphText {
                    place: Some(at()),
                    says: vec![say("So.")],
                    ..ParagraphText::default()
                },
            ],
        };
        assert_eq!(
            text.markdown(),
            "<!-- chapter.js:3 -->\n## A line\n\nA line ends there.\n\n<!-- chapter.js:3 -->\nSo.\n"
        );
    }
}
