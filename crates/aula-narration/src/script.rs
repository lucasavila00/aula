//! The narration script of a video from its written text: the words that the narrator speaks, and the problems of the
//! text.
//!
//! The parts of a script ([`VideoText::parts`]) can be read at the same time:
//!
//! 1. [`LiveVoice::read`](crate::voice::LiveVoice::read) reads one part: a chapter. The intro is the first one.
//! 2. [`VideoText::script`] makes the script from all the parts.

use std::ops::Range;

use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::{Diagnostic, Location, count, duration_text};
use aula_script::narration::{
    self, CueKind, ScriptLine, ScriptOptions, Text, Texts, sentence_starts,
};
use aula_timing::narration::{Narration, Spoken};
use aula_timing::written;
use aula_timing::{ChapterText, ParagraphText, SAMPLE_RATE, SayPart};
use aula_voice_g2p::capital::{TextKind, TwoReadings};
use aula_voice_g2p::neural::{Doubt, Guess};
use aula_voice_tts::tokens::{self, Tokens};
use serde::{Deserialize, Serialize};
use serde_json::json;
use ts_rs::TS;

use crate::cue::time;
use crate::lexicon::{self, FrontEnd, for_server, spoken_parts, unread_words};
use crate::say::{SayTexts, SpokenPart, say_texts};
use crate::speech::{self, Frames, ModelInput, SentenceTime};
use crate::text::Reader;
use crate::unclear::{self, Source, UnclearWord, has_letter, silenced, unclear};

pub use crate::lexicon::{Lexicon, LexiconEntry};
pub use crate::unclear::OnUnclear;

/// The most seconds of the narration of a video, by its estimate: a limit against abuse.
const MOST_SECONDS: f64 = 3600.0;

/// The written text of a video.
#[derive(Clone, Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VideoText {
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
    /// The text of each chapter, the intro first. The heading of the intro is the title of the video.
    pub chapters: Vec<SpokenChapter>,
    /// Whether it is [`VideoText::of_phrase`].
    #[serde(skip)]
    is_phrase: bool,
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
    /// The cues of each chapter, the intro first.
    pub cues: Vec<Vec<ScriptCue>>,
    /// The problems of the project lexicon.
    #[ts(type = "Array<Diagnostic>")]
    pub lexicon: Vec<Diagnostic>,
    /// The problems of each chapter, the intro first.
    #[ts(type = "Array<Array<Diagnostic>>")]
    pub texts: Vec<Vec<Diagnostic>>,
    /// The words of each chapter whose sounds can be wrong: each use.
    pub unclear: Vec<Vec<UnclearWord>>,
}

/// One cue of the script.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ScriptCue {
    /// The text as written.
    pub text: String,
    /// The words that the narrator speaks: one for each word of `text`, and none when it is not `spoken`. A word with a reading has the form
    /// `[word](/sounds/)`, with the sounds in the International Phonetic Alphabet.
    pub words: Vec<String>,
    /// What it is.
    #[ts(type = "\"title\" | \"heading\" | \"paragraph\"")]
    pub kind: CueKind,
    /// Whether the narrator speaks it: `theme.narration` decides it for the title and the headings.
    pub spoken: bool,
    /// The seconds that the live voice of the language needs to say a card that nobody speaks: a viewer reads it in this time. 0 when it is
    /// `spoken`.
    pub read_seconds: f64,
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
    word: u32,
    /// Its place in the chapter.
    #[ts(type = "Location")]
    place: Location,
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

impl ScriptCue {
    /// The sample where the first speech after this card starts in its chapter, when nobody speaks the card.
    #[must_use]
    pub fn silent_card(&self) -> Option<u32> {
        self.line().silent_card(SAMPLE_RATE).map(|sample| sample as u32)
    }

    /// Its line, for the clock of its chapter.
    fn line(&self) -> ScriptLine {
        ScriptLine {
            text: self.text.clone(),
            words: self.words.clone(),
            kind: self.kind,
            spoken: self.spoken,
            read_seconds: self.read_seconds,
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
            let (words, plain) = (count(words.len()), count(plain.len()));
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
            CueKind::Title => "title",
            CueKind::Heading => "heading",
            CueKind::Paragraph => "paragraph",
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
        return Err(format!(
            "the sentence starts {starts:?} do not fit a cue of {} words",
            aula_diagnostic::count(count)
        ));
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
    cues: &[ScriptCue],
    spoken: &[Spoken],
    sample_rate: f64,
) -> Result<Narration, Diagnostic> {
    let error = |message| Diagnostic::error(message).code("narration-error");
    if spoken.len() != cues.len() {
        return Err(error(format!("{} speeches for {} cues", spoken.len(), cues.len())));
    }
    let lines: Vec<_> = cues.iter().map(ScriptCue::line).collect();
    narration::narration(&lines, spoken, sample_rate).map_err(error)
}

/// One part of a script: a chapter.
#[derive(Serialize, Deserialize)]
pub struct ChapterScript {
    /// The problems of the project lexicon. The intro has them.
    lexicon: Vec<Diagnostic>,
    texts: Vec<Read>,
    problems: Vec<Diagnostic>,
    /// The words whose sounds can be wrong: each use.
    unclear: Vec<UnclearWord>,
    /// [`ScriptCue::read_seconds`] of its card.
    read_seconds: f64,
}

/// A text that is read.
#[derive(Serialize, Deserialize)]
struct Read {
    said: SayTexts,
    place: Option<Location>,
    pause: Option<f64>,
    /// The place of each `say`, and the number of its first word.
    says: Vec<(usize, Location)>,
    /// The first word of each sentence.
    sentences: Vec<usize>,
}

impl ChapterScript {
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
            sentences: self.sentences.clone(),
            pause: self.pause,
            read_seconds: 0.0,
        }
    }

    /// The error of each part of the text with no clear words, the error of each sentence of `line`, the cue of this text,
    /// that is too long for one call of the voice ([`speech::over_limit`]), and the words of the cue whose sounds can be
    /// wrong. A word with an error is not one of them.
    fn listen(
        &self,
        line: &ScriptLine,
        source: Source,
        reader: &mut Reader<'_>,
    ) -> (Vec<Diagnostic>, Vec<UnclearWord>) {
        let words: Vec<&str> = line.words.iter().map(String::as_str).collect();
        // Those of `line` can have a point of aula at the end.
        let written = self.spoken().words;
        let of_author: Vec<&str> = written.iter().map(String::as_str).collect();
        let mut unread = vec![];
        let mut guesses = vec![];
        let mut names = vec![];
        let kind = match source {
            Source::Heading | Source::Title => TextKind::Title,
            Source::Say | Source::Request => TextKind::Sentence,
        };
        let mut unsaid = vec![];
        for sentence in line.sentence_words() {
            let start = sentence.start;
            let errors = unread_words(&of_author[sentence.clone()], reader.front_end);
            // A sentence with an error has no sound.
            if errors.is_empty() {
                match hear(&words[sentence], kind, &mut guesses, reader) {
                    Ok(hidden) => {
                        names.extend(hidden.into_iter().map(|(at, two)| (start + at, two)))
                    }
                    Err(problem) => unsaid.push((start, problem)),
                }
            }
            unread.extend(errors.into_iter().map(|(words, one)| (start + words.start, one)));
        }
        let mut error = |one| unclear::of_text(one, source, Some(&mut *reader));
        let unread: Vec<_> = unread.into_iter().map(|(word, one)| (word, error(one))).collect();
        let problems = unread.into_iter().chain(unsaid);
        let problems = problems.map(|(word, problem)| problem.at_opt(self.place_of(word)));
        let front_end = reader.front_end;
        let guessed = unclear(&written, &guesses, source, front_end, |word| reader.sounds(word));
        // A word has one warning. That aula does not know a word says more than that it can be a name.
        let is_new = |at: usize| guessed.iter().any(|one| (one.0, one.1) == (at, Doubt::New));
        names.retain(|(word, _)| !is_new(*word));
        let guessed = guessed.into_iter().map(|(word, _, one)| (word, one));
        let mut doubts: Vec<_> =
            guessed.filter(|(word, _)| names.iter().all(|(name, _)| name != word)).collect();
        let name = |(word, two)| (word, UnclearWord::name(&two, source, front_end));
        doubts.extend(names.into_iter().map(name));
        doubts.sort_by_key(|(word, _)| *word);
        let doubts = doubts.into_iter().map(|(word, one)| {
            let warning = one.warning.at_opt(self.place_of(word));
            UnclearWord { warning, ..one }
        });
        (problems.collect(), doubts.collect())
    }

    /// True when the narrator has a sound for it: without one, there is nothing to time or to speak. A text that it cannot
    /// read has another error ([`Self::listen`]).
    fn has_sound(&self, reader: &mut Reader<'_>) -> bool {
        let words = aula_timing::words(&self.said.spoken);
        let ends = self.sentences.iter().skip(1).copied().chain([words.len()]);
        self.sentences.iter().zip(ends).any(|(&start, end)| {
            let phonemes = reader.phonemes(&words[start..end].join(" "));
            phonemes.map_or(true, |phonemes| phonemes.chars().any(tokens::is_sound))
        })
    }
}

/// Reads the sentence or the title, as `kind` says, with the words `words`, and adds its guesses to `guesses`. Gives the words whose capital letter hides which
/// word each one is, with the number of each.
///
/// # Errors
///
/// The sentence is too long for one call of the voice.
fn hear(
    words: &[&str],
    kind: TextKind,
    guesses: &mut Vec<Guess>,
    reader: &mut Reader<'_>,
) -> Result<Vec<(usize, TwoReadings)>, Diagnostic> {
    let text = words.join(" ");
    let (reading, hidden) = reader.check(&text, kind)?;
    // The author writes the sounds of a written word. The words that aula says for a number are others.
    let mut next = 0;
    let place = |one: TwoReadings| {
        let at = next + words[next..].iter().position(|word| has_word(word, &one.word))?;
        next = at + 1;
        Some((at, one))
    };
    let hidden = hidden.into_iter().filter_map(place).collect();
    guesses.extend(reading.guesses);
    let long = speech::over_limit(&text, &Tokens::of(&reading.phonemes).phonemes);
    long.map_or(Ok(hidden), Err)
}

/// True when `word` is in the written word `written`, which can have marks, and another word at a dash.
fn has_word(written: &str, word: &str) -> bool {
    written.split('—').any(|part| part.trim_matches(|c: char| !c.is_alphanumeric()) == word)
}

impl SpokenParagraph {
    /// The written text of each `say`.
    fn says(&self) -> impl Iterator<Item = String> + '_ {
        self.says.iter().map(|say| written(&say.parts))
    }

    /// Its written text.
    fn text(&self) -> String {
        self.says().collect::<Vec<_>>().join(" ")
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
    let sentences = sentence_starts([said.text.as_str()]);
    Read { said, place: place.cloned(), pause: None, says: vec![], sentences }
}

/// The seconds that the voice needs to say the card with the parts `parts`, which nobody speaks: those of a card that is spoken, with
/// `pause` seconds between two sentences. Its text gives no problem ([`speech::length`]).
fn card_seconds(
    parts: &[SayPart],
    pause: f64,
    project: &Lexicon,
    reader: &mut Reader<'_>,
    model: &mut dyn FnMut(&ModelInput) -> Result<Frames, Diagnostic>,
) -> Result<f64, Diagnostic> {
    let read = card((parts, None), true, project, reader.front_end, &mut vec![]);
    let mut times = vec![];
    for line in lines(&[read], true) {
        for sentence in line.sentence_words() {
            let samples = speech::length(reader, &line.words[sentence], model)?;
            if samples > 0 {
                times.push(SentenceTime::Spoken { samples, words: vec![], spoken: None });
            }
        }
    }
    let samples = time(times, pause).map_or(0, |one| one.samples);
    Ok(f64::from(samples) / SAMPLE_RATE)
}

impl VideoText {
    /// A video whose one text is `phrase`, a sentence that a person gives to `aula speak --text`: a heading that the narrator speaks.
    ///
    /// # Errors
    ///
    /// The phrase has no words, or a reading.
    pub fn of_phrase(phrase: &str) -> Result<Self, Diagnostic> {
        if phrase.trim().is_empty() {
            return Err(Diagnostic::error("--text: the text has no words").code("wrong-argument"));
        }
        lexicon::no_reading(phrase).map_err(|error| error.hint("write the word alone"))?;
        let heading_parts = vec![SayPart::plain(phrase)];
        let heading = SpokenChapter { heading_parts, ..SpokenChapter::default() };
        Ok(Self {
            lexicon: LexiconText { place: Location::new("--text", 1, 1), entries: vec![] },
            speak_title: true,
            speak_headings: true,
            paragraph_pause_seconds: 0.0,
            sentence_pause_seconds: 0.0,
            chapters: vec![SpokenChapter::default(), heading],
            is_phrase: true,
        })
    }

    /// The place of the video.
    #[must_use]
    pub fn place(&self) -> &Location {
        &self.lexicon.place
    }

    /// Whether the narrator speaks the card of the chapter `number`.
    fn speaks_card(&self, number: usize) -> bool {
        if number == 0 { self.speak_title } else { self.speak_headings }
    }

    /// Whether nobody speaks the card of a chapter that loaded: then [`LiveVoice::read`](crate::voice::LiveVoice::read) needs the
    /// model of the voice.
    #[must_use]
    pub fn has_silent_card(&self) -> bool {
        let mut chapters = self.chapters.iter().enumerate();
        chapters.any(|(number, one)| !one.heading_parts.is_empty() && !self.speaks_card(number))
    }

    /// The written heading of each chapter: the title of the video, then those of the chapters.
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

    /// The written text of its first paragraph: the description of the video.
    #[must_use]
    pub fn first_paragraph(&self) -> Option<String> {
        self.chapters.iter().flat_map(|one| &one.paragraphs).next().map(SpokenParagraph::text)
    }

    /// The number of parts: one for each chapter, with the intro.
    #[must_use]
    pub fn parts(&self) -> usize {
        self.chapters.len()
    }

    /// All that decides the part `part` in a language, and nothing else. The errors of the lexicon are at its
    /// place, and the intro has them.
    pub fn part_key(&self, part: usize) -> impl Serialize + '_ {
        let LexiconText { place, entries } = &self.lexicon;
        let intro = (part == 0).then_some(place);
        let silent = (!self.speaks_card(part)).then_some(self.sentence_pause_seconds);
        (entries, intro, &self.chapters[part], silent)
    }

    /// Reads the part `part`, the chapter of this number. `model` gives the frames of a sentence of a card that nobody speaks.
    ///
    /// # Errors
    ///
    /// `model` has an error.
    pub(crate) fn read(
        &self,
        part: usize,
        reader: &mut Reader<'_>,
        model: &mut dyn FnMut(&ModelInput) -> Result<Frames, Diagnostic>,
    ) -> Result<ChapterScript, Diagnostic> {
        let LexiconText { place, entries } = &self.lexicon;
        let (project, problems) = lexicon::project(entries, reader.front_end);
        let intro = part == 0;
        let problems = problems.into_iter().filter(|_| intro);
        let lexicon = problems.map(|one| one.at(place.clone())).collect();
        let of_card = if intro {
            Card {
                place: Some(place),
                what: "the title",
                source: Source::Title,
                code: "title-no-spoken",
                hint: "give the title words that the narrator can say",
            }
        } else if self.is_phrase {
            Card {
                place: None,
                what: "--text",
                source: Source::Heading,
                code: "wrong-argument",
                hint: "give words that the narrator can say",
            }
        } else {
            Card {
                place: self.chapters[part].place.as_ref(),
                what: "AulaChapter: heading",
                source: Source::Heading,
                code: "heading-no-spoken",
                hint: "give the heading words that the narrator can say",
            }
        };
        let mut read = self.chapters[part].read(self.speaks_card(part), &of_card, &project, reader);
        // The place of a cue is a line of a chapter: the title has none.
        if let Some(card) = read.texts.first_mut().filter(|_| intro) {
            card.place = None;
        }
        let read_seconds = if self.speaks_card(part) {
            0.0
        } else {
            let heading = &self.chapters[part].heading_parts;
            card_seconds(heading, self.sentence_pause_seconds, &project, reader, model)?
        };
        Ok(ChapterScript { lexicon, read_seconds, ..read })
    }

    /// Checks that the narration of the chapters that loaded is not too long, by its estimate. It needs no voice and no G2P.
    ///
    /// # Errors
    ///
    /// The narration is longer than `MOST_SECONDS`.
    pub fn check_length(&self, language: NarrationLanguage) -> Result<(), Diagnostic> {
        let paragraph = |one: &SpokenParagraph| {
            let says: Vec<String> = one.says().collect();
            Text { pause: one.pause, ..Text::of_says(says.iter().map(String::as_str)) }
        };
        let chapters = self.headings().into_iter().zip(&self.chapters);
        let loaded = chapters.filter(|(heading, _)| !heading.is_empty());
        let chapters = loaded.map(|(heading, chapter)| Texts {
            heading: Text::written(&heading),
            paragraphs: chapter.paragraphs.iter().map(paragraph).collect(),
        });
        let lines = narration::script(chapters.collect(), self.options());
        let seconds = narration::estimate_seconds(&lines, language);
        if seconds <= MOST_SECONDS {
            return Ok(());
        }
        let (length, most) = (duration_text(seconds.ceil(), 0), duration_text(MOST_SECONDS, 0));
        Err(Diagnostic::error(format!(
            "the narration of this video is about {length}; the limit is {most}"
        ))
        .code("narration-too-long"))
    }

    fn options(&self) -> ScriptOptions {
        ScriptOptions {
            speak_title: self.speak_title,
            speak_headings: self.speak_headings,
            paragraph_pause: self.paragraph_pause_seconds,
            sentence_pause: self.sentence_pause_seconds,
        }
    }

    /// The script in `language` of `parts`, which are all the parts in order.
    #[must_use]
    pub fn script(&self, mut parts: Vec<ChapterScript>, language: NarrationLanguage) -> Script {
        let front_end = FrontEnd::of(language);
        let chapters = parts.iter().map(|part| {
            let mut texts = part.texts.iter().map(Read::spoken);
            let heading = texts.next().unwrap_or_default();
            let heading = Text { read_seconds: part.read_seconds, ..heading };
            Texts { heading, paragraphs: texts.collect() }
        });
        let lines = narration::script(chapters.collect(), self.options());
        let cues = lines.into_iter().zip(&parts).map(|(lines, part)| {
            let texts = lines.into_iter().zip(&part.texts);
            texts.map(|(line, read)| cue(line, read, front_end)).collect()
        });
        let cues = cues.collect();
        let lexicon = parts.first_mut().map(|intro| std::mem::take(&mut intro.lexicon));
        let (texts, unclear) = parts.into_iter().map(|part| (part.problems, part.unclear)).unzip();
        Script { cues, lexicon: lexicon.unwrap_or_default(), texts, unclear }
    }
}

/// The cue of `line`, the line of the text `read`.
fn cue(line: ScriptLine, read: &Read, front_end: FrontEnd) -> ScriptCue {
    let words: Vec<&str> = line.words.iter().map(String::as_str).collect();
    let (mut plain, mut ipa) = (vec![], vec![]);
    let mut before = 0;
    for sentence in line.sentence_words() {
        // A card that nobody speaks has no words.
        let text = for_server(words.get(sentence).unwrap_or_default(), front_end);
        ipa.extend(text.ipa.into_iter().map(|one| WordSounds { word: before + one.word, ..one }));
        before += text.words.iter().map(|one| one.split_whitespace().count() as u32).sum::<u32>();
        plain.extend(text.words);
    }
    ScriptCue {
        text: line.text,
        words: line.words,
        kind: line.kind,
        spoken: line.spoken,
        read_seconds: line.read_seconds,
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

/// Each of `sentences`, as a build speaks them in a paragraph, with the sounds `ipa`. The place of a word in `ipa` counts the
/// words of all the sentences. Each other word has the reading of `lexicon`, or that of `language`.
///
/// # Errors
///
/// A sentence has no words or a part with no clear words, or `ipa` is not correct.
fn sentences_of(
    sentences: &[&str],
    ipa: &[WordSounds],
    lexicon: &Lexicon,
    language: NarrationLanguage,
) -> Result<Vec<CueSentence>, Diagnostic> {
    let front_end = FrontEnd::of(language);
    if sentences.is_empty() || sentences.iter().any(|one| one.trim().is_empty()) {
        return Err(Diagnostic::error("the text has no words"));
    }
    let sentences = with_readings(sentences, ipa, lexicon, front_end)?;
    for words in &sentences {
        let words: Vec<&str> = words.iter().map(String::as_str).collect();
        if let Some((_, unread)) = unread_words(&words, front_end).into_iter().next() {
            return Err(unclear::of_text(unread, Source::Request, None));
        }
    }
    of_words(&sentences, front_end)
}

/// The sentences that the voice of a page speaks: as `sentences_of`, but the page says what becomes of
/// a part with no clear words. With [`OnUnclear::Silence`], a sentence with no word to say is not in the answer.
///
/// # Errors
///
/// `ipa` is not correct. With [`OnUnclear::Error`], also those of `sentences_of`.
pub fn page_sentences(
    sentences: &[&str],
    ipa: &[WordSounds],
    lexicon: &Lexicon,
    language: NarrationLanguage,
    on_unclear: OnUnclear,
) -> Result<Vec<CueSentence>, Diagnostic> {
    match on_unclear {
        OnUnclear::Error => sentences_of(sentences, ipa, lexicon, language),
        OnUnclear::Silence => {
            let front_end = FrontEnd::of(language);
            let sentences = with_readings(sentences, ipa, lexicon, front_end)?.into_iter();
            let sentences = sentences.map(|words| silenced(words, front_end));
            let has_word = |words: &Vec<String>| words.iter().any(|word| has_letter(word));
            let sentences: Vec<_> = sentences.filter(has_word).collect();
            if sentences.is_empty() { Ok(vec![]) } else { of_words(&sentences, front_end) }
        }
    }
}

/// The words of each of `sentences`. A word of `ipa` or of `lexicon` has its sounds in the inline form.
fn with_readings(
    sentences: &[&str],
    ipa: &[WordSounds],
    lexicon: &Lexicon,
    front_end: FrontEnd,
) -> Result<Vec<Vec<String>>, Diagnostic> {
    let words = lexicon::of_server(&sentences.join(" "), ipa, front_end)?;
    let words = words.iter().map(|word| lexicon.read(word)).collect::<Result<Vec<_>, _>>()?;
    let mut words = words.into_iter();
    let count = |sentence: &&str| sentence.split_whitespace().count();
    Ok(sentences.iter().map(|one| words.by_ref().take(count(one)).collect()).collect())
}

/// The sentences with the words `sentences`, which are all clear, as a build speaks them in a paragraph.
fn of_words(
    sentences: &[Vec<String>],
    front_end: FrontEnd,
) -> Result<Vec<CueSentence>, Diagnostic> {
    let mut words = 0;
    let start = |sentence: &Vec<String>| {
        words += sentence.len();
        words - sentence.len()
    };
    let starts = sentences.iter().map(start).collect();
    let spoken = sentences.concat().join(" ");
    let said = SayTexts { text: lexicon::written_words(&spoken), spoken, problems: vec![] };
    let of = |said, sentences| Read { said, place: None, pause: None, says: vec![], sentences };
    let texts = [of(SayTexts::default(), vec![]), of(said, starts)];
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
    let mut sentences = sentences_of(&[text], ipa, &Lexicon::default(), language)?;
    Ok(sentences.swap_remove(0).spoken)
}

/// The cues of the card and the paragraphs `texts`, to look at their words: their pauses are not used. `spoken`: the narrator
/// speaks the card.
fn lines(texts: &[Read], spoken: bool) -> Vec<ScriptLine> {
    let mut texts = texts.iter().map(Read::spoken);
    let heading = texts.next().unwrap_or_default();
    let chapter = Texts { heading, paragraphs: texts.collect() };
    let options = ScriptOptions { speak_headings: spoken, ..ScriptOptions::DEFAULT };
    narration::script(vec![Texts::default(), chapter], options).pop().unwrap_or_default()
}

/// Where the text of a card is: the title is in `aula.json`, and a heading is in its chapter. Then the error of a card with no
/// words that the narrator can say.
struct Card<'a> {
    place: Option<&'a Location>,
    what: &'static str,
    source: Source,
    code: &'static str,
    hint: &'static str,
}

impl SpokenChapter {
    /// What the narrator says in the chapter with the text `text`.
    #[must_use]
    pub fn of(text: &ChapterText) -> Self {
        let paragraph = |one: &ParagraphText| {
            let says = one.says.iter();
            let says =
                says.map(|say| SayText { place: say.place.clone(), parts: say.parts.clone() });
            SpokenParagraph { place: one.place.clone(), pause: one.pause, says: says.collect() }
        };
        Self {
            place: text.place.clone(),
            heading_parts: text.heading_parts.clone(),
            paragraphs: text.paragraphs.iter().map(paragraph).collect(),
        }
    }

    /// The card, then each paragraph. A card that is not `spoken` needs no words that the narrator can say: `of_card` has the
    /// error of another one.
    fn read(
        &self,
        spoken: bool,
        of_card: &Card<'_>,
        project: &Lexicon,
        reader: &mut Reader<'_>,
    ) -> ChapterScript {
        let mut problems = Vec::new();
        let front_end = reader.front_end;
        let heading = (&*self.heading_parts, of_card.place);
        let mut texts = vec![card(heading, spoken, project, front_end, &mut problems)];
        for SpokenParagraph { place, pause, says } in &self.paragraphs {
            let mut read = Read {
                said: SayTexts::default(),
                place: place.clone(),
                pause: *pause,
                says: vec![],
                sentences: vec![],
            };
            let mut written = vec![];
            for one in says {
                let next = say(&one.parts, Some(&one.place), project, front_end, &mut problems);
                let said = &mut read.said;
                read.says.push((aula_timing::words(&said.text).len(), one.place.clone()));
                // The says are joined with one space.
                let space = if read.says.len() > 1 { " " } else { "" };
                said.text.extend([space, &next.text]);
                said.spoken.extend([space, &next.spoken]);
                written.push(next.text);
            }
            read.sentences = sentence_starts(written.iter().map(String::as_str));
            texts.push(read);
        }
        for (i, text) in texts.iter().enumerate() {
            let written = &text.said.text;
            if written.trim().is_empty() || (i == 0 && !spoken) || text.has_sound(reader) {
                continue;
            }
            let Card { what, code, hint, .. } = if i == 0 {
                of_card
            } else {
                &Card {
                    place: None,
                    what: "paragraph",
                    source: Source::Say,
                    code: "paragraph-no-spoken",
                    hint: "give the say items words that the narrator can say",
                }
            };
            let message = format!("{what} {written:?} has no spoken words");
            let problem = Diagnostic::error(message).code(*code).hint(*hint);
            problems.push(problem.at_opt(text.place.clone()));
        }
        let mut unclear = Vec::new();
        for (i, (text, line)) in texts.iter().zip(lines(&texts, spoken)).enumerate() {
            let source = if i == 0 { of_card.source } else { Source::Say };
            let (long, words) = text.listen(&line, source, reader);
            problems.extend(long);
            unclear.extend(words);
        }
        ChapterScript { lexicon: vec![], texts, problems, unclear, read_seconds: 0.0 }
    }
}
