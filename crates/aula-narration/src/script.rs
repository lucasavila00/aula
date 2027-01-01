//! The narration script of a video from its written text: the words that the narrator speaks, and the problems of the
//! text.
//!
//! The parts of a script ([`VideoText::parts`]) can be read at the same time:
//!
//! 1. [`Voice::read`](crate::voice::Voice::read) reads one part: the title, or a chapter.
//! 2. [`VideoText::script`] makes the script from all the parts.

use std::ops::Range;

use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::{Diagnostic, Location};
use aula_script::narration::{self, Kind, Line, Options, Text, Texts};
use aula_timing::SayPart;
use aula_timing::narration::{Narration, Spoken};
use aula_timing::written;
use aula_voice_tts::tokens::{self, Tokens};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use crate::lexicon::{self, FrontEnd, ServerText, for_server, spoken_parts, unread_words};
use crate::say::{SayTexts, SpokenPart, say_texts};
use crate::speech;
use crate::text::Reader;
use crate::unclear::{UnclearWord, unclear};

pub use crate::lexicon::{Lexicon, LexiconEntry, Source};

/// The most seconds of the narration of a video, by its estimate: a limit against abuse.
const MOST_SECONDS: f64 = 3600.0;

/// The written text of a video.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VideoText {
    /// The title.
    title: SayText,
    /// The project lexicon (`theme.narration.lexicon`).
    lexicon: LexiconText,
    /// Whether the narrator speaks the title.
    speak_title: bool,
    /// Whether the narrator speaks the heading of each chapter.
    speak_headings: bool,
    /// The seconds of silence between two paragraphs of a chapter.
    paragraph_pause_seconds: f64,
    /// The seconds of silence between two sentences of a cue.
    sentence_pause_seconds: f64,
    /// The text of each chapter.
    pub chapters: Vec<SpokenChapter>,
}

/// A text with its place.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
struct SayText {
    #[ts(type = "Location")]
    place: Location,
    /// The parts of the text, in order.
    #[ts(type = "Array<SayPart>")]
    parts: Vec<SayPart>,
}

/// The entries of the project lexicon with the place of the video.
#[derive(Clone, Debug, Deserialize, TS)]
struct LexiconText {
    #[ts(type = "Location")]
    place: Location,
    entries: Vec<LexiconEntry>,
}

/// What the narrator says in a chapter: the heading and the paragraphs of its text. The default is that of a chapter that did not load.
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SpokenChapter {
    #[ts(optional = nullable, type = "Location | null")]
    place: Option<Location>,
    /// The parts of the heading, in order.
    #[ts(type = "Array<SayPart>")]
    heading_parts: Vec<SayPart>,
    paragraphs: Vec<SpokenParagraph>,
}

/// What the narrator says in a paragraph.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
struct SpokenParagraph {
    #[ts(optional = nullable, type = "Location | null")]
    place: Option<Location>,
    /// The seconds of silence after it, when it has a pause of its own.
    #[ts(optional = nullable)]
    pause: Option<f64>,
    says: Vec<SayText>,
}

/// The script of a video, and the problems of its text.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Script {
    /// The cues of each chapter, the title card first.
    pub cues: Vec<Vec<Cue>>,
    /// The problems of the project lexicon.
    #[ts(type = "Array<Diagnostic>")]
    pub lexicon: Vec<Diagnostic>,
    /// The problems of the title, then those of each chapter.
    #[ts(type = "Array<Array<Diagnostic>>")]
    pub texts: Vec<Vec<Diagnostic>>,
    /// The words of each cue whose reading is not clear, by chapter.
    pub unclear: Vec<Vec<Vec<UnclearWord>>>,
}

/// One cue of the script.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Cue {
    /// The text as written.
    pub text: String,
    /// The words that the narrator speaks: one for each word of `text`, and none when it is not `spoken`. A word with a reading has the form
    /// `[word](/sounds/)`, with the sounds in the International Phonetic Alphabet.
    pub words: Vec<String>,
    /// What it is.
    #[ts(type = "\"title\" | \"heading\" | \"paragraph\"")]
    pub kind: Kind,
    /// Whether the narrator speaks it: `theme.narration` decides it for the title and the headings.
    pub spoken: bool,
    /// The line of its heading or paragraph.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable, type = "Location | null")]
    pub place: Option<Location>,
    /// The seconds of silence after it.
    pub pause: f64,
    /// The text of each word for a speech server.
    pub plain: Vec<String>,
    /// The words of `plain` that have exact sounds. A place is that in the whole cue.
    pub ipa: Vec<WordSounds>,
    /// The first word of each sentence.
    pub sentences: Vec<u32>,
    /// The seconds of silence between two sentences.
    pub sentence_pause: f64,
    /// Each `say` of a paragraph, in order.
    pub says: Vec<CueSay>,
}

/// A `say` of a paragraph.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct CueSay {
    /// Its first word in the cue.
    pub word: u32,
    /// Its place in the chapter.
    #[ts(type = "Location")]
    pub place: Location,
}

/// The text of one sentence, for each voice.
///
/// Its JSON is a part of the name of the file of its speech ([`SpeechKey`](crate::stored::SpeechKey)). With another field, or
/// with the fields in another order, all the speech is made again.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SpokenSentence {
    /// The words of `plain` that have exact sounds.
    pub ipa: Vec<WordSounds>,
    /// Its text for a speech server.
    pub plain: String,
    /// Its written words, for a voice of aula. A word with a reading has the form `[word](/sounds/)`, with the sounds in the
    /// International Phonetic Alphabet.
    pub words: Vec<String>,
}

/// A sentence of a cue, to speak it alone.
#[derive(Clone, Debug)]
pub struct CueSentence {
    /// Its words in the cue.
    pub words: Range<usize>,
    /// As written.
    pub text: String,
    /// The place of its first word. The title has none.
    pub place: Option<Location>,
    /// As a voice gets it.
    pub spoken: SpokenSentence,
}

impl Cue {
    /// Its line, for the clock of its chapter.
    fn line(&self) -> Line {
        Line {
            text: self.text.clone(),
            words: self.words.clone(),
            kind: self.kind,
            spoken: self.spoken,
            pause: self.pause,
            sentences: self.sentences.iter().map(|&word| word as usize).collect(),
            sentence_pause: self.sentence_pause,
        }
    }

    /// Its sentences, as a voice gets them.
    pub fn spoken_sentences(&self) -> Result<Vec<SpokenSentence>, Diagnostic> {
        let Self { words, plain, .. } = self;
        let error = |message| Diagnostic::error(message).code("speech-sentences");
        if words.len() != plain.len() {
            let (words, plain) = (words.len(), plain.len());
            return Err(error(format!("a cue of {words} words has {plain} plain words")));
        }
        if words.is_empty() {
            return Ok(vec![]);
        }
        let sentences = sentence_ranges(&self.sentences, words.len()).map_err(error)?;
        // The words of the sentences before.
        let mut before = 0;
        let spoken = |(first, end): (usize, usize)| {
            // A sign whose number has its words has no words of its own.
            let said = plain[first..end].iter().map(String::as_str).filter(|word| !word.is_empty());
            let plain = said.collect::<Vec<_>>().join(" ");
            let count = plain.split_whitespace().count() as u32;
            let here = |one: &WordSounds| {
                let word =
                    one.word.checked_sub(before).filter(|word| (1..=count).contains(word))?;
                Some(WordSounds { word, sounds: one.sounds.clone() })
            };
            let ipa = self.ipa.iter().filter_map(here).collect();
            before += count;
            SpokenSentence { ipa, plain, words: words[first..end].to_vec() }
        };
        Ok(sentences.into_iter().map(spoken).collect())
    }

    /// Its sentences, to speak each one alone.
    pub fn sentences(&self) -> Result<Vec<CueSentence>, Diagnostic> {
        let all = self.spoken_sentences()?;
        let words = aula_timing::words(&self.text);
        let starts = self.sentences.iter().map(|&word| word as usize);
        let ends = starts.clone().skip(1).chain([words.len()]);
        let place = |word: usize| {
            let say = self.says.iter().rev().find(|say| say.word as usize <= word);
            say.map(|say| say.place.clone()).or_else(|| self.place.clone())
        };
        let sentence = |((start, end), spoken)| CueSentence {
            words: start..end,
            text: words[start..end].join(" "),
            place: place(start),
            spoken,
        };
        Ok(starts.zip(ends).zip(all).map(sentence).collect())
    }

    /// The words of the last `say` that starts at `line` or before it. A line before the first one gives the first one, and a
    /// cue with no `say` gives all its words.
    #[must_use]
    pub fn say_at(&self, line: u32) -> Range<usize> {
        let before = self.says.iter().rposition(|say| say.place.line <= line);
        let at = before.unwrap_or_default();
        let word = |at: usize| self.says.get(at).map(|say| say.word as usize);
        word(at).unwrap_or_default()..word(at + 1).unwrap_or(self.words.len())
    }

    /// The error of a cue of chapter `chapter` with no word that the narrator can say.
    #[must_use]
    pub fn no_spoken(&self, chapter: u32) -> Diagnostic {
        let kind = match self.kind {
            Kind::Title => "title",
            Kind::Heading => "heading",
            Kind::Paragraph => "paragraph",
        };
        let text = json!(self.text);
        Diagnostic::error(format!(
            "cannot narrate {kind} in chapter {chapter}: {text} has no spoken words"
        ))
        .code("cue-no-spoken")
        .at_opt(self.place.clone())
        .hint(format!("give the {kind} words that the narrator can say"))
    }
}

/// The words `[first, end)` of each sentence of a cue of `count` words whose sentences start at
/// `starts`: `0` first, and in order. An error when the starts do not fit the cue.
fn sentence_ranges(starts: &[u32], count: usize) -> Result<Vec<(usize, usize)>, String> {
    let starts: Vec<usize> = starts.iter().map(|&s| s as usize).collect();
    let ordered = starts.windows(2).all(|w| w[0] < w[1]);
    if starts.first() != Some(&0) || !ordered || starts.last().is_some_and(|&l| l >= count) {
        return Err(format!("the sentence starts {starts:?} do not fit a cue of {count} words"));
    }
    let ends = starts.iter().skip(1).copied().chain([count]);
    Ok(starts.iter().copied().zip(ends).collect())
}

/// The narration of a chapter from its `cues` and the speech of each cue, at `sample_rate`: each cue is its speech and its
/// pause.
///
/// # Errors
///
/// `spoken` is not the speech of `cues`: a defect of aula.
pub fn narration(
    cues: &[Cue],
    spoken: &[Spoken],
    sample_rate: f64,
) -> Result<Narration, Diagnostic> {
    let error = |message| Diagnostic::error(message).code("narration-error");
    if spoken.len() != cues.len() {
        return Err(error(format!("{} speeches for {} cues", spoken.len(), cues.len())));
    }
    let lines: Vec<_> = cues.iter().map(Cue::line).collect();
    narration::narration(&lines, spoken, sample_rate).map_err(error)
}

/// One part of a script: the title, or a chapter.
#[derive(Serialize, Deserialize)]
pub struct Part {
    /// The problems of the project lexicon. The title has them.
    lexicon: Vec<Diagnostic>,
    texts: Vec<Read>,
    problems: Vec<Diagnostic>,
    /// The words of each text whose reading is not clear.
    unclear: Vec<Vec<UnclearWord>>,
}

/// A text that is read.
#[derive(Serialize, Deserialize)]
struct Read {
    said: SayTexts,
    place: Option<Location>,
    pause: Option<f64>,
    /// The place of each `say`, and the number of its first word.
    says: Vec<(usize, Location)>,
}

impl Part {
    /// Its problems, with those of the lexicon.
    pub fn problems(&self) -> impl Iterator<Item = &Diagnostic> {
        self.lexicon.iter().chain(&self.problems)
    }
}

impl Read {
    /// The place of the word `word`: that of its `say`.
    fn place_of(&self, word: usize) -> Option<Location> {
        let say = self.says.iter().rev().find(|(first, _)| *first <= word);
        say.map(|(_, place)| place.clone()).or_else(|| self.place.clone())
    }

    fn spoken(&self) -> Text {
        Text {
            text: self.said.text.clone(),
            words: aula_timing::words(&self.said.spoken).into_iter().map(str::to_owned).collect(),
            pause: self.pause,
        }
    }

    /// The error of each part of the text with no clear words, the error of each sentence of `line`, the cue of this text,
    /// that is too long for one call of the voice ([`speech::over_limit`]), and the words of the cue whose reading is not
    /// clear.
    fn listen(&self, line: &Line, reader: &mut Reader<'_>) -> (Vec<Diagnostic>, Vec<UnclearWord>) {
        let ends = line.sentences.iter().skip(1).copied().chain([line.words.len()]);
        let words: Vec<&str> = line.words.iter().map(String::as_str).collect();
        let unread = unread_words(&words, reader.front_end, Source::Video);
        let mut guesses = vec![];
        let mut too_long = vec![];
        for (start, end) in line.sentences.iter().copied().zip(ends) {
            // A sentence with an error has no sound.
            if unread.iter().any(|(word, _)| (start..end).contains(word)) {
                continue;
            }
            let text = line.words[start..end].join(" ");
            let problem = match reader.read(&text) {
                Err(error) => Some(error),
                Ok(reading) => {
                    guesses.extend(reading.guesses);
                    speech::over_limit(&text, &Tokens::of(&reading.phonemes).phonemes)
                }
            };
            too_long.extend(problem.map(|problem| (start, problem)));
        }
        let problems = unread.into_iter().chain(too_long);
        let problems = problems.map(|(word, problem)| problem.at_opt(self.place_of(word)));
        (problems.collect(), unclear(&line.words, &guesses, reader.front_end))
    }

    /// True when the narrator has a sound for it: without one, there is nothing to time or to speak. A text that it cannot
    /// read has another error ([`Self::listen`]).
    fn has_sound(&self, reader: &mut Reader<'_>) -> bool {
        reader
            .phonemes(&self.said.spoken)
            .map_or(true, |phonemes| phonemes.chars().any(tokens::is_sound))
    }
}

impl SpokenParagraph {
    /// Its written text.
    fn text(&self) -> String {
        self.says.iter().map(|say| written(&say.parts)).collect::<Vec<_>>().join(" ")
    }
}

/// The texts of the parts `parts` of a `say` at `place`, with the readings of `project` and of `pronounce`. A reading that
/// the narrator cannot speak is a problem, and the word stays as it is written.
fn say(
    parts: &[SayPart],
    place: Option<&Location>,
    project: &Lexicon,
    front_end: FrontEnd,
    problems: &mut Vec<Diagnostic>,
) -> SayTexts {
    let mut spoken = Vec::new();
    for part in parts {
        match spoken_parts(part, project, front_end) {
            Ok(parts) => spoken.extend(parts),
            Err(error) => {
                problems.push(error.at_opt(place.cloned()));
                spoken.push(SpokenPart::Text(part.text.clone()));
            }
        }
    }
    let mut texts = say_texts(&spoken);
    problems.extend(texts.problems.drain(..).map(|(code, message, hint)| {
        Diagnostic::error(message).code(code).at_opt(place.cloned()).hint(hint)
    }));
    texts
}

/// The text of a card (the title or a heading) with the parts `parts`. The readings are only for a card that is `spoken`.
fn card(
    (parts, place): (&[SayPart], Option<&Location>),
    spoken: bool,
    project: &Lexicon,
    front_end: FrontEnd,
    problems: &mut Vec<Diagnostic>,
) -> Read {
    let said = if spoken {
        say(parts, place, project, front_end, problems)
    } else {
        SayTexts { text: written(parts), ..SayTexts::default() }
    };
    Read { said, place: place.cloned(), pause: None, says: vec![] }
}

impl VideoText {
    /// The place of the video.
    #[must_use]
    pub fn place(&self) -> &Location {
        &self.lexicon.place
    }

    /// The written heading of each chapter.
    #[must_use]
    pub fn headings(&self) -> Vec<String> {
        self.chapters.iter().map(|chapter| written(&chapter.heading_parts)).collect()
    }

    /// The written text of each paragraph of each chapter.
    #[must_use]
    pub fn paragraphs(&self) -> Vec<Vec<String>> {
        let texts =
            |one: &SpokenChapter| one.paragraphs.iter().map(SpokenParagraph::text).collect();
        self.chapters.iter().map(texts).collect()
    }

    /// The number of parts: the title and each chapter.
    #[must_use]
    pub fn parts(&self) -> usize {
        1 + self.chapters.len()
    }

    /// All that decides the part `part` in a language, and nothing else. The errors of the lexicon are at its
    /// place, and the title has them.
    pub fn part_key(&self, part: usize) -> impl Serialize + '_ {
        let LexiconText { place, entries } = &self.lexicon;
        let chapter = part.checked_sub(1).and_then(|chapter| self.chapters.get(chapter));
        let title = chapter.is_none().then_some((&self.title, place));
        let spoken = if chapter.is_none() { self.speak_title } else { self.speak_headings };
        (entries, title, chapter, spoken)
    }

    /// Reads the part `part`: 0 is the title.
    pub(crate) fn read(&self, part: usize, reader: &mut Reader<'_>) -> Part {
        let LexiconText { place, entries } = &self.lexicon;
        let (project, problems) = lexicon::project(entries, reader.front_end);
        let problems = problems.into_iter().map(|one| one.at(place.clone())).collect();
        match part.checked_sub(1).and_then(|chapter| self.chapters.get(chapter)) {
            None => {
                Part { lexicon: problems, ..self.title.read(self.speak_title, &project, reader) }
            }
            Some(chapter) => chapter.read(self.speak_headings, &project, reader),
        }
    }

    /// Checks that the narration of the chapters that loaded is not too long, by its estimate. It needs no voice and no G2P.
    ///
    /// # Errors
    ///
    /// The narration is longer than 1 hour.
    pub fn check_length(&self, language: NarrationLanguage) -> Result<(), Diagnostic> {
        let paragraph =
            |one: &SpokenParagraph| Text { pause: one.pause, ..Text::written(&one.text()) };
        let loaded = self.chapters.iter().filter(|chapter| !chapter.heading_parts.is_empty());
        let chapters = loaded.map(|chapter| Texts {
            heading: Text::written(&written(&chapter.heading_parts)),
            paragraphs: chapter.paragraphs.iter().map(paragraph).collect(),
        });
        let title = Text::written(&written(&self.title.parts));
        let lines = narration::script(title, chapters.collect(), self.options());
        let seconds = narration::estimate_seconds(&lines, language);
        if seconds <= MOST_SECONDS {
            return Ok(());
        }
        let minutes = (seconds / 60.0).ceil() as u64;
        Err(Diagnostic::error(format!(
            "the narration of this video is about {} h {} min; the limit is 1 hour",
            minutes / 60,
            minutes % 60
        ))
        .code("narration-too-long"))
    }

    fn options(&self) -> Options {
        Options {
            speak_title: self.speak_title,
            speak_headings: self.speak_headings,
            paragraph_pause: self.paragraph_pause_seconds,
            sentence_pause: self.sentence_pause_seconds,
        }
    }

    /// The script in `language` of `parts`, which are all the parts in order.
    #[must_use]
    pub fn script(&self, mut parts: Vec<Part>, language: NarrationLanguage) -> Script {
        let front_end = FrontEnd::of(language);
        let mut texts = parts.iter().map(|part| part.texts.iter().map(Read::spoken));
        let title = texts.next().and_then(|mut title| title.next()).unwrap_or_default();
        let chapters = texts.map(|mut chapter| Texts {
            heading: chapter.next().unwrap_or_default(),
            paragraphs: chapter.collect(),
        });
        let lines = narration::script(title, chapters.collect(), self.options());
        let cues = lines.into_iter().zip(&parts).map(|(lines, part)| {
            let texts = lines.into_iter().zip(&part.texts);
            texts.map(|(line, read)| cue(line, read, front_end)).collect()
        });
        let cues = cues.collect();
        let lexicon = parts.first_mut().map(|title| std::mem::take(&mut title.lexicon));
        let (texts, unclear) = parts.into_iter().map(|part| (part.problems, part.unclear)).unzip();
        Script { cues, lexicon: lexicon.unwrap_or_default(), texts, unclear }
    }
}

/// The cue of `line`, the line of the text `read`.
fn cue(line: Line, read: &Read, front_end: FrontEnd) -> Cue {
    let words: Vec<&str> = line.words.iter().map(String::as_str).collect();
    let ServerText { words: plain, ipa } = for_server(&words, front_end);
    Cue {
        text: line.text,
        words: line.words,
        kind: line.kind,
        spoken: line.spoken,
        place: read.place.clone(),
        pause: line.pause,
        plain,
        ipa,
        sentences: line.sentences.iter().map(|&i| i as u32).collect(),
        sentence_pause: line.sentence_pause,
        says: read
            .says
            .iter()
            .map(|(word, place)| CueSay { word: *word as u32, place: place.clone() })
            .collect(),
    }
}

/// The sentences of `text`, as a build speaks them in a paragraph, with the sounds `ipa`. Each other word has the reading of
/// `lexicon`, or that of `language`.
///
/// # Errors
///
/// `text` has no words or a part with no clear words, or `ipa` is not correct.
pub fn sentences_of(
    text: &str,
    ipa: &[WordSounds],
    lexicon: &Lexicon,
    language: NarrationLanguage,
    source: Source,
) -> Result<Vec<CueSentence>, Diagnostic> {
    let front_end = FrontEnd::of(language);
    let words = lexicon::of_server(text, ipa, front_end)?;
    let words = words.iter().map(|word| lexicon.read(word)).collect::<Result<Vec<_>, _>>()?;
    let written: Vec<&str> = words.iter().map(String::as_str).collect();
    if let Some((_, problem)) = unread_words(&written, front_end, source).into_iter().next() {
        return Err(problem);
    }
    let spoken = words.join(" ");
    let said = SayTexts { text: lexicon::written_words(&spoken), spoken, problems: vec![] };
    let of = |said| Read { said, place: None, pause: None, says: vec![] };
    let texts = [of(SayTexts::default()), of(said)];
    let cue = lines(&texts, true).pop().map(|line| cue(line, &texts[1], front_end));
    let sentences = cue.map_or_else(|| Ok(vec![]), |cue| cue.sentences())?;
    if sentences.is_empty() {
        return Err(Diagnostic::error("the text has no words"));
    }
    Ok(sentences)
}

/// The sentence of a request to a speech server, as a build speaks it in a paragraph: `text`, with the sounds `ipa`. Each other
/// word has the reading of `language`.
///
/// # Errors
///
/// `text` is not one sentence, or `ipa` is not correct.
pub fn one_sentence(
    text: &str,
    ipa: &[WordSounds],
    language: NarrationLanguage,
) -> Result<SpokenSentence, Diagnostic> {
    let mut sentences = sentences_of(text, ipa, &Lexicon::default(), language, Source::Request)?;
    match (sentences.pop(), sentences.len()) {
        (Some(sentence), 0) => Ok(sentence.spoken),
        (_, others) => Err(Diagnostic::error(format!(
            "the text has {} sentences, and a voice speaks one at a time",
            others + 1
        ))),
    }
}

/// The cues of the card and the paragraphs `texts`, to look at their words: their pauses are not used. `spoken`: the narrator
/// speaks the card.
fn lines(texts: &[Read], spoken: bool) -> Vec<Line> {
    let mut texts = texts.iter().map(Read::spoken);
    let heading = texts.next().unwrap_or_default();
    let chapter = Texts { heading, paragraphs: texts.collect() };
    let options = Options { speak_headings: spoken, ..Options::DEFAULT };
    narration::script(Text::default(), vec![chapter], options).pop().unwrap_or_default()
}

impl SayText {
    /// The title: an empty title, a title with no spoken words, a sentence that is too long, and the problems of its
    /// `pronounce` words are errors. The first kind that it has is the one to correct. A title that is not `spoken` needs no
    /// words that the narrator can say.
    fn read(&self, spoken: bool, project: &Lexicon, reader: &mut Reader<'_>) -> Part {
        let mut problems = Vec::new();
        let place = Some(&self.place);
        let title = card((&self.parts, place), spoken, project, reader.front_end, &mut problems);
        let error = |code: &str, message: String, hint: &str| {
            vec![Diagnostic::error(message).code(code).at(self.place.clone()).hint(hint)]
        };
        let texts = vec![title];
        let title = &texts[0];
        let (long, unclear) = lines(&texts, spoken)
            .iter()
            .map(|line| title.listen(line, reader))
            .next()
            .unwrap_or_default();
        if problems.is_empty() {
            problems = if spoken && !title.has_sound(reader) {
                error(
                    "title-no-spoken",
                    format!("the title {:?} has no spoken words", title.said.text),
                    "give the title words that the narrator can say",
                )
            } else {
                long
            };
        }
        // The place of a cue is the line of a chapter: the title has none.
        let texts = texts.into_iter().map(|title| Read { place: None, ..title }).collect();
        Part { lexicon: vec![], texts, problems, unclear: vec![unclear] }
    }
}

impl SpokenChapter {
    /// The heading, then each paragraph. A heading that is not `spoken` needs no words that the narrator can say.
    fn read(&self, spoken: bool, project: &Lexicon, reader: &mut Reader<'_>) -> Part {
        let mut problems = Vec::new();
        let front_end = reader.front_end;
        let place = self.place.as_ref();
        let heading = (&*self.heading_parts, place);
        let mut texts = vec![card(heading, spoken, project, front_end, &mut problems)];
        for SpokenParagraph { place, pause, says } in &self.paragraphs {
            let mut read = Read {
                said: SayTexts::default(),
                place: place.clone(),
                pause: *pause,
                says: vec![],
            };
            for one in says {
                let next = say(&one.parts, Some(&one.place), project, front_end, &mut problems);
                let said = &mut read.said;
                read.says.push((aula_timing::words(&said.text).len(), one.place.clone()));
                // The says are joined with one space.
                let space = if read.says.len() > 1 { " " } else { "" };
                said.text.extend([space, &next.text]);
                said.spoken.extend([space, &next.spoken]);
            }
            texts.push(read);
        }
        for (i, text) in texts.iter().enumerate() {
            let written = &text.said.text;
            if written.trim().is_empty() || (i == 0 && !spoken) || text.has_sound(reader) {
                continue;
            }
            let (what, code, hint) = if i == 0 {
                (
                    "AulaChapter: heading",
                    "heading-no-spoken",
                    "give the heading words that the narrator can say",
                )
            } else {
                (
                    "paragraph",
                    "paragraph-no-spoken",
                    "give the say items words that the narrator can say",
                )
            };
            let message = format!("{what} {written:?} has no spoken words");
            let problem = Diagnostic::error(message).code(code).hint(hint);
            problems.push(problem.at_opt(text.place.clone()));
        }
        let mut unclear = Vec::new();
        for (text, line) in texts.iter().zip(lines(&texts, spoken)) {
            let (long, words) = text.listen(&line, reader);
            problems.extend(long);
            unclear.push(words);
        }
        Part { lexicon: vec![], texts, problems, unclear }
    }
}
