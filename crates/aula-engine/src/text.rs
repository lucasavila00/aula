//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use std::cell::RefCell;

use aula_script::narration;
use aula_script::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Note};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, ItemClip, ItemKind, LexiconEntry, Narration, SayPart, ScriptCue, SpokenCue,
    TimelineEntry, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
fn texts(t: Vec<ChapterText>) -> Vec<aula_stage::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

use crate::lexicon::FrontEnd;
use crate::speech::{self, Readings};
use aula_voice_g2p::neural::{Doubt, NeuralG2p, Reading, clean};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;

impl FrontEnd {
    /// The phonemes of `text` as this front end reads it: its lexicon rules, then its G2P
    /// (the neural G2P, or eSpeak NG with no error). The one place the front
    /// ends' reading differs; callers ask the front end instead of branching on the language.
    pub(crate) fn phonemize_words(self, text: &str) -> Result<String, Diagnostic> {
        Ok(match self {
            FrontEnd::Portuguese => phonemize_pt_text(text),
            FrontEnd::Spanish => phonemize_es_text(text),
            FrontEnd::British => phonemize(&crate::lexicon::say(text, self))?,
        })
    }

    /// The phonemes of the word `word` alone, as [`FrontEnd::phonemize_words`] reads it after
    /// its lexicon rules are applied to the word (the reading an unknown word gets).
    pub(crate) fn alone(self, word: &str) -> Result<String, Diagnostic> {
        Ok(match self {
            FrontEnd::Portuguese => phonemize_pt_text(word),
            FrontEnd::Spanish => phonemize_es_text(word),
            FrontEnd::British => phonemize(&crate::lexicon::say(word, self))?,
        })
    }

    /// The words of `text` that the G2P guesses, each use, with its phonemes there. eSpeak NG gives
    /// none: it reads each word by its rules.
    pub(crate) fn guesses(self, text: &str) -> Result<Vec<UnclearWord>, Diagnostic> {
        if self != FrontEnd::British {
            return Ok(Vec::new());
        }
        let guesses = read_english(&crate::lexicon::say(text, self))?.guesses.into_iter();
        Ok(guesses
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
        let plain = self.plain(plain);
        match self {
            FrontEnd::Portuguese => crate::sentences::too_long_pt(words, &plain, &mut Espeak),
            FrontEnd::Spanish => crate::sentences::too_long_es(words, &plain, &mut Espeak),
            FrontEnd::British => crate::sentences::too_long(words, &plain),
        }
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

    /// The ambiguous-word reading of `word` in this front end's list, when it has one: the
    /// English list is English data, and no other front end has a list (#1462).
    pub(crate) fn ambiguous(self, word: &str, before: Option<&str>) -> Option<String> {
        match self {
            FrontEnd::British => crate::lexicon::ambiguous(word, before),
            _ => None,
        }
    }
}

/// `# title`, then each chapter's script with its chapter lines.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>) -> String {
    aula_stage::markdown::script(&title, &texts(t))
}

/// The text of a video as Markdown (the player's article view makes it).
pub(crate) fn video_markdown(title: String, t: Vec<ChapterText>, notice: Option<String>) -> String {
    aula_stage::markdown::video(&title, &texts(t), notice.as_deref())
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
                    // A title or a heading gets a period when it has no final mark.
                    let stop =
                        plain.last().is_some_and(|w| !aula_script::sentences::ends_sentence(w));
                    if let (true, Some(last)) = (line.text.ends_with('.') && stop, plain.last_mut())
                    {
                        last.push('.');
                    }
                    (line, plain, readers)
                })
                .map(|(line, plain, readers)| ScriptCue {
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
                    readers: readers.iter().map(crate::convert::readers_wit).collect(),
                    sentences: line.sentences.iter().map(|&i| i as u32).collect(),
                    sentence_pause: line.sentence_pause,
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

/// eSpeak NG: the component that engine-build.ts plugs into the engine.
struct Espeak;

impl aula_voice_g2p::Espeak for Espeak {
    fn text_to_phonemes_pt_br(&mut self, text: &str) -> String {
        crate::bindings::aula::espeak::espeak::text_to_phonemes_pt_br(
            text,
            aula_voice_g2p::espeak::PHONEME_MODE,
        )
    }

    fn text_to_phonemes_es_419(&mut self, text: &str) -> String {
        crate::bindings::aula::espeak::espeak::text_to_phonemes_es419(
            text,
            aula_voice_g2p::espeak::PHONEME_MODE,
        )
    }
}

thread_local! {
    /// The neural English G2P, once `load-g2p` has run: the host downloads its model file.
    static G2P: RefCell<Option<NeuralG2p>> = const { RefCell::new(None) };
}

/// The English G2P of a model file: the host downloads it and gives it here once. A symbol that a
/// reading cannot use ([`crate::lexicon::ENGLISH_SYMBOLS`]) is an error.
pub(crate) fn load_g2p(model: &[u8]) -> Result<(), Diagnostic> {
    let fail = |e: String| crate::convert::err_code(e, None, "g2p-load-error");
    let g2p = NeuralG2p::new(model).map_err(fail)?;
    let other: String =
        g2p.symbols().concat().replace(|c| crate::lexicon::ENGLISH_SYMBOLS.contains(c), "");
    if !other.is_empty() {
        return Err(fail(format!("the G2P model writes other symbols than the engine: {other:?}")));
    }
    G2P.with(|g| *g.borrow_mut() = Some(g2p));
    Ok(())
}

/// The parts of a token with the inline form `[word](/phonemes/)`: the marks before it,
/// its phonemes and the marks after it.
fn inline_parts(t: &str) -> Option<(&str, &str, &str)> {
    let open = t.find('[')?;
    let mid = t[open..].find("](/").map(|m| open + m)?;
    let start = mid + 3;
    let end = t[start..].find("/)").map(|e| start + e)?;
    Some((&t[..open], &t[start..end], &t[end + 2..]))
}

/// Kokoro's phonemes of `text` with no tagger: the spoken step of `front_end` first
/// (`lexicon::say`), then eSpeak NG through misaki's `EspeakG2P` (`g2p`). A word with an inline form (a `pronounce` word, or a
/// word of the project lexicon) keeps its phonemes: the marks around it go to eSpeak NG, its
/// phonemes go as they are.
fn phonemize_localized_text(
    text: &str,
    front_end: FrontEnd,
    g2p: fn(&str, &mut dyn aula_voice_g2p::Espeak) -> String,
) -> String {
    let text = crate::lexicon::say(text, front_end);
    let mut out: Vec<String> = Vec::new();
    let mut run: Vec<&str> = Vec::new();
    for t in aula_stage::words(&text) {
        let inline = aula_stage::has_inline_form(t).then(|| inline_parts(t)).flatten();
        match inline {
            Some((lead, phonemes, trail)) => {
                if !run.is_empty() {
                    out.push(g2p(&run.join(" "), &mut Espeak));
                    run.clear();
                }
                let mut said = String::new();
                for part in [
                    if lead.is_empty() { None } else { Some(g2p(lead, &mut Espeak)) },
                    if phonemes.is_empty() { None } else { Some(phonemes.to_string()) },
                    if trail.is_empty() { None } else { Some(g2p(trail, &mut Espeak)) },
                ]
                .into_iter()
                .flatten()
                {
                    let part = part.trim().to_string();
                    if !part.is_empty() {
                        if !said.is_empty() {
                            said.push(' ');
                        }
                        said.push_str(&part);
                    }
                }
                if !said.is_empty() {
                    out.push(said);
                }
            }
            None => run.push(t),
        }
    }
    if !run.is_empty() {
        out.push(g2p(&run.join(" "), &mut Espeak));
    }
    out.join(" ")
}

/// Kokoro's Portuguese phonemes of `text`: the Portuguese spoken step first (`lexicon::say`),
/// then eSpeak NG `pt-br` through misaki's `EspeakG2P`.
pub(crate) fn phonemize_pt_text(text: &str) -> String {
    phonemize_localized_text(text, FrontEnd::Portuguese, aula_voice_g2p::espeak::espeak_g2p)
}

/// Kokoro's Spanish phonemes of `text`: the Spanish spoken step first (`lexicon::say`), then
/// eSpeak NG `es-419` through misaki's `EspeakG2P`.
pub(crate) fn phonemize_es_text(text: &str) -> String {
    phonemize_localized_text(text, FrontEnd::Spanish, aula_voice_g2p::espeak::espeak_g2p_es)
}

/// The phonemes of English text as the neural G2P reads it. The `phonemize` export puts the spoken
/// step and aula's pronunciation lexicon (`lexicon::say`) before it.
pub(crate) fn phonemize(text: &str) -> Result<String, Diagnostic> {
    Ok(read_english(text)?.phonemes)
}

/// What the neural G2P reads for English text: its phonemes, and the words that it guesses.
/// A text with no letter and no digit has only its marks: the model can give a sound for it.
fn read_english(text: &str) -> Result<Reading, Diagnostic> {
    if !text.contains(char::is_alphanumeric) {
        let mut marks = clean(text);
        marks.retain(|c| crate::lexicon::ENGLISH_SYMBOLS.contains(c));
        return Ok(Reading { phonemes: marks, guesses: Vec::new() });
    }
    G2P.with(|g| {
        let mut borrowed = g.borrow_mut();
        let Some(g2p) = borrowed.as_mut() else {
            return Err(crate::convert::err_code(
                "the English G2P is not loaded: the host loads it when it first reads English text"
                    .to_string(),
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
/// - Ambiguous: the context decides its reading, and aula's lexicon gives it one reading
///   (`lexicon::ambiguous`, the English list). Its reading is in words.
/// - Unknown or unsure: the G2P guesses it, or a part of it ([`FrontEnd::guesses`]).
///
/// Every language takes this path. A localized language (pt-BR, es) has no ambiguous list and no
/// guesses, so the loop finds none. That missing data is named to the author by the check's missing-data note, not
/// by a silent empty list here alone.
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
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let word = crate::lexicon::middle(words[i]).to_string();
        let before = i.checked_sub(1).map(|j| words[j]);
        // The ambiguous list is English data: only the British front end has one (#1462).
        let ambiguous = front_end.ambiguous(words[i], before);
        if let Some(reading) = ambiguous {
            out.push(UnclearWord { word, kind: UnclearKind::Ambiguous, reading });
        } else if let Some(guess) = guessed[i] {
            let reading = if guess.word == clean(&word) {
                guess.reading.clone()
            } else {
                match alone.and_then(|alone| alone.get(i)) {
                    Some(alone) => alone.clone(),
                    None => front_end.alone(&word)?,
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
        sounds: s.sounds.map(samples),
        spoken: s.spoken.map(|n| n as usize),
    }
}

/// The WIT form of a spoken cue.
pub(crate) fn spoken_record(s: narration::Spoken) -> SpokenCue {
    let u = |x: Vec<i64>| x.into_iter().map(|v| v as u32).collect();
    SpokenCue {
        samples: s.samples as u32,
        words: s.words.map(u),
        sentences: s.sentences.map(u),
        sounds: s.sounds.map(u),
        spoken: s.spoken.map(|n| n as u32),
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
            part(" pipes.", None),
        ];
        let texts = title_texts(parts, &crate::lexicon::Project::default(), FrontEnd::British)
            .expect("a readable title reading must succeed");
        assert_eq!(texts.text, "The lead pipes.");
        assert_eq!(texts.spoken, "The [lead](/lˈɛd/) pipes.");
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
        assert!(FrontEnd::British.has_word_data());
        assert!(!FrontEnd::Portuguese.has_word_data());
        // The estimate rate is measured for Portuguese and Spanish; British keeps the default rate.
        assert_eq!(FrontEnd::Portuguese.chars_per_second(), Some(PT_CHARS_PER_SECOND));
        assert_eq!(FrontEnd::Spanish.chars_per_second(), Some(ES_CHARS_PER_SECOND));
        assert_eq!(FrontEnd::British.chars_per_second(), None);
        // The ambiguous list is English data, read by the British front end only.
        assert!(FrontEnd::British.ambiguous("GB", None).is_some());
        assert_eq!(FrontEnd::Portuguese.ambiguous("GB", None), None);
        assert_eq!(FrontEnd::Spanish.ambiguous("sin", None), None);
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
