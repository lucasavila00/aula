//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use std::cell::RefCell;
use std::collections::HashMap;

use aula_script::narration;
use aula_script::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Note, Readers};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, ItemClip, ItemKind, LexiconEntry, Narration, SavedCue, SayPart, SayReading, ScriptCue,
    SpokenCue, TimelineEntry, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
fn texts(t: Vec<ChapterText>) -> Vec<aula_stage::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

use crate::lexicon::FrontEnd;
use crate::speech::{self, Readings};
use aula_voice_g2p::neural::{Doubt, NeuralG2p, Reading, clean, has_words};
use aula_voice_g2p::spoken::{self, Sure};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;

impl FrontEnd {
    /// The phonemes of `text` as this front end reads it: its lexicon rules, then its neural
    /// G2P. Callers ask the front end instead of branching on the language.
    pub(crate) fn phonemize_words(self, text: &str) -> Result<String, Diagnostic> {
        Ok(read_neural(&crate::lexicon::say(text, self), self)?.phonemes)
    }

    /// The words of `text` that the G2P guesses, each use, with its phonemes there.
    pub(crate) fn guesses(self, text: &str) -> Result<Vec<UnclearWord>, Diagnostic> {
        let guesses = read_neural(&crate::lexicon::say(text, self), self)?.guesses;
        Ok(guesses
            .into_iter()
            .map(|g| UnclearWord {
                word: g.word,
                kind: match g.doubt {
                    Doubt::New => UnclearKind::Unknown,
                    Doubt::Unsure => UnclearKind::Unsure,
                },
                reading: g.phonemes,
            })
            .collect())
    }

    /// The text that a voice that reads text speaks for each word: the words of the spoken step
    /// of this front end's language (#1541).
    pub(crate) fn plain(self, words: &[String]) -> Vec<String> {
        crate::lexicon::plain(words, self)
    }

    /// Each sentence of `words` longer than the limit, counted in each word's `plain` text with
    /// the spoken step of this front end already said as words in it (the conversion is this
    /// front end's, as [`FrontEnd::plain`] gives it for a cue).
    pub(crate) fn too_long(
        self,
        words: &[&str],
        plain: &[String],
    ) -> Vec<crate::sentences::LongSentence> {
        crate::sentences::too_long(words, &self.plain(plain))
    }

    /// The characters a second of this front end's aula-voice estimate, when it has a measure of
    /// its own: Portuguese (`narration::PT_CHARS_PER_SECOND`) and Spanish
    /// (`narration::ES_CHARS_PER_SECOND`), each measured on the paragraphs of its fixture. None
    /// keeps the estimate's own rate (`narration::estimate`): British.
    pub(crate) fn chars_per_second(self) -> Option<f64> {
        match self {
            FrontEnd::Portuguese => Some(narration::PT_CHARS_PER_SECOND),
            FrontEnd::Spanish => Some(narration::ES_CHARS_PER_SECOND),
            _ => None,
        }
    }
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

/// The script cue of `line`, with its text `plain` and its `readers`.
fn script_cue(line: narration::Line, plain: Vec<String>, readers: Vec<Readers>) -> ScriptCue {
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
        readers,
        sentences: line.sentences.iter().map(|&i| i as u32).collect(),
        sentence_pause: line.sentence_pause,
    }
}

/// The texts of the title: its parts with the readings of `pronounce` and of the project
/// lexicon, as a `say` item has them. A part whose reading the narrator cannot read is the
/// error, never the part as written and never dropped: the script fails with it.
fn title_texts(
    parts: Vec<SayPart>,
    project: &crate::lexicon::Project,
    front_end: FrontEnd,
) -> Result<aula_stage::SayTexts, Diagnostic> {
    let mut all = Vec::new();
    for part in parts {
        all.extend(crate::lexicon::say_parts(vec![part], project, front_end)?);
    }
    Ok(aula_stage::say_texts(&all))
}

/// True when `spoken` has a sound of the narrator (`aula_voice_tts::tokens::is_sound`): without
/// one, the narrator has no sound to time or speak.
fn has_spoken_sound(spoken: &str, front_end: FrontEnd) -> bool {
    let Ok(phonemes) = front_end.phonemize_words(spoken) else {
        return false;
    };
    phonemes.chars().any(aula_voice_tts::tokens::is_sound)
}

/// The error of a sentence that is too long for a voice: `words` starts with the words of the
/// sentence as written, `length` is what it has and `limit` the most it can have.
fn sentence_too_long(words: &[&str], length: &str, limit: &str) -> aula_diagnostic::Diagnostic {
    let quote = words[..words.len().min(8)].join(" ");
    let more = if words.len() > 8 { "…" } else { "" };
    aula_diagnostic::Diagnostic::error(format!(
        "this sentence is too long to narrate: \"{quote}{more}\" has {length}; a sentence has at most {limit}"
    ))
    .code("sentence-too-long")
    .hint("write it as two sentences: a voice speaks each sentence in one piece")
}

/// The error of the sentence `words` (as written) with `count` phonemes: more than one call of the
/// model takes ([`MAX_CALL_PHONEMES`]).
pub(crate) fn too_many_phonemes(words: &[&str], count: usize) -> aula_diagnostic::Diagnostic {
    let limit = format!("{MAX_CALL_PHONEMES} phonemes");
    sentence_too_long(words, &format!("{count} phonemes"), &limit)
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
    let mut reader = Readings::new(Vec::new(), front_end);
    let mut out = Vec::new();
    for (k, &start) in line.sentences.iter().enumerate() {
        if long.iter().any(|l| l.start == start) {
            continue;
        }
        let end = line.sentences.get(k + 1).copied().unwrap_or(words.len());
        match speech::too_many_phonemes(&mut reader, &line.words[start..end]) {
            Ok(None) => {}
            Ok(Some(count)) => out.push(diagnostic(
                &too_many_phonemes(&words[start..end], count).at_opt(place(start).cloned()),
            )),
            Err(e) => out.push(e),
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
/// [`crate::sentences::SENTENCE_WORDS`] (#934): a voice that reads text speaks one sentence in each
/// call, and aula never cuts inside a sentence. `written` is the text as written and `plain` the
/// text of each of its words for such a voice; `place` is where the sentence is (its say).
fn sentence_limits<'a>(
    written: &str,
    plain: &[String],
    place: impl Fn(usize) -> Option<&'a aula_stage::Place>,
    front_end: FrontEnd,
) -> Vec<aula_diagnostic::Diagnostic> {
    let words = aula_stage::words(written);
    let limit = crate::sentences::SENTENCE_WORDS;
    let long = front_end.too_long(&words, plain);
    long.into_iter()
        .map(|crate::sentences::LongSentence { start, count, multi }| {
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
    let project = crate::lexicon::project(lexicon, front_end).0;
    let mut out = Vec::new();
    let mut all = Vec::new();
    for part in parts {
        match crate::lexicon::say_parts(vec![part], &project, front_end) {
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
    let project = crate::lexicon::project(lexicon, front_end).0;
    let title = title_texts(title, &project, front_end)?;
    let t = texts(t);
    // The text for a voice that reads text, in the order of the cues: the title, then the
    // heading and the paragraphs of each chapter.
    // The readers with a reading for each word, in the same order.
    let mut plain = vec![vec![(title.plain.clone(), title.readers.clone())]];
    for c in &t {
        let mut cues = vec![(c.heading_plain.clone(), c.heading_readers.clone())];
        cues.extend(c.paragraphs.iter().map(|p| (p.plain_words(), p.readers())));
        plain.push(cues);
    }
    Ok(narration::script(&title.text, &title.spoken, &t, pauses)
        .into_iter()
        .zip(plain)
        .map(|(chapter, plain)| {
            chapter
                .into_iter()
                .zip(plain)
                .map(|(line, (plain, readers))| {
                    let mut plain = front_end.plain(&plain);
                    // A title or a heading gets a period when it has no final mark. The last word can have no text.
                    let last = plain.iter_mut().rfind(|w| !w.is_empty());
                    if let Some(last) = last.filter(|w| {
                        line.text.ends_with('.') && !aula_script::sentences::ends_sentence(w)
                    }) {
                        last.push('.');
                    }
                    (line, plain, readers)
                })
                .map(|(line, plain, readers)| {
                    script_cue(
                        line,
                        plain,
                        readers.iter().map(crate::convert::readers_wit).collect(),
                    )
                })
                .collect()
        })
        .collect())
}

/// The cues of the saved script `chapters` of a video with the pauses `pauses`. A saved cue has no place and no
/// readers: only the commands of the author use them.
pub(crate) fn saved_script(
    chapters: Vec<Vec<SavedCue>>,
    pauses: narration::Pauses,
) -> Vec<Vec<ScriptCue>> {
    let mut plain = Vec::new();
    let mut lines: Vec<Vec<narration::Line>> = chapters
        .into_iter()
        .map(|chapter| {
            let cue = |SavedCue { kind, text, words, plain: said, sentences }| {
                plain.push(said);
                line(ScriptCue {
                    text,
                    words,
                    kind,
                    place: None,
                    pause: 0.0,
                    plain: Vec::new(),
                    readers: Vec::new(),
                    sentences,
                    sentence_pause: 0.0,
                })
            };
            chapter.into_iter().map(cue).collect()
        })
        .collect();
    narration::pace(&mut lines, pauses);
    let mut plain = plain.into_iter();
    lines
        .into_iter()
        .map(|chapter| {
            let cue = |line| script_cue(line, plain.next().unwrap_or_default(), Vec::new());
            chapter.into_iter().map(cue).collect()
        })
        .collect()
}

/// `aula tokens <chapter>`: what the voices of `aula` read for each `say` of `cues`, the cues of one
/// chapter, or of its cue `only`. `text` is the text of the chapter (none for the title card, whose
/// title is at `title`). Each sentence has the phonemes of its speech ([`speech::speak`]), so a
/// `say` that starts no sentence is in the reading of the `say` where its sentence starts.
pub(crate) fn chapter_readings(
    title: aula_stage::Place,
    cues: Vec<ScriptCue>,
    text: Option<ChapterText>,
    only: Option<usize>,
    front_end: FrontEnd,
) -> Result<Vec<SayReading>, Diagnostic> {
    let text = text.map(chapter_text);
    let mut reader = Readings::new(Vec::new(), front_end);
    let mut out: Vec<SayReading> = Vec::new();
    for (i, cue) in cues.iter().enumerate().filter(|(i, _)| only.is_none_or(|k| k == *i)) {
        let words = aula_stage::words(&cue.text);
        // Cue 0 is the heading, or the title.
        let paragraph = text.as_ref().zip(i.checked_sub(1)).and_then(|(t, k)| t.paragraphs.get(k));
        let place = |word| match paragraph {
            Some(p) => say_of(p, word),
            None => text.as_ref().and_then(|t| t.place.as_ref()),
        };
        let ranges = aula_script::sentences::sentence_ranges(&cue.sentences, words.len())
            .map_err(|message| crate::convert::err_code(message, None, "speech-sentences"))?;
        let mut before = None;
        for (first, end) in ranges {
            let written = words[first..end].join(" ");
            let phonemes = speech::sentence_phonemes(&mut reader, &cue.words[first..end])?;
            let at = place(first).unwrap_or(&title);
            match out.last_mut().filter(|_| before == Some(at)) {
                Some(same) => {
                    same.text = format!("{} {written}", same.text);
                    same.phonemes = format!("{} {phonemes}", same.phonemes);
                }
                None => {
                    let place = crate::convert::location(at);
                    out.push(SayReading { place, text: written, phonemes });
                }
            }
            before = Some(at);
        }
    }
    Ok(out)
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

thread_local! {
    /// The neural G2P of each language whose `load-g2p` has run: the host downloads its model file.
    static G2P: RefCell<HashMap<FrontEnd, NeuralG2p>> = RefCell::new(HashMap::new());
}

/// The neural G2P of `front_end` from its model file: the host downloads it and gives it here once.
/// A symbol that a reading cannot use ([`FrontEnd::symbols`]) is an error.
pub(crate) fn load_g2p(front_end: FrontEnd, model: &[u8]) -> Result<(), Diagnostic> {
    let fail = |e: String| crate::convert::err_code(e, None, "g2p-load-error");
    let symbols = front_end.symbols();
    let g2p = NeuralG2p::new(front_end.language(), model).map_err(fail)?;
    let other: String = g2p.symbols().iter().map(|s| symbols.other(s)).collect();
    if !other.is_empty() {
        return Err(fail(format!("the G2P model writes other symbols than the engine: {other:?}")));
    }
    G2P.with(|g| g.borrow_mut().insert(front_end, g2p));
    Ok(())
}

/// What the neural G2P of `front_end` reads for `text`: its phonemes, and the words that
/// it guesses. A text with no letter and no digit has only its marks: the model can give a sound for it.
fn read_neural(text: &str, front_end: FrontEnd) -> Result<Reading, Diagnostic> {
    if !has_words(text) {
        let mut marks = clean(text);
        marks.retain(|c| front_end.symbols().has(c));
        return Ok(Reading { phonemes: marks, guesses: Vec::new() });
    }
    G2P.with(|g| {
        let mut borrowed = g.borrow_mut();
        let Some(g2p) = borrowed.get_mut(&front_end) else {
            return Err(crate::convert::err_code(
                format!(
                    "the {:?} G2P is not loaded: the host loads it when it first reads text of the language",
                    front_end.language()
                ),
                None,
                "g2p-not-loaded",
            ));
        };
        g2p.read(text).map_err(|e| crate::convert::err_code(e, None, "g2p-read-error"))
    })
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
/// - Unknown or unsure: the G2P guesses it, or a part of it ([`FrontEnd::guesses`]).
///
/// Every language takes this path.
pub(crate) fn unclear_words(
    given: &[String],
    front_end: FrontEnd,
) -> Result<Vec<UnclearWord>, Diagnostic> {
    unclear_words_from(given, &front_end.guesses(&given.join(" "))?, None, front_end)
}

/// Like [`unclear_words`], but the caller gives the words that the G2P guesses in the spoken cue and,
/// when given, the alone-phonemes of each word (same order as `given`). A guess that is a whole
/// written word has its phonemes in the cue. A written word with a guess in it (`Node.js`) has the
/// phonemes of the word alone: from `alone`, else from a G2P pass of `front_end`.
pub(crate) fn unclear_words_from(
    given: &[String],
    guesses: &[UnclearWord],
    alone: Option<&[String]>,
    front_end: FrontEnd,
) -> Result<Vec<UnclearWord>, Diagnostic> {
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
    let read = crate::lexicon::read(&words, front_end);
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let mut word = crate::lexicon::middle(words[i], front_end).to_string();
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
        if let Some(reading) = list.and_then(crate::lexicon::ambiguous) {
            out.push(UnclearWord {
                word,
                kind: UnclearKind::Ambiguous,
                reading: reading.to_string(),
            });
        } else if let Some(kind) = kind {
            let reading = spoken::marks(&said.words).1.to_string();
            out.push(UnclearWord { word, kind, reading });
        } else if let Some(guess) = guessed[i] {
            let reading = if guess.word == clean(&word) {
                guess.reading.clone()
            } else {
                match alone.and_then(|alone| alone.get(i)) {
                    Some(alone) => alone.clone(),
                    None => front_end.phonemize_words(&word)?,
                }
            };
            let sound = aula_voice_tts::tokens::is_sound;
            let reading = reading.trim_matches(|c| !sound(c) && !"ˈˌ".contains(c)).to_string();
            out.push(UnclearWord { word, kind: guess.kind, reading });
        }
    }
    Ok(out)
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
    use super::{narration_script, title_texts};
    use crate::bindings::exports::aula::engine::engine::{SayPart, WordReading};
    use crate::lexicon::FrontEnd;
    use aula_script::narration::Pauses;

    fn part(text: &str, reading: Option<WordReading>) -> SayPart {
        SayPart { text: text.to_string(), reading }
    }

    fn pauses() -> Pauses {
        Pauses { paragraphs: 2.0, sentences: 1.0 }
    }

    #[test]
    fn a_title_with_a_reading_keeps_each_part() {
        let parts = vec![
            part("The ", None),
            part(
                "lead",
                Some(WordReading {
                    say: Some("led".to_string()),
                    phonemes: Some("lˈɛd".to_string()),
                }),
            ),
            part(" pipes ", None),
            // "ã" in one character has the two symbols of the model.
            part("vin", Some(WordReading { say: None, phonemes: Some("v\u{e3}".to_string()) })),
        ];
        let texts = title_texts(parts, &crate::lexicon::Project::default(), FrontEnd::British)
            .expect("a readable title reading must succeed");
        assert_eq!(texts.text, "The lead pipes vin");
        assert_eq!(texts.spoken, "The [lead](/lˈɛd/) pipes [vin](/va\u{303}/)");
    }

    #[test]
    fn the_english_ambiguous_list_does_not_read_a_portuguese_cue() {
        use super::unclear_words_from;
        // `GB` and `sin` are ambiguous in English; in Portuguese no list gives them a reading.
        let words: Vec<String> = ["GB", "sin", "coração"].iter().map(|s| s.to_string()).collect();
        let out = unclear_words_from(&words, &[], None, FrontEnd::Portuguese);
        assert!(out.expect("the pt-BR cue reads").is_empty());
    }

    #[test]
    fn a_number_or_a_sign_that_no_rule_reads_is_unclear() {
        use super::unclear_words_from;
        use crate::bindings::exports::aula::engine::engine::UnclearKind;
        let words = "(Ca2+), at 3:00 on 24/7. [x/y](/ks/) ipv4 UTF-8 10 - 3 is (n!).";
        let words: Vec<String> = words.split(' ').map(str::to_string).collect();
        let out = unclear_words_from(&words, &[], None, FrontEnd::British).expect("the cue reads");
        let out: Vec<_> =
            out.iter().map(|u| (u.word.as_str(), u.kind, u.reading.as_str())).collect();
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
        let guess = |word: &str, kind, reading: &str| UnclearWord {
            word: word.to_string(),
            kind,
            reading: reading.to_string(),
        };
        let (unknown, unsure) = (UnclearKind::Unknown, UnclearKind::Unsure);
        let words = list("jars [js](/x/) “Node.js” vello’s (vello), run");
        let alone = list("ʤˈɑːz x nˈəʊd. vˈɛləʊz vˈɛləʊ. ɹˈʌn");
        // "js" is not in "jars", and not the word with given phonemes.
        let guesses = [
            guess("js", unknown, "s"),
            guess("vello's", unknown, "vz"),
            guess("vello", unknown, "vl"),
            guess("run", unsure, "ɹˈn"),
        ];
        let out = unclear_words_from(&words, &guesses, Some(&alone), FrontEnd::British).unwrap();
        let out: Vec<_> =
            out.iter().map(|u| (u.word.as_str(), u.kind, u.reading.as_str())).collect();
        assert_eq!(
            out,
            [
                ("Node.js", unknown, "nˈəʊd"),
                ("vello", unknown, "vˈɛləʊz"),
                ("vello", unknown, "vl"),
                ("run", unsure, "ɹˈn"),
            ]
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
        let script = narration_script(
            vec![part("Pipes", None)],
            vec![],
            vec![],
            pauses(),
            FrontEnd::British,
        )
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
            narration_script(vec![part("Diez ms", None)], vec![], vec![], pauses(), front_end)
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
