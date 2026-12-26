//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use std::cell::RefCell;
use std::collections::HashMap;

use aula_narration::lexicon::{FrontEnd, Project};
use aula_narration::sentences::{LongSentence, SENTENCE_WORDS};
use aula_narration::speech;
use aula_narration::text::{self, Reader, check_symbols, sentence_too_long, too_many_phonemes};
use aula_script::narration;
use aula_script::storyboard;
use aula_voice_g2p::neural::{Doubt, Guess, NeuralG2p, Reading, clean};
use aula_voice_g2p::spoken::{self, Sure};

use crate::bindings::aula::engine::g2p as host;
use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, NarrationLanguage, Note};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, ItemClip, ItemKind, LexiconEntry, Narration, SayPart, ScriptCue, SpokenCue,
    TimelineEntry, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};

fn texts(t: Vec<ChapterText>) -> Vec<aula_stage::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

/// Reads with the G2P of `front_end` ([`EngineG2p`]).
fn with_reader<R>(front_end: FrontEnd, read: impl FnOnce(&mut Reader<'_>) -> R) -> R {
    read(&mut Reader { front_end, g2p: &mut EngineG2p(front_end) })
}

fn wit_error(error: aula_diagnostic::Diagnostic) -> Diagnostic {
    diagnostic(&error)
}

/// The project lexicon of `entries`, and the problems of its entries.
pub(crate) fn project_lexicon(
    entries: Vec<LexiconEntry>,
    front_end: FrontEnd,
) -> (Project, Vec<(String, String, String)>) {
    with_reader(front_end, |reader| {
        aula_narration::lexicon::project(crate::convert::entries(entries), reader)
    })
}

/// The texts of a `say`: `parts` with their readings and those of the project lexicon.
pub(crate) fn say_parts(
    parts: Vec<SayPart>,
    project: &Project,
    front_end: FrontEnd,
) -> Result<Vec<aula_stage::SayPart>, Diagnostic> {
    let parts = parts.into_iter().map(crate::convert::say_part).collect();
    with_reader(front_end, |reader| aula_narration::lexicon::say_parts(parts, project, reader))
        .map_err(wit_error)
}

/// The phonemes of English text, with the project lexicon `lexicon`.
pub(crate) fn phonemize(text: &str, lexicon: Vec<LexiconEntry>) -> Result<String, Diagnostic> {
    let text = project_lexicon(lexicon, FrontEnd::British).0.apply(text);
    with_reader(FrontEnd::British, |reader| reader.phonemes(&text)).map_err(wit_error)
}

/// The phonemes and the token ids of `text`, with the project lexicon `lexicon`.
pub(crate) fn token_batches(
    text: &str,
    lexicon: Vec<LexiconEntry>,
    front_end: FrontEnd,
) -> Result<Option<(String, Vec<u32>)>, Diagnostic> {
    let text = project_lexicon(lexicon, front_end).0.apply(text);
    with_reader(front_end, |reader| speech::token_batches(reader, &text)).map_err(wit_error)
}

/// `# title`, then each chapter's script with its chapter lines.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>) -> String {
    aula_stage::markdown::script(&title, &texts(t))
}

/// The engine form of a script cue.
fn line(c: ScriptCue) -> narration::Line {
    narration::Line {
        text: c.text,
        words: c.words,
        kind: match c.kind {
            CueKind::Title => narration::Kind::Title,
            CueKind::Heading => narration::Kind::Heading,
            CueKind::Paragraph => narration::Kind::Paragraph,
        },
        place: c.place,
        pause: c.pause,
        sentences: c.sentences.into_iter().map(|i| i as usize).collect(),
        sentence_pause: c.sentence_pause,
    }
}

/// The script cue of `line`, with its text `plain`.
fn script_cue(line: narration::Line, plain: Vec<String>) -> ScriptCue {
    ScriptCue {
        text: line.text,
        words: line.words,
        kind: match line.kind {
            narration::Kind::Title => CueKind::Title,
            narration::Kind::Heading => CueKind::Heading,
            narration::Kind::Paragraph => CueKind::Paragraph,
        },
        place: line.place,
        pause: line.pause,
        plain,
        sentences: line.sentences.iter().map(|&i| i as u32).collect(),
        sentence_pause: line.sentence_pause,
    }
}

/// The texts of the title: its parts with the readings of `pronounce` and of the project
/// lexicon, as a `say` item has them. A part whose reading the narrator cannot read is the
/// error, never the part as written and never dropped: the script fails with it.
fn title_texts(
    parts: Vec<SayPart>,
    project: &Project,
    front_end: FrontEnd,
) -> Result<aula_stage::SayTexts, Diagnostic> {
    let mut all = Vec::new();
    for part in parts {
        all.extend(say_parts(vec![part], project, front_end)?);
    }
    Ok(aula_stage::say_texts(&all))
}

/// True when `spoken` has a sound of the narrator (`aula_voice_tts::tokens::is_sound`): without
/// one, the narrator has no sound to time or speak.
fn has_spoken_sound(spoken: &str, front_end: FrontEnd) -> bool {
    let Ok(phonemes) = with_reader(front_end, |reader| reader.phonemes(spoken)) else {
        return false;
    };
    phonemes.chars().any(aula_voice_tts::tokens::is_sound)
}

/// The error of each sentence of `line` with too many phonemes ([`too_many_phonemes`]). `place` is
/// where the sentence that starts at a word is. A sentence with too many words (`plain`, as in
/// [`sentence_limits`]) has its error already.
fn phoneme_limits<'a>(
    line: &narration::Line,
    plain: &[String],
    place: impl Fn(usize) -> Option<&'a aula_stage::Place>,
    front_end: FrontEnd,
) -> Vec<Diagnostic> {
    let words = aula_stage::words(&line.text);
    let long = front_end.too_long(&words, plain);
    let mut out = Vec::new();
    for (k, &start) in line.sentences.iter().enumerate() {
        if long.iter().any(|l| l.start == start) {
            continue;
        }
        let end = line.sentences.get(k + 1).copied().unwrap_or(words.len());
        let words_of = &line.words[start..end];
        match with_reader(front_end, |reader| speech::too_many_phonemes(reader, words_of)) {
            Ok(None) => {}
            Ok(Some(count)) => out.push(diagnostic(
                &too_many_phonemes(&words[start..end], count).at_opt(place(start).cloned()),
            )),
            Err(e) => out.push(diagnostic(&e)),
        }
    }
    out
}

/// The cues of `title` and of `t` as the narrator speaks them. Their pauses are not used.
fn spoken_lines(
    title: &aula_stage::SayTexts,
    t: &[aula_stage::ChapterText],
) -> Vec<Vec<narration::Line>> {
    let pauses = narration::Pauses { paragraphs: 0.0, sentences: 0.0 };
    narration::script(&title.text, &title.spoken, t, pauses)
}

/// The error of each sentence of a narration text that is longer than
/// [`SENTENCE_WORDS`] (#934): a voice that reads text speaks one sentence in each
/// call, and aula never cuts inside a sentence. `written` is the text as written and `plain` the
/// text of each of its words for such a voice; `place` is where the sentence is (its say).
fn sentence_limits<'a>(
    written: &str,
    plain: &[String],
    place: impl Fn(usize) -> Option<&'a aula_stage::Place>,
    front_end: FrontEnd,
) -> Vec<aula_diagnostic::Diagnostic> {
    let words = aula_stage::words(written);
    let limit = SENTENCE_WORDS;
    let long = front_end.too_long(&words, plain);
    long.into_iter()
        .map(|LongSentence { start, count, multi }| {
            let multi: Vec<String> = multi
                .iter()
                .map(|&(i, n)| {
                    let word = words[i].trim_matches(|c: char| !c.is_alphanumeric());
                    format!("\"{word}\" is {n}")
                })
                .collect();
            let multi =
                if multi.is_empty() { String::new() } else { format!(" ({})", multi.join(", ")) };
            sentence_too_long(
                &words[start..],
                &format!("{count} spoken words{multi}"),
                &format!("{limit} spoken words"),
            )
            .at_opt(place(start).cloned())
        })
        .collect()
}

/// The place of the `say` of word `word` of paragraph `p`.
fn say_of(p: &aula_stage::ParagraphText, word: usize) -> Option<&aula_stage::Place> {
    let index = (1..=p.says.len()).find(|&k| p.first_word(k) > word).map_or(0, |k| k - 1);
    p.says.get(index).map(|s| &s.place).or(p.place.as_ref())
}

/// The sentence limits of each text of chapter text `t`: its heading and its paragraphs.
pub(crate) fn text_limits(
    t: &aula_stage::ChapterText,
    front_end: FrontEnd,
) -> Vec<aula_diagnostic::Diagnostic> {
    let mut out = sentence_limits(&t.heading, &t.heading_plain, |_| t.place.as_ref(), front_end);
    for p in &t.paragraphs {
        out.extend(sentence_limits(&p.text(), &p.plain_words(), |w| say_of(p, w), front_end));
    }
    out
}

/// The problems of the title, at `place`: an empty title, a title with no spoken words, a sentence
/// that is too long, and the problems of its `pronounce` words. The title is read with the project
/// lexicon `lexicon`, as the narrator reads it.
pub(crate) fn check_title(
    place: aula_stage::Place,
    parts: Vec<SayPart>,
    lexicon: Vec<LexiconEntry>,
    front_end: FrontEnd,
) -> Vec<Diagnostic> {
    let project = project_lexicon(lexicon, front_end).0;
    let mut out = Vec::new();
    let mut all = Vec::new();
    for part in parts {
        match say_parts(vec![part], &project, front_end) {
            Ok(p) => all.extend(p),
            Err(d) => {
                let code = d.code.unwrap_or_else(|| "pronounce-error".to_string());
                out.push(
                    aula_diagnostic::Diagnostic::error(d.message).code(code).at(place.clone()),
                );
            }
        }
    }
    let mut texts = aula_stage::say_texts(&all);
    for (code, message, hint) in std::mem::take(&mut texts.problems) {
        out.push(
            aula_diagnostic::Diagnostic::error(message).code(code).at(place.clone()).hint(hint),
        );
    }
    if let Some(d) = out
        .is_empty()
        .then(|| sentence_limits(&texts.text, &texts.plain, |_| Some(&place), front_end))
        .and_then(|d| d.into_iter().next())
    {
        out.push(d);
    } else if out.is_empty() && texts.text.trim().is_empty() {
        out.push(
            aula_diagnostic::Diagnostic::error("AulaVideo: empty title")
                .code("empty-title")
                .at(place.clone())
                .hint("the title card is spoken first: give it a few words"),
        );
    } else if out.is_empty() && !has_spoken_sound(&texts.spoken, front_end) {
        out.push(
            aula_diagnostic::Diagnostic::error(format!(
                "AulaVideo: title {:?} has no spoken words",
                texts.text
            ))
            .code("title-no-spoken")
            .at(place.clone())
            .hint("give the title words that the narrator can say"),
        );
    } else if out.is_empty() {
        return spoken_lines(&texts, &[])
            .iter()
            .flatten()
            .flat_map(|line| phoneme_limits(line, &texts.plain, |_| Some(&place), front_end))
            .collect();
    }
    out.iter().map(diagnostic).collect()
}

/// The narration script: for each chapter, its cues. The title gets the readings of its
/// `pronounce` words and of the project lexicon, as each `say` does in the chapter; each heading
/// has its own spoken text from its chapter.
pub(crate) fn narration_script(
    title: Vec<SayPart>,
    lexicon: Vec<LexiconEntry>,
    t: Vec<ChapterText>,
    pauses: narration::Pauses,
    front_end: FrontEnd,
) -> Result<Vec<Vec<ScriptCue>>, Diagnostic> {
    let project = project_lexicon(lexicon, front_end).0;
    let title = title_texts(title, &project, front_end)?;
    let t = texts(t);
    // The text for a voice that reads text, in the order of the cues: the title, then the
    // heading and the paragraphs of each chapter.
    let mut plain = vec![vec![title.plain.clone()]];
    for c in &t {
        let mut cues = vec![c.heading_plain.clone()];
        cues.extend(c.paragraphs.iter().map(|p| p.plain_words()));
        plain.push(cues);
    }
    Ok(narration::script(&title.text, &title.spoken, &t, pauses)
        .into_iter()
        .zip(plain)
        .map(|(chapter, plain)| {
            chapter
                .into_iter()
                .zip(plain)
                .map(|(line, plain)| {
                    let mut plain = front_end.plain(&plain);
                    // A title or a heading gets a period when it has no final mark. The last word can have no text.
                    let last = plain.iter_mut().rfind(|w| !w.is_empty());
                    if let Some(last) = last.filter(|w| {
                        line.text.ends_with('.') && !aula_script::sentences::ends_sentence(w)
                    }) {
                        last.push('.');
                    }
                    script_cue(line, plain)
                })
                .collect()
        })
        .collect())
}

/// The narration of a chapter from its script cues and the speech of each cue.
pub(crate) fn chapter_narration(
    cues: Vec<ScriptCue>,
    spoken: Vec<SpokenCue>,
    sample_rate: f64,
) -> Result<Narration, Diagnostic> {
    if spoken.len() != cues.len() {
        return Err(crate::convert::err_code(
            format!("{} speeches for {} cues", spoken.len(), cues.len()),
            None,
            "narration-speech-mismatch",
        ));
    }
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let spoken: Vec<narration::Spoken> = spoken.into_iter().map(spoken_cue).collect();
    narration::narration(&lines, &spoken, sample_rate)
        .map(narration_record)
        .map_err(|message| crate::convert::err_code(message, None, "narration-error"))
}

pub(crate) fn check(t: ChapterText, front_end: FrontEnd) -> Vec<Diagnostic> {
    let t = chapter_text(t);
    let mut out = Vec::new();
    if !t.heading.trim().is_empty() && !has_spoken_sound(&t.heading_spoken, front_end) {
        let mut d = aula_diagnostic::Diagnostic::error(format!(
            "AulaChapter: heading {:?} has no spoken words",
            t.heading
        ))
        .code("heading-no-spoken")
        .hint("give the heading words that the narrator can say");
        if let Some(place) = &t.place {
            d = d.at(place.clone());
        }
        out.push(d);
    }
    for p in &t.paragraphs {
        let spoken = p.spoken_words().join(" ");
        if !p.says.is_empty() && !spoken.trim().is_empty() && !has_spoken_sound(&spoken, front_end)
        {
            let mut d = aula_diagnostic::Diagnostic::error(format!(
                "paragraph {:?} has no spoken words",
                p.text()
            ))
            .code("paragraph-no-spoken")
            .hint("give the say items words that the narrator can say");
            if let Some(place) = &p.place {
                d = d.at(place.clone());
            }
            out.push(d);
        }
    }
    let mut out: Vec<Diagnostic> = out.iter().map(diagnostic).collect();
    // The cues of the chapter: its heading, then its paragraphs.
    let [_, lines] = &spoken_lines(&aula_stage::SayTexts::default(), std::slice::from_ref(&t))[..]
    else {
        return out;
    };
    let mut lines = lines.iter();
    if let Some(heading) = lines.next() {
        out.extend(phoneme_limits(heading, &t.heading_plain, |_| t.place.as_ref(), front_end));
    }
    for (p, line) in t.paragraphs.iter().zip(lines) {
        out.extend(phoneme_limits(line, &p.plain_words(), |w| say_of(p, w), front_end));
    }
    out
}

pub(crate) fn timeline(
    n: Option<Narration>,
    t: ChapterText,
    starts: Vec<u32>,
) -> Vec<TimelineEntry> {
    let starts: Vec<i64> = starts.into_iter().map(i64::from).collect();
    let n = n.map(crate::convert::narration);
    storyboard::timeline(n.as_ref(), &chapter_text(t), &starts)
        .into_iter()
        .map(|r| TimelineEntry {
            kind: match r.kind {
                storyboard::ItemKind::Paragraph => ItemKind::Paragraph,
                storyboard::ItemKind::Say => ItemKind::Say,
                storyboard::ItemKind::Show => ItemKind::Show,
                storyboard::ItemKind::Open => ItemKind::Open,
                storyboard::ItemKind::Embed => ItemKind::Embed,
            },
            place: r.place.as_ref().map(crate::convert::location),
            seconds: r.seconds,
            text: r.text,
            timing: r.timing,
            notes: r.notes.into_iter().map(|(key, values)| Note { key, values }).collect(),
            clip: r.clip.map(|c| ItemClip { path: c.path, length: c.length }),
        })
        .collect()
}

pub(crate) fn paragraph_frames(n: Narration, t: ChapterText) -> Vec<u32> {
    let n = crate::convert::narration(n);
    storyboard::paragraph_frames(&n, &chapter_text(t))
        .into_iter()
        .map(|f| f.max(0) as u32)
        .collect()
}

pub(crate) fn estimate_narration(cues: Vec<ScriptCue>, front_end: FrontEnd) -> Narration {
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let estimated = match front_end.chars_per_second() {
        Some(chars_per_second) => narration::estimate_with(&lines, chars_per_second),
        None => narration::estimate(&lines),
    };
    narration_record(estimated)
}

/// The words of a narration text (`aula_stage::words`).
pub(crate) fn words(text: &str) -> Vec<String> {
    aula_stage::words(text).into_iter().map(str::to_string).collect()
}

/// Where a neural G2P runs.
enum G2p {
    /// Here: the tests give its model file with `load-g2p`.
    Own(Box<NeuralG2p>),
    /// In the host, which said so with `host-g2p`.
    Host(NarrationLanguage),
}

impl text::G2p for G2p {
    fn read(&mut self, text: &str) -> Result<Reading, aula_diagnostic::Diagnostic> {
        let language = match self {
            G2p::Own(g2p) => return text::G2p::read(&mut **g2p, text),
            G2p::Host(language) => *language,
        };
        let host::G2pReading { phonemes, guesses } = host::read(language, text)
            .map_err(|e| aula_diagnostic::Diagnostic::error(e).code("g2p-read-error"))?;
        let guesses = guesses.into_iter().map(|guess| Guess {
            word: guess.word,
            phonemes: guess.phonemes,
            doubt: match guess.doubt {
                host::Doubt::NewWord => Doubt::New,
                host::Doubt::Unsure => Doubt::Unsure,
            },
        });
        Ok(Reading { phonemes, guesses: guesses.collect() })
    }
}

thread_local! {
    /// The neural G2P of each language whose `load-g2p` or `host-g2p` has run.
    static G2P: RefCell<HashMap<FrontEnd, G2p>> = RefCell::new(HashMap::new());
}

/// The G2P of the engine for a language: the one of [`G2P`].
struct EngineG2p(FrontEnd);

impl text::G2p for EngineG2p {
    fn read(&mut self, text: &str) -> Result<Reading, aula_diagnostic::Diagnostic> {
        G2P.with(|g| match g.borrow_mut().get_mut(&self.0) {
            Some(g2p) => text::G2p::read(g2p, text),
            None => Err(aula_diagnostic::Diagnostic::error(format!(
                "the {:?} G2P is not loaded: the host loads it when it first reads text of the language",
                self.0.language()
            ))
            .code("g2p-not-loaded")),
        })
    }
}

/// The neural G2P of `front_end` from its model file: the host downloads it and gives it here once.
pub(crate) fn load_g2p(front_end: FrontEnd, model: &[u8]) -> Result<(), Diagnostic> {
    let g2p = NeuralG2p::new(front_end.language(), model)
        .map_err(|message| crate::convert::err_code(message, None, "g2p-load-error"))?;
    check_symbols(front_end, g2p.symbols()).map_err(wit_error)?;
    G2P.with(|g| g.borrow_mut().insert(front_end, G2p::Own(Box::new(g2p))));
    Ok(())
}

/// The neural G2P of `language` runs in the host, and writes `symbols`.
pub(crate) fn host_g2p(language: NarrationLanguage, symbols: &[String]) -> Result<(), Diagnostic> {
    let front_end = FrontEnd::of(language.into());
    check_symbols(front_end, symbols).map_err(wit_error)?;
    G2P.with(|g| g.borrow_mut().insert(front_end, G2p::Host(language)));
    Ok(())
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`Line::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has the inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// - Ambiguous: it has two readings, and the spoken step (`3:00`) or aula's lexicon (`sin`, in English) takes one.
///   Its reading is in words.
/// - Unread: it has a digit or a sign, and no rule of the spoken step reads all of it (`Ca2+`). Its reading is in
///   words, or empty when the voice says nothing (`__`).
/// - Unknown or unsure: the G2P guesses it, or a part of it ([`Reader::guesses`]).
///
/// Every language takes this path.
pub(crate) fn unclear_words(
    given: &[String],
    front_end: FrontEnd,
) -> Result<Vec<UnclearWord>, Diagnostic> {
    let guesses = with_reader(front_end, |reader| reader.guesses(&given.join(" ")));
    let guesses = guesses.map_err(wit_error)?.into_iter().map(crate::convert::unclear_word);
    Ok(unclear_words_from(given, &guesses.collect::<Vec<_>>(), front_end))
}

/// Like [`unclear_words`], but the caller gives the words that the G2P guesses in the spoken cue.
pub(crate) fn unclear_words_from(
    given: &[String],
    guesses: &[UnclearWord],
    front_end: FrontEnd,
) -> Vec<UnclearWord> {
    let words: Vec<&str> = given.iter().map(String::as_str).collect();
    // The words as the G2P reads their letters.
    let said: Vec<String> = words.iter().map(|w| clean(w)).collect();
    let open = |i: usize| !aula_stage::has_inline_form(words[i]);
    // A part of a reading that is an error: it has a finding of its own.
    let broken =
        |w: &str| w.contains("](") || w.contains('ˈ') || w.contains('[') != w.contains(']');
    // Each guess is a word or a whole part of one, and the guesses are in the order of the text:
    // `at` is the word and the byte in it after the last guess.
    let mut guessed: Vec<Option<&UnclearWord>> = vec![None; words.len()];
    let mut at = (0, 0);
    for guess in guesses {
        let found = (at.0..words.len()).filter(|i| open(*i)).find_map(|i| {
            let from = if i == at.0 { at.1 } else { 0 };
            said[i][from..].match_indices(guess.word.as_str()).find_map(|(p, part)| {
                let (before, after) = (&said[i][..from + p], &said[i][from + p + part.len()..]);
                let whole = !before.ends_with(char::is_alphabetic)
                    && !after.starts_with(char::is_alphabetic);
                whole.then_some((i, from + p + part.len()))
            })
        });
        if let Some(found) = found {
            if !broken(words[found.0]) {
                guessed[found.0].get_or_insert(guess);
            }
            at = found;
        }
    }
    let read = aula_narration::lexicon::read(&words, front_end);
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let mut word = aula_narration::lexicon::middle(words[i], front_end).to_string();
        let (_, core, trail) = spoken::marks(words[i]);
        if spoken::is_factorial(core, trail) {
            // The sign of `n!` is an end mark, and it is why the word is not clear.
            word.push('!');
        }
        let said = &read[i];
        let kind = match said.sure {
            Sure::Read => None,
            Sure::Guess => Some(UnclearKind::Ambiguous),
            Sure::Unread => (!broken(words[i])).then_some(UnclearKind::Unread),
        };
        let list = (front_end == FrontEnd::British).then_some(words[i]);
        if let Some(reading) = list.and_then(aula_narration::lexicon::ambiguous) {
            out.push(UnclearWord {
                word,
                kind: UnclearKind::Ambiguous,
                reading: Some(reading.to_string()),
            });
        } else if let Some(kind) = kind {
            let reading = spoken::marks(&said.words).1.to_string();
            out.push(UnclearWord { word, kind, reading: Some(reading) });
        } else if let Some(guess) = guessed[i] {
            out.push(UnclearWord { word, kind: guess.kind, reading: None });
        }
    }
    out
}

/// Samples of a list from WIT.
fn samples(x: Vec<u32>) -> Vec<i64> {
    x.into_iter().map(i64::from).collect()
}

/// The engine's form of a spoken cue.
pub(crate) fn spoken_cue(s: SpokenCue) -> narration::Spoken {
    narration::Spoken {
        samples: s.samples.into(),
        words: s.words.map(samples),
        sentences: s.sentences.map(samples),
        spoken: s.spoken.map(|n| n as usize),
    }
}

#[cfg(test)]
mod tests {
    use super::narration_script;
    use crate::bindings::exports::aula::engine::engine::SayPart;
    use aula_narration::lexicon::FrontEnd;
    use aula_script::narration::Pauses;

    fn part(text: &str) -> SayPart {
        SayPart { text: text.to_string(), say: None }
    }

    fn pauses() -> Pauses {
        Pauses { paragraphs: 2.0, sentences: 1.0 }
    }

    #[test]
    fn the_english_ambiguous_list_does_not_read_a_portuguese_cue() {
        use super::unclear_words_from;
        // `GB` and `sin` are ambiguous in English; in Portuguese no list gives them a reading.
        let words: Vec<String> = ["GB", "sin", "coração"].iter().map(|s| s.to_string()).collect();
        let out = unclear_words_from(&words, &[], FrontEnd::Portuguese);
        assert!(out.is_empty());
    }

    #[test]
    fn a_number_or_a_sign_that_no_rule_reads_is_unclear() {
        use super::unclear_words_from;
        use crate::bindings::exports::aula::engine::engine::UnclearKind;
        let words = "(Ca2+), at 3:00 on 24/7. [x/y](/ks/) ipv4 UTF-8 10 - 3 is (n!).";
        let words: Vec<String> = words.split(' ').map(str::to_string).collect();
        let out = unclear_words_from(&words, &[], FrontEnd::British);
        let out: Vec<_> =
            out.iter().map(|u| (u.word.as_str(), u.kind, u.reading.as_deref().unwrap())).collect();
        assert_eq!(
            out,
            [
                ("Ca2+", UnclearKind::Unread, "Ca two"),
                ("3:00", UnclearKind::Ambiguous, "three o'clock"),
                ("24/7", UnclearKind::Unread, "twenty four seven"),
                ("-", UnclearKind::Unread, "-"),
                ("n!", UnclearKind::Unread, "n"),
            ]
        );
    }

    #[test]
    fn a_guess_is_of_the_written_word_that_has_it() {
        use super::unclear_words_from;
        use crate::bindings::exports::aula::engine::engine::{UnclearKind, UnclearWord};
        let list = |text: &str| text.split(' ').map(str::to_string).collect::<Vec<_>>();
        let guess = |word: &str, kind| UnclearWord { word: word.to_string(), kind, reading: None };
        let (unknown, unsure) = (UnclearKind::Unknown, UnclearKind::Unsure);
        let words = list("jars [js](/x/) “Node.js” vello’s (vello), run");
        // "js" is not in "jars", and not the word with given phonemes.
        let guesses = [
            guess("js", unknown),
            guess("vello's", unknown),
            guess("vello", unknown),
            guess("run", unsure),
        ];
        let out = unclear_words_from(&words, &guesses, FrontEnd::British);
        let out: Vec<_> = out.iter().map(|u| (u.word.as_str(), u.kind)).collect();
        assert_eq!(
            out,
            [("Node.js", unknown), ("vello", unknown), ("vello", unknown), ("run", unsure),]
        );
    }

    #[test]
    fn each_front_end_answers_its_own_rows() {
        use aula_script::narration::{ES_CHARS_PER_SECOND, PT_CHARS_PER_SECOND};
        // Each narration language has its front end, and English is British.
        assert!(matches!(
            FrontEnd::of(aula_site::catalog::NarrationLanguage::PtBr),
            FrontEnd::Portuguese
        ));
        assert!(matches!(
            FrontEnd::of(aula_site::catalog::NarrationLanguage::Es),
            FrontEnd::Spanish
        ));
        assert!(matches!(
            FrontEnd::of(aula_site::catalog::NarrationLanguage::En),
            FrontEnd::British
        ));
        // The estimate rate is measured for Portuguese and Spanish; British keeps the default rate.
        assert_eq!(FrontEnd::Portuguese.chars_per_second(), Some(PT_CHARS_PER_SECOND));
        assert_eq!(FrontEnd::Spanish.chars_per_second(), Some(ES_CHARS_PER_SECOND));
        assert_eq!(FrontEnd::British.chars_per_second(), None);
        // The plain text of a voice that reads text follows the front end's lexicon rules.
        assert_eq!(
            FrontEnd::Spanish.plain(&["en".to_string(), "ms".to_string()]),
            ["en".to_string(), "milisegundos".to_string()]
        );
    }

    #[test]
    fn a_plain_title_still_makes_a_script() {
        let script =
            narration_script(vec![part("Pipes")], vec![], vec![], pauses(), FrontEnd::British)
                .expect("a plain title must succeed");
        let cue = &script[0][0];
        assert_eq!(cue.text, "Pipes.");
        assert_eq!(cue.words, ["Pipes."]);
    }

    /// Each call takes its language: the text rules of two languages in one thread, with no call
    /// between them that sets a language, each read their own rules.
    #[test]
    fn the_text_rules_of_two_languages_take_the_language_of_each_call() {
        use super::estimate_narration;
        let script = |front_end| {
            narration_script(vec![part("Diez ms")], vec![], vec![], pauses(), front_end)
                .expect("a plain title makes a script")
        };
        let spanish = script(FrontEnd::Spanish);
        let english = script(FrontEnd::British);
        assert_eq!(spanish[0][0].plain, ["Diez", "milisegundos."]);
        assert_ne!(english[0][0].plain, spanish[0][0].plain);
        assert_eq!(script(FrontEnd::Spanish)[0][0].plain, spanish[0][0].plain);
        let frames = |front_end| estimate_narration(spanish[0].clone(), front_end).end_frame;
        let es = frames(FrontEnd::Spanish);
        assert_ne!(frames(FrontEnd::British), es);
        assert_eq!(frames(FrontEnd::Spanish), es);
    }
}
