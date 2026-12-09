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
    /// The words as written: the screen, the word times and the script show them.
    pub text: String,
    /// The words that the narrator speaks: `text`, with each `pronounce` word in misaki's
    /// inline form `[word](/phonemes/)`. The same as `text` when the say has no `pronounce`.
    pub spoken: String,
    /// The text that a voice that reads text (not phonemes) speaks for each word of `spoken`
    /// (#934): the words of its `phonon` reading, else the written word. aula's lexicon rules
    /// come later (`narrationScript`).
    pub plain: Vec<String>,
    /// The providers that have a reading for each word of `spoken` (#1071).
    pub readers: Vec<Readers>,
}

impl Say {
    /// A say with no `pronounce`: it is spoken as it is written.
    pub fn plain(place: Place, text: &str) -> Say {
        let plain: Vec<String> = words(text).into_iter().map(str::to_string).collect();
        let readers = vec![Readers::default(); plain.len()];
        Say { place, text: text.to_string(), spoken: text.to_string(), plain, readers }
    }
}

/// The providers of voices that have a reading for one word (#1071): `aula` (its voices read
/// phonemes) and `phonon` (its voices read text).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Readers {
    /// A reading for the voices of `aula`.
    pub aula: bool,
    /// A reading for the voices of Phonon.
    pub phonon: bool,
}

/// One part of a `say` text: plain text, or one written word with its readings for each
/// provider (`pronounce`, or a word of the project lexicon).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SayPart {
    /// Text that is spoken as it is written.
    Text(String),
    /// One written word and its readings.
    Pronounce {
        /// The word on the screen and in the word times.
        written: String,
        /// The phonemes that the voices of `aula` speak, in Kokoro's token table. None when
        /// the word has no `aula` reading: those voices read the written word, in its context.
        phonemes: Option<String>,
        /// The words that a voice that reads text speaks (#934): the `phonon` reading. None
        /// when the word has no `phonon` reading: that voice says the written word.
        said: Option<String>,
    },
}

/// The texts of the parts of a `say` (a row, the title or a heading).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SayTexts {
    /// The text as written: each part, with the written word of each `pronounce`.
    pub text: String,
    /// The text that the narrator speaks: `text` with each `pronounce` word in misaki's inline
    /// form `[word](/phonemes/)`.
    pub spoken: String,
    /// The text that a voice that reads text speaks for each word of `spoken` (see
    /// [`Say::plain`]).
    pub plain: Vec<String>,
    /// The providers that have a reading for each word of `spoken`.
    pub readers: Vec<Readers>,
    /// The problems of the `pronounce` words: a code, a message and a hint each.
    pub problems: Vec<(&'static str, String, &'static str)>,
}

/// The written text, the spoken text and the problems of `parts`. A row, the title and a
/// heading use it, so a `say` has the same rules in each place. A `pronounce` word must be one
/// word, with no letter or digit joined to it, and each symbol of its phonemes must be in
/// Kokoro's token table.
pub fn say_texts(parts: &[SayPart]) -> SayTexts {
    let mut out = SayTexts::default();
    // Each `pronounce` part in the spoken text: its byte range, its text for a voice that reads
    // text, and the providers with a reading.
    let mut readings: Vec<(std::ops::Range<usize>, String, Readers)> = Vec::new();
    for (i, part) in parts.iter().enumerate() {
        match part {
            SayPart::Text(t) => {
                out.text.push_str(t);
                out.spoken.push_str(t);
            }
            SayPart::Pronounce { written, phonemes, said } => {
                let before = out.text.chars().last();
                let after = match parts.get(i + 1) {
                    Some(SayPart::Text(t)) => t.chars().next(),
                    Some(SayPart::Pronounce { written, .. }) => written.chars().next(),
                    None => None,
                };
                out.problems.extend(pronounce_problems(
                    written,
                    phonemes.as_deref(),
                    before,
                    after,
                ));
                out.text.push_str(written);
                let start = out.spoken.len();
                match phonemes {
                    Some(p) => out.spoken.push_str(&format!("[{written}](/{p}/)")),
                    None => out.spoken.push_str(written),
                }
                let readers = Readers { aula: phonemes.is_some(), phonon: said.is_some() };
                let plain = said.clone().unwrap_or_else(|| written.clone());
                readings.push((start..out.spoken.len(), plain, readers));
            }
        }
    }
    (out.plain, out.readers) = plain_words(&out.spoken, &readings);
    out
}

/// For each word of `spoken`, the text that a voice that reads text speaks and the providers
/// with a reading: the word, with each `pronounce` part in it (`readings`: its byte range in
/// `spoken`, its text and its providers) replaced by its text. The marks around the word stay.
fn plain_words(
    spoken: &str,
    readings: &[(std::ops::Range<usize>, String, Readers)],
) -> (Vec<String>, Vec<Readers>) {
    word_spans(spoken)
        .into_iter()
        .map(|(start, word)| {
            let end = start + word.len();
            let mut out = String::new();
            let mut at = start;
            let mut readers = Readers::default();
            for (range, plain, r) in
                readings.iter().filter(|(r, ..)| r.start >= start && r.end <= end)
            {
                out.push_str(&spoken[at..range.start]);
                out.push_str(plain);
                at = range.end;
                readers.aula |= r.aula;
                readers.phonon |= r.phonon;
            }
            out.push_str(&spoken[at..end]);
            (out, readers)
        })
        .unzip()
}

/// The problems of one `pronounce` word: `written` must be one word, with no letter or digit
/// joined to it (`before` and `after` are the characters around it), and each symbol of
/// `phonemes` must be in Kokoro's token table.
fn pronounce_problems(
    written: &str,
    phonemes: Option<&str>,
    before: Option<char>,
    after: Option<char>,
) -> Vec<(&'static str, String, &'static str)> {
    let mut out = Vec::new();
    let joined = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == ']');
    if written.is_empty()
        || written.contains(|c: char| c.is_whitespace() || c == '[' || c == ']')
        || joined(before)
        || joined(after)
    {
        out.push((
            "pronounce-word",
            format!("pronounce: the written part must be one word: {written:?}"),
            "give one word with no space and no square bracket, and put a space or a mark between it and the words around it",
        ));
    }
    // A word with no `aula` reading is read as written: it has no phonemes to check.
    let Some(phonemes) = phonemes else { return out };
    let mut unknown = String::new();
    for c in phonemes.chars().filter(|c| !PHONEMES.contains(*c)) {
        if !unknown.contains(c) {
            unknown.push(c);
        }
    }
    if !unknown.is_empty() {
        out.push((
            "pronounce-symbols",
            format!(
                "pronounce: the reading of {written:?} has symbols that are not in Kokoro's token table: {unknown:?}"
            ),
            "write the phonemes with misaki's symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), as `aula tokens` shows them, or give the reading as { say: \"…\" }",
        ));
    } else if phonemes.trim().is_empty() {
        out.push((
            "pronounce-empty",
            format!("pronounce: the reading of {written:?} has no phonemes"),
            "give the phonemes, or the words, that the narrator must say",
        ));
    }
    out
}

/// The phonemes of Kokoro v1.0's token table (its `tokenizer.json`), without the pad `$`:
/// the symbols that a reading can use. The file is the keys of `KOKORO_VOCAB` in
/// `packages/aula-narration/src/vocab.ts` (packages/dev-scripts/vocab.test.ts checks that).
pub const PHONEMES: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../packages/aula-narration/src/kokoro-phonemes.txt"
));

/// The byte length of misaki's inline form (`[word](/phonemes/)`) at the start of `text`, if
/// it starts with one. The word has no space and no square bracket; the phonemes have no `/`.
fn inline_len(text: &str) -> Option<usize> {
    let rest = text.strip_prefix('[')?;
    let close = rest.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    let after = rest[close..].strip_prefix("](/")?;
    let end = after.find('/')?;
    after[end + 1..].starts_with(')').then(|| 1 + close + 3 + end + 2)
}

/// True when `word` has misaki's inline form (`[word](/phonemes/)`) in it.
pub fn has_inline_form(word: &str) -> bool {
    word.char_indices().any(|(i, _)| inline_len(&word[i..]).is_some())
}

/// The words of a narration text: its runs with no space. misaki's inline form
/// (`[word](/phonemes/)`) is a part of one word, also when its phonemes have spaces. So a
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
        i += inline_len(rest).unwrap_or(c.len_utf8());
    }
    if let Some(b) = open {
        out.push((b, &text[b..]));
    }
    out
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
    /// first word ([`ParagraphText::first_word`]).
    pub say: usize,
}

/// What a prepared clip is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EmbedKind {
    /// A video with its sound.
    Video,
    /// A sound, with a picture or with the held picture.
    Sound,
}

/// One `embed`: a prepared clip that plays between two `say` rows, while the narration is silent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Embed {
    /// Where it is.
    pub place: Place,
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

/// The frames of silence after a clip, before the next `say` (0.25 s at 60 frames a second).
pub const EMBED_TAIL: i64 = 15;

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
    /// The prepared clips.
    pub embeds: Vec<Embed>,
}

impl Embed {
    /// The length of the clip as the script and the timeline print it: seconds, in frames.
    pub fn length(&self) -> String {
        format!("{:.1} s", self.frames as f64 / crate::chapter::FPS)
    }

    /// The frames that the clip holds: its length and the silence after it.
    pub fn held(&self) -> i64 {
        self.frames + EMBED_TAIL
    }
}

impl ParagraphText {
    /// The spoken text: the `say` lines joined with one space.
    pub fn text(&self) -> String {
        self.says.iter().map(|s| s.text.as_str()).collect::<Vec<_>>().join(" ")
    }

    /// The words that the narrator speaks: the [`words`] of the spoken text of each `say`, in
    /// order. Spoken word i is written word i of [`ParagraphText::text`]: a `pronounce` word is
    /// one word in both texts.
    pub fn spoken_words(&self) -> Vec<String> {
        self.says.iter().flat_map(|s| words(&s.spoken)).map(str::to_string).collect()
    }

    /// The text that a voice that reads text speaks for each of [`ParagraphText::spoken_words`].
    pub fn plain_words(&self) -> Vec<String> {
        self.says.iter().flat_map(|s| s.plain.iter().cloned()).collect()
    }

    /// The providers that have a reading for each of [`ParagraphText::spoken_words`].
    pub fn readers(&self) -> Vec<Readers> {
        self.says.iter().flat_map(|s| s.readers.iter().copied()).collect()
    }

    /// The number of the first word of `say` number `index` in the words of the cue: the number
    /// of words of the says before it. Past the last say it is the number of words of the cue.
    pub fn first_word(&self, index: usize) -> usize {
        self.says[..index].iter().map(|s| words(&s.text).len()).sum()
    }
}

/// The text of one chapter.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ChapterText {
    /// Where its `chapter` call is.
    pub place: Option<Place>,
    /// The `##` heading, as written: the cards and the script show it.
    pub heading: String,
    /// The heading that the narrator speaks: `heading` with each `pronounce` word in misaki's
    /// inline form `[word](/phonemes/)`.
    pub heading_spoken: String,
    /// The text that a voice that reads text speaks for each word of `heading_spoken` (see
    /// [`Say::plain`]).
    pub heading_plain: Vec<String>,
    /// The providers that have a reading for each word of `heading_spoken`.
    pub heading_readers: Vec<Readers>,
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
            let mut part = format!("{}{}\n", at(&p.place), p.text());
            for e in &p.embeds {
                part.push_str(&format!("\n> embed: {} ({}, {})\n", e.note, e.path, e.length()));
            }
            parts.push(part);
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
    fn say_texts_keep_the_written_word_and_speak_the_reading() {
        let parts = [
            SayPart::Text("Why ".into()),
            SayPart::Pronounce {
                written: "lead".into(),
                phonemes: Some("lˈɛd".into()),
                said: None,
            },
            SayPart::Text(" pipes failed".into()),
        ];
        let t = say_texts(&parts);
        assert_eq!(t.plain, ["Why", "lead", "pipes", "failed"]);
        assert_eq!(t.text, "Why lead pipes failed");
        assert_eq!(t.spoken, "Why [lead](/lˈɛd/) pipes failed");
        assert!(t.problems.is_empty());
        // Two words, and a symbol that is not in the token table.
        let bad = [SayPart::Pronounce {
            written: "lead pipes".into(),
            phonemes: Some("l/d".into()),
            said: None,
        }];
        let problems: Vec<String> = say_texts(&bad).problems.into_iter().map(|p| p.1).collect();
        assert_eq!(
            problems,
            [
                "pronounce: the written part must be one word: \"lead pipes\"",
                "pronounce: the reading of \"lead pipes\" has symbols that are not in Kokoro's token table: \"/\"",
            ]
        );
    }

    #[test]
    fn a_text_voice_says_the_words_of_a_say_reading_and_else_the_written_word() {
        let parts = [
            SayPart::Text("Its ".into()),
            SayPart::Pronounce {
                written: "GB".into(),
                phonemes: Some("ʤˈi bˈi".into()),
                said: Some("Gee Bee".into()),
            },
            SayPart::Text(", not ".into()),
            SayPart::Pronounce {
                written: "lead".into(),
                phonemes: Some("lˈɛd".into()),
                said: None,
            },
            SayPart::Text(".".into()),
        ];
        let t = say_texts(&parts);
        assert_eq!(t.plain, ["Its", "Gee Bee,", "not", "lead."]);
        let both = Readers { aula: true, phonon: true };
        let aula = Readers { aula: true, phonon: false };
        assert_eq!(t.readers, [Readers::default(), both, Readers::default(), aula]);
    }

    #[test]
    fn a_word_with_no_aula_reading_is_spoken_as_written() {
        let parts = [
            SayPart::Text("Hi ".into()),
            SayPart::Pronounce {
                written: "Felix".into(),
                phonemes: None,
                said: Some("fee-lix".into()),
            },
            SayPart::Text(", Felix.".into()),
        ];
        let t = say_texts(&parts);
        assert_eq!(t.spoken, "Hi Felix, Felix.");
        assert_eq!(t.plain, ["Hi", "fee-lix,", "Felix."]);
        let phonon = Readers { aula: false, phonon: true };
        assert_eq!(t.readers, [Readers::default(), phonon, Readers::default()]);
        assert!(t.problems.is_empty());
    }

    #[test]
    fn the_spoken_words_are_the_words_of_the_spoken_says() {
        let p = ParagraphText {
            says: vec![
                say("Hello."),
                Say {
                    place: at(),
                    text: "It is 4 GB.".into(),
                    spoken: "It is 4 [GB](/ɡˈɪɡəbˌIts/).".into(),
                    plain: Vec::new(),
                    readers: Vec::new(),
                },
            ],
            ..ParagraphText::default()
        };
        assert_eq!(p.text(), "Hello. It is 4 GB.");
        assert_eq!(p.spoken_words(), ["Hello.", "It", "is", "4", "[GB](/ɡˈɪɡəbˌIts/)."]);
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

    #[test]
    fn markdown_has_the_chapter_lines() {
        let text = ChapterText {
            place: Some(at()),
            heading: "A line".into(),
            heading_spoken: "A line".into(),
            heading_plain: words("A line").into_iter().map(str::to_string).collect(),
            heading_readers: Vec::new(),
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
