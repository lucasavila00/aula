//! What a section scene writes besides its animations: the heading and metaphor, and
//! per paragraph its sources, mechanism, labels, spoken lines and moves. The text pass
//! of a scene collects it with no timing. It is the section's part of the narration
//! script and of the storyboard, and every entry knows its `scene.js` line.

/// A place in a scene file: `packages/lonim/…/scene.js:42:9` (the column of the
/// call). It displays as `file:line`.
pub use lonim_diagnostic::Location as Place;

/// One `say` line: the next words of the narration.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Say {
    /// Where it is.
    pub place: Place,
    /// The words.
    pub text: String,
}

/// One move: a `todo` (no animation yet) or a `show` (animated below it).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Move {
    /// Where it is.
    pub place: Place,
    /// The storyboard note: what changes on screen.
    pub note: String,
    /// True for `show`, false for `todo`.
    pub done: bool,
    /// The index of the `say` it follows in its paragraph (it starts on that say's
    /// first word), or `None` before the first `say`: the paragraph start.
    pub say: Option<usize>,
}

/// One paragraph: one narration cue.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ParagraphText {
    /// Where its `paragraph` call is.
    pub place: Option<Place>,
    /// Files that support it (relative to the repository root), or `recap`.
    pub sources: Vec<String>,
    /// What the viewer must understand, in one sentence.
    pub mechanism: String,
    /// The words that may be on screen during the paragraph.
    pub labels: Vec<String>,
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
        m.say.map_or(0, |k| self.say_start(k))
    }
}

/// The text of one section.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SectionText {
    /// Where its `chapter` call is.
    pub place: Option<Place>,
    /// The `##` heading.
    pub heading: String,
    /// The one recurring picture of the section.
    pub metaphor: String,
    /// The paragraphs, in order.
    pub paragraphs: Vec<ParagraphText>,
}

impl SectionText {
    /// The section's narration script: its `##` heading, then each paragraph followed by
    /// its `<!-- sources: … -->` comment. With `places`, a comment with the `scene.js`
    /// line before the heading and each paragraph (the review view; Kokoro reads the
    /// script without them).
    pub fn markdown(&self, places: bool) -> String {
        let at = |place: &Option<Place>| match place {
            Some(p) if places => format!("<!-- {p} -->\n"),
            _ => String::new(),
        };
        let mut parts = vec![format!("{}## {}\n", at(&self.place), self.heading)];
        for p in &self.paragraphs {
            parts.push(format!(
                "{}{}\n\n<!-- sources: {} -->\n",
                at(&p.place),
                p.text(),
                p.sources.join(", ")
            ));
        }
        parts.join("\n")
    }

    /// The moves that have no animation yet.
    pub fn todos(&self) -> Vec<&Move> {
        self.paragraphs.iter().flat_map(|p| &p.moves).filter(|m| !m.done).collect()
    }

    /// The index of the paragraph that holds scene line `line`: the last paragraph
    /// that starts at or before it.
    pub fn paragraph_at(&self, line: u32) -> Option<usize> {
        self.paragraphs.iter().rposition(|p| p.place.as_ref().is_some_and(|at| at.line <= line))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at() -> Place {
        Place::new("scene.js", 3, 5)
    }

    fn say(text: &str) -> Say {
        Say { place: at(), text: text.into() }
    }

    #[test]
    fn says_join_with_one_space() {
        let p = ParagraphText {
            says: vec![say("A bank owns loans."), say("It owes deposits.")],
            ..ParagraphText::default()
        };
        assert_eq!(p.text(), "A bank owns loans. It owes deposits.");
        assert_eq!(p.say_start(1), 19);
    }

    #[test]
    fn markdown_is_the_script_format() {
        let text = SectionText {
            place: Some(at()),
            heading: "A bank".into(),
            metaphor: String::new(),
            paragraphs: vec![
                ParagraphText {
                    sources: vec!["a.md".into(), "b.md".into()],
                    says: vec![say("A bank owns loans.")],
                    ..ParagraphText::default()
                },
                ParagraphText {
                    sources: vec!["recap".into()],
                    says: vec![say("So.")],
                    ..ParagraphText::default()
                },
            ],
        };
        assert_eq!(
            text.markdown(false),
            "## A bank\n\nA bank owns loans.\n\n<!-- sources: a.md, b.md -->\n\nSo.\n\n<!-- sources: recap -->\n"
        );
        assert!(text.markdown(true).starts_with("<!-- scene.js:3 -->\n## A bank\n"));
    }
}
