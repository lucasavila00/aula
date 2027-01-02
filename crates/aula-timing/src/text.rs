//! What a chapter writes besides its animations: the heading and metaphor, and
//! per paragraph its spoken lines and moves. The text pass
//! of a chapter collects it with no timing. It is the chapter's part of the narration
//! script and of the storyboard, and every entry knows its `chapter.js` line.

use aula_diagnostic::Location;
use serde::{Deserialize, Serialize};

/// One `say` line: the next words of the narration.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Say {
    /// Where it is.
    pub place: Location,
    /// The words as written: the screen, the word times and the script show them.
    pub text: String,
    /// The parts of `text`: the narrator reads them.
    pub parts: Vec<SayPart>,
}

impl Say {
    /// A say with no `pronounce`: it is spoken as it is written.
    #[cfg(any(test, feature = "test-support"))]
    pub fn plain(place: Location, text: &str) -> Say {
        Say { place, text: text.to_string(), parts: vec![SayPart::plain(text)] }
    }
}

/// One part of a `say` text: plain text, or one written word with its reading (`pronounce`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SayPart {
    /// The text as written.
    pub text: String,
    /// The sounds of a `pronounce` word, in the International Phonetic Alphabet.
    pub ipa: Option<String>,
}

impl SayPart {
    /// Text that is spoken as it is written.
    pub fn plain(text: &str) -> SayPart {
        SayPart { text: text.to_string(), ipa: None }
    }
}

/// The text of `parts` as written.
pub fn written(parts: &[SayPart]) -> String {
    parts.iter().map(|part| part.text.as_str()).collect()
}

/// The word, the sounds and the byte length of the inline form (`[word](/sounds/)`) at the start of `text`, if it starts with
/// one. The word has no space and no square bracket; the sounds have no `/`.
pub fn inline_form(text: &str) -> Option<(&str, &str, usize)> {
    let rest = text.strip_prefix('[')?;
    let close = rest.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    let after = rest[close..].strip_prefix("](/")?;
    let end = after.find('/')?;
    let form = (&rest[..close], &after[..end], 1 + close + 3 + end + 2);
    after[end + 1..].starts_with(')').then_some(form)
}

/// True when `word` has the inline form (`[word](/sounds/)`) in it.
pub fn has_inline_form(word: &str) -> bool {
    word.char_indices().any(|(i, _)| inline_form(&word[i..]).is_some())
}

/// The words of a narration text: its runs with no space. The inline form
/// (`[word](/sounds/)`) is a part of one word, also when its sounds have spaces. So a
/// `pronounce` word is one word of the written text and one word of the spoken text. It is the
/// only word splitter: the engine gives the narrator these words, and the narrator gives the
/// start of each one.
pub fn words(text: &str) -> Vec<&str> {
    word_spans(text).into_iter().map(|(_, w)| w).collect()
}

/// The words of `text` (as [`words`]), each with the byte where it starts.
pub(crate) fn word_spans(text: &str) -> Vec<(usize, &str)> {
    let mut out = Vec::new();
    // The byte where the open word starts, if one is open.
    let mut open: Option<usize> = None;
    let mut i = 0;
    while i < text.len() {
        let rest = &text[i..];
        let c = rest.chars().next().unwrap_or(' ');
        if c.is_whitespace() {
            if let Some(b) = open.take() {
                out.push((b, &text[b..i]));
            }
            i += c.len_utf8();
            continue;
        }
        if open.is_none() {
            open = Some(i);
        }
        i += inline_form(rest).map_or(c.len_utf8(), |(_, _, length)| length);
    }
    if let Some(b) = open {
        out.push((b, &text[b..]));
    }
    out
}

/// One move: an open move (no animation yet) or a `show` (animated below it).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Move {
    /// Where it is.
    pub place: Location,
    /// The storyboard note: what changes on screen.
    pub note: String,
    /// The timing text after the note: a share of its say (`25%`) or seconds (`3s`).
    pub timing: String,
    /// True for a move with a function, false for an open move.
    pub done: bool,
    /// The index of the `say` it follows in its paragraph: it starts on that say's
    /// first word ([`ParagraphText::first_word`]).
    pub say: usize,
}

/// What a prepared clip is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EmbedKind {
    /// A video with its sound.
    Video,
    /// A sound, with a picture or with the held picture.
    Sound,
}

/// One `embed`: a prepared clip that plays between two `say` items, while the narration is silent.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Embed {
    /// Where it is.
    pub place: Location,
    /// The storyboard note: what the clip shows.
    pub note: String,
    /// The path of the file, from the project folder, as written.
    pub path: String,
    /// The path of the picture that stays on screen while a sound plays.
    pub image: Option<String>,
    /// A video, or a sound.
    pub kind: EmbedKind,
    /// The length of the clip in frames: the length of its file, rounded up to a frame.
    pub frames: i64,
    /// The index of the `say` before it in its paragraph: the narration pauses after that say.
    pub say: usize,
}

/// The notes of a paragraph as the JSON of JavaScript: `{ "key": …, "values": … }` for each one.
mod notes {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    #[derive(Serialize, Deserialize)]
    struct Note<K, V> {
        key: K,
        values: V,
    }

    pub(super) fn serialize<S: Serializer>(
        notes: &[(String, Vec<String>)],
        to: S,
    ) -> Result<S::Ok, S::Error> {
        to.collect_seq(notes.iter().map(|(key, values)| Note { key, values }))
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(
        from: D,
    ) -> Result<Vec<(String, Vec<String>)>, D::Error> {
        let notes = Vec::<Note<String, Vec<String>>>::deserialize(from)?;
        Ok(notes.into_iter().map(|Note { key, values }| (key, values)).collect())
    }
}

/// One paragraph: one narration cue.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ParagraphText {
    /// Where its `paragraph` call is.
    pub place: Option<Location>,
    /// The notes of its `paragraph` item: each key with its values, in order.
    #[serde(with = "notes")]
    pub notes: Vec<(String, Vec<String>)>,
    /// The seconds of silence after it (`paragraphPauseSeconds` of its `paragraph` item). None:
    /// the pause between paragraphs of the theme.
    pub pause: Option<f64>,
    /// The spoken lines.
    pub says: Vec<Say>,
    /// The moves.
    pub moves: Vec<Move>,
    /// The prepared clips.
    pub embeds: Vec<Embed>,
}

impl Embed {
    /// The length of the clip as the script and the timeline print it: seconds, in frames.
    pub fn length(&self) -> String {
        format!("{:.1} s", self.frames as f64 / crate::clock::FPS)
    }
}

impl ParagraphText {
    /// The spoken text: the `say` lines joined with one space.
    pub fn text(&self) -> String {
        self.says.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ")
    }

    /// The number of the first word of `say` number `index` in the words of the cue: the number
    /// of words of the says before it. Past the last say it is the number of words of the cue.
    pub fn first_word(&self, index: usize) -> usize {
        self.says[..index].iter().map(|s| words(&s.text).len()).sum()
    }
}

/// The text of one chapter.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterText {
    /// Where its `chapter` call is.
    pub place: Option<Location>,
    /// The `##` heading, as written: the cards and the script show it.
    pub heading: String,
    /// The parts of `heading`: the narrator reads them.
    pub heading_parts: Vec<SayPart>,
    /// The one recurring picture of the chapter.
    pub metaphor: String,
    /// The paragraphs, in order.
    pub paragraphs: Vec<ParagraphText>,
}

impl ChapterText {
    /// The index of the paragraph that holds chapter line `line`: the last paragraph
    /// that starts at or before it.
    pub fn paragraph_at(&self, line: u32) -> Option<usize> {
        self.paragraphs.iter().rposition(|p| p.place.as_ref().is_some_and(|at| at.line <= line))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at() -> Location {
        Location::new("chapter.js", 3, 5)
    }

    fn say(text: &str) -> Say {
        Say::plain(at(), text)
    }

    #[test]
    fn an_inline_form_is_one_word() {
        assert_eq!(
            words("The file is 4 [GB](/ɡˈɪɡə bˌIts/). Then  x"),
            vec!["The", "file", "is", "4", "[GB](/ɡˈɪɡə bˌIts/).", "Then", "x"]
        );
        // Not an inline form: the words split at each space.
        assert_eq!(words("[a b](/c d/)"), vec!["[a", "b](/c", "d/)"]);
        assert_eq!(words("[a](/b c"), vec!["[a](/b", "c"]);
        assert_eq!(words("🙂 𝑥 a"), vec!["🙂", "𝑥", "a"]);
        assert_eq!(words(""), Vec::<&str>::new());
    }

    #[test]
    fn says_join_with_one_space() {
        let p = ParagraphText {
            says: vec![say("A line ends there."), say("It then restarts.")],
            ..ParagraphText::default()
        };
        assert_eq!(p.text(), "A line ends there. It then restarts.");
        assert_eq!(p.first_word(1), 4);
        assert_eq!(p.first_word(2), 7);
    }
}
