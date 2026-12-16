//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use std::cell::RefCell;

use aula_script::narration;
use aula_script::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic, Note};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, ItemClip, ItemKind, LexiconEntry, Narration, PacedSpeech, SayPart, ScriptCue,
    SentenceSound, SpokenCue, TimelineEntry, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
fn texts(t: Vec<ChapterText>) -> Vec<aula_stage::ChapterText> {
    t.into_iter().map(chapter_text).collect()
}

thread_local! {
    /// The language of the narration now (`"en-GB"`, `"pt-BR"` or `"es"`), set by the host with
    /// `set-narration-language` before the text rules of a project, as `set-ink` does. The rules
    /// that read a `say` follow it: the lexicon of the language, the plain text of a text voice,
    /// the word count of a sentence and the estimate's rate. Empty is English.
    static LANGUAGE: RefCell<String> = const { RefCell::new(String::new()) };
}

/// Sets the language of the narration (`set-narration-language` of the WIT).
pub(crate) fn set_language(language: &str) {
    LANGUAGE.with(|l| *l.borrow_mut() = language.to_string());
}

/// The front end of the language of the narration now.
pub(crate) fn front_end() -> crate::lexicon::FrontEnd {
    use crate::lexicon::FrontEnd;
    LANGUAGE.with(|l| match l.borrow().as_str() {
        "pt-BR" => FrontEnd::Portuguese,
        "es" => FrontEnd::Spanish,
        _ => FrontEnd::British,
    })
}

impl crate::lexicon::FrontEnd {
    /// The phonemes of `text` as this front end reads it: its lexicon rules, then its G2P
    /// (the British tagger, or eSpeak NG with no tagger and no error). The one place the front
    /// ends' reading differs; callers ask the front end instead of branching on the language.
    pub(crate) fn phonemize_words(self, text: &str) -> Result<String, Diagnostic> {
        use crate::lexicon::FrontEnd;
        Ok(match self {
            FrontEnd::Portuguese => phonemize_pt_text(text),
            FrontEnd::Spanish => phonemize_es_text(text),
            FrontEnd::British => phonemize(&crate::lexicon::say(text, self))?,
        })
    }

    /// The phonemes of the word `word` alone, as [`FrontEnd::phonemize_words`] reads it after
    /// its lexicon rules are applied to the word (the reading an unknown word gets).
    pub(crate) fn alone(self, word: &str) -> Result<String, Diagnostic> {
        use crate::lexicon::FrontEnd;
        Ok(match self {
            FrontEnd::Portuguese => phonemize_pt_text(word),
            FrontEnd::Spanish => phonemize_es_text(word),
            FrontEnd::British => phonemize(&crate::lexicon::say(word, self))?,
        })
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
        use crate::lexicon::FrontEnd;
        let plain = self.plain(plain);
        match self {
            FrontEnd::Portuguese => crate::sentences::too_long_pt(words, &plain, &mut Espeak),
            FrontEnd::Spanish => crate::sentences::too_long_es(words, &plain, &mut Espeak),
            FrontEnd::British => crate::sentences::too_long(words, &plain),
        }
    }

    /// The characters a second of this front end's aula-voice estimate, when it has a measure of
    /// its own: Portuguese (`PT_CHARS_PER_SECOND`) and Spanish (`ES_CHARS_PER_SECOND`), each
    /// measured on the paragraphs of its fixture. None keeps the estimate's own rate
    /// (`narration::estimate`): British.
    pub(crate) fn chars_per_second(self) -> Option<f64> {
        use crate::lexicon::FrontEnd;
        match self {
            FrontEnd::Portuguese => Some(PT_CHARS_PER_SECOND),
            FrontEnd::Spanish => Some(ES_CHARS_PER_SECOND),
            _ => None,
        }
    }

    /// True when this front end reads with the English tagger, whose workspace bounds a text
    /// (`aula_voice_g2p::MAX_TOKENS`): eSpeak NG has no such limit.
    pub(crate) fn has_tagger_limit(self) -> bool {
        matches!(self, crate::lexicon::FrontEnd::British)
    }

    /// The ambiguous-word reading of `word` in this front end's list, when it has one: the
    /// English list is English data, and no other front end has a list (#1462).
    pub(crate) fn ambiguous(self, word: &str, before: Option<&str>) -> Option<String> {
        match self {
            crate::lexicon::FrontEnd::British => crate::lexicon::ambiguous(word, before),
            _ => None,
        }
    }

    /// The grammar of each word of `words` for the line break of a caption
    /// (`caption::break_lines`): the British front end tags the words with the tagger of
    /// `initG2p`, the Portuguese and the Spanish ones with their tagger of `load-tagger`.
    pub(crate) fn caption_grammar(
        self,
        words: &[&str],
    ) -> Result<Option<Vec<crate::caption::Grammar>>, Diagnostic> {
        match self {
            crate::lexicon::FrontEnd::British => {
                let tags = with_g2p(|g2p| g2p.word_tags(words))?.map_err(|e| {
                    crate::convert::err_code(
                        format!("the tagger cannot read a caption: {}", e.0),
                        None,
                        "misaki-read-error",
                    )
                })?;
                Ok(Some(tags.iter().map(|t| crate::caption::english(t)).collect()))
            }
            crate::lexicon::FrontEnd::Portuguese => {
                let tags = word_tags(PosLanguage::Portuguese, words)?;
                Ok(Some(
                    words
                        .iter()
                        .zip(tags)
                        .map(|(w, (t, l))| crate::caption::portuguese(w, t, l))
                        .collect(),
                ))
            }
            crate::lexicon::FrontEnd::Spanish => {
                let tags = word_tags(PosLanguage::Spanish, words)?;
                Ok(Some(
                    words
                        .iter()
                        .zip(tags)
                        .map(|(w, (t, l))| crate::caption::spanish(w, t, l))
                        .collect(),
                ))
            }
        }
    }

    /// True when this front end's G2P pass names the texts that went to eSpeak NG (a dictionary
    /// miss): the British pass does; a localized pipe (pt-BR, es) has no dictionary in it.
    pub(crate) fn has_dictionary_misses(self) -> bool {
        matches!(self, crate::lexicon::FrontEnd::British)
    }
}

/// `# title`, then each chapter's script with its chapter lines.
pub(crate) fn script_markdown(title: String, t: Vec<ChapterText>) -> String {
    let mut parts = vec![format!("# {title}\n")];
    parts.extend(texts(t).iter().map(|t| t.markdown()));
    parts.join("\n")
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
) -> Result<aula_stage::SayTexts, Diagnostic> {
    let mut all = Vec::new();
    for part in parts {
        all.extend(crate::lexicon::say_parts(vec![part], project)?);
    }
    Ok(aula_stage::say_texts(&all))
}

/// True when `spoken` has a sound in Kokoro's token table (`timesOfWords`'s `isSound`): without
/// one, the narrator has no sound to time or speak. The pad `$` is not a sound; the other
/// symbols come from `aula_stage::PHONEMES` (from `vocab.ts`). A text over the narration limit
/// counts as spoken: its own error (`limit-narration-text`) says what is wrong.
fn has_spoken_sound(spoken: &str) -> bool {
    if tokens_over_limit(spoken).is_some() {
        return true;
    }
    let Ok(phonemes) = front_end().phonemize_words(spoken) else {
        return false;
    };
    phonemes.chars().any(|c| {
        c != 'ˈ' && c != 'ˌ' && (c.is_alphabetic() || c == 'ː') && aula_stage::PHONEMES.contains(c)
    })
}

/// The error of a narration text that is longer than the tagger reads at one time
/// ([`aula_voice_g2p::MAX_TOKENS`] tokens: words and marks). The work space of the tagger is sized
/// once, at load, so a longer text is an error at its place, not a trap in the narrator. `what`
/// names the text ("paragraph", "heading", "title"); `written` is the text as written, and
/// `spoken` the text that the narrator reads. None when the text fits, or when the G2P data is
/// not loaded (the narrator then loads it, and its own error stops a text that does not fit).
pub(crate) fn narration_limit(
    what: &str,
    written: &str,
    spoken: &str,
    place: Option<&aula_stage::Place>,
    hint: &str,
) -> Option<aula_diagnostic::Diagnostic> {
    let limit = aula_voice_g2p::MAX_TOKENS;
    let tokens = tokens_over_limit(spoken)?;
    let words = aula_stage::words(written);
    let start = words.iter().take(8).copied().collect::<Vec<_>>().join(" ");
    let quote = if words.len() > 8 { format!("{start}…") } else { start };
    let grouped = aula_mobject::limits::grouped;
    let mut d = aula_diagnostic::Diagnostic::error(format!(
        "this {what} is too long to narrate: \"{quote}\" has {} words and {} tokens (words and marks); the narrator reads at most {} tokens at one time",
        grouped(words.len()),
        grouped(tokens),
        grouped(limit)
    ))
    .code("limit-narration-text")
    .hint(hint);
    if let Some(place) = place {
        d = d.at(place.clone());
    }
    Some(d)
}

/// The number of tagger tokens of the spoken text `spoken`, when it is more than
/// [`aula_voice_g2p::MAX_TOKENS`]. None when it fits, or when the G2P data is not loaded.
fn tokens_over_limit(spoken: &str) -> Option<usize> {
    // The limit is the English tagger's workspace (`aula_voice_g2p::MAX_TOKENS`): eSpeak NG has no
    // such limit, so a pt-BR or an es text has no tagger limit.
    if !front_end().has_tagger_limit() {
        return None;
    }
    let spoken = crate::lexicon::say(spoken, crate::lexicon::FrontEnd::British);
    let tokens = with_g2p(|g2p| g2p.token_count(&spoken)).ok()?.ok()?;
    (tokens > aula_voice_g2p::MAX_TOKENS).then_some(tokens)
}

/// The error of each sentence of a narration text that is longer than
/// [`crate::sentences::CHUNK_WORDS`] (#934): a voice that reads text speaks one sentence in each
/// call, and aula never cuts inside a sentence. `written` is the text as written and `plain` the
/// text of each of its words for such a voice; `place` is where the sentence is (its say).
fn sentence_limits<'a>(
    written: &str,
    plain: &[String],
    place: impl Fn(usize) -> Option<&'a aula_stage::Place>,
) -> Vec<aula_diagnostic::Diagnostic> {
    let words = aula_stage::words(written);
    let limit = crate::sentences::CHUNK_WORDS;
    let long = front_end().too_long(&words, plain);
    long.into_iter()
        .map(|crate::sentences::LongSentence { start, count, multi }| {
            let quote: Vec<&str> = words[start..].iter().take(8).copied().collect();
            let more = if words.len() - start > 8 { "…" } else { "" };
            let multi: Vec<String> = multi
                .iter()
                .map(|&(i, n)| {
                    let word = words[i].trim_matches(|c: char| !c.is_alphanumeric());
                    format!("\"{word}\" is {n}")
                })
                .collect();
            let multi =
                if multi.is_empty() { String::new() } else { format!(" ({})", multi.join(", ")) };
            let mut d = aula_diagnostic::Diagnostic::error(format!(
                "this sentence is too long to narrate: \"{}{more}\" has {count} spoken words{multi}; a sentence has at most {limit} spoken words",
                quote.join(" ")
            ))
            .code("sentence-too-long")
            .hint("split the sentence into shorter ones: a voice speaks each sentence in one piece");
            if let Some(place) = place(start) {
                d = d.at(place.clone());
            }
            d
        })
        .collect()
}

/// The narration limit of each text of chapter text `t`: its heading and its paragraphs.
pub(crate) fn narration_limits(t: &aula_stage::ChapterText) -> Vec<aula_diagnostic::Diagnostic> {
    let mut out = Vec::new();
    out.extend(narration_limit(
        "heading",
        &t.heading,
        &t.heading_spoken,
        t.place.as_ref(),
        "make the heading shorter",
    ));
    if out.is_empty() {
        out.extend(sentence_limits(&t.heading, &t.heading_plain, |_| t.place.as_ref()));
    }
    for p in &t.paragraphs {
        let say_of = |word: usize| {
            let index = (1..=p.says.len()).find(|&k| p.first_word(k) > word).map_or(0, |k| k - 1);
            p.says.get(index).map(|s| &s.place).or(p.place.as_ref())
        };
        let sentences = || sentence_limits(&p.text(), &p.plain_words(), say_of);
        let Some(mut d) = narration_limit(
            "paragraph",
            &p.text(),
            &p.spoken_words().join(" "),
            p.place.as_ref(),
            "split this paragraph into shorter ones: each paragraph is one narration cue",
        ) else {
            out.extend(sentences());
            continue;
        };
        let longest = p.says.iter().max_by_key(|s| aula_stage::words(&s.text).len());
        if let (true, Some(say)) = (p.says.len() > 1, longest) {
            d = d.related("its longest say", say.place.clone());
        }
        out.push(d);
    }
    out
}

/// The problems of the title, at `place`: an empty title, a title with no spoken words, and the
/// problems of its `pronounce` words.
pub(crate) fn check_title(place: aula_stage::Place, parts: Vec<SayPart>) -> Vec<Diagnostic> {
    let mut out = Vec::new();
    let mut all = Vec::new();
    for part in parts {
        match crate::lexicon::say_parts(vec![part], &crate::lexicon::Project::default()) {
            Ok(p) => all.extend(p),
            Err(d) => {
                let code = d.code.unwrap_or_else(|| "pronounce-error".to_string());
                out.push(
                    aula_diagnostic::Diagnostic::error(d.message).code(code).at(place.clone()),
                );
            }
        }
    }
    let texts = aula_stage::say_texts(&all);
    for (code, message, hint) in texts.problems {
        out.push(
            aula_diagnostic::Diagnostic::error(message).code(code).at(place.clone()).hint(hint),
        );
    }
    if out.is_empty()
        && let Some(d) = narration_limit(
            "title",
            &texts.text,
            &texts.spoken,
            Some(&place),
            "make the title shorter",
        )
    {
        out.push(d);
    } else if let Some(d) = out
        .is_empty()
        .then(|| sentence_limits(&texts.text, &texts.plain, |_| Some(&place)))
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
    } else if out.is_empty() && !has_spoken_sound(&texts.spoken) {
        out.push(
            aula_diagnostic::Diagnostic::error(format!(
                "AulaVideo: title {:?} has no spoken words",
                texts.text
            ))
            .code("title-no-spoken")
            .at(place.clone())
            .hint("give the title words that the narrator can say"),
        );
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
) -> Result<Vec<Vec<ScriptCue>>, Diagnostic> {
    let project = crate::lexicon::project(lexicon).0;
    let title = title_texts(title, &project)?;
    let t = texts(t);
    // The text for a voice that reads text, in the order of the cues: the title, then the
    // heading and the paragraphs of each chapter.
    // The providers with a reading for each word, in the same order.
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
                    let mut plain = front_end().plain(&plain);
                    // A title or a heading gets a period when it has no final mark.
                    let stop = plain.last().is_some_and(|w| !w.ends_with(['.', '!', '?']));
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
                    readers: readers.iter().map(crate::convert::providers).collect(),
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

pub(crate) fn check(t: ChapterText) -> Vec<Diagnostic> {
    let t = chapter_text(t);
    let mut out = Vec::new();
    if !t.heading.trim().is_empty() && !has_spoken_sound(&t.heading_spoken) {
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
        if !p.says.is_empty() && !spoken.trim().is_empty() && !has_spoken_sound(&spoken) {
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
    out.iter().map(diagnostic).collect()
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

/// Characters a second of the pt-BR aula-voice on the paragraphs of `fixtures/language-pt-br/`
/// (#1429): 637 characters over 40.58 s of sound (46.68 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured with the pinned narrator's clock on those
/// paragraphs, with no pause between sentences and no margins (the same measure as the English
/// rate, `packages/dev-scripts/test/estimate-rate.test.ts`).
const PT_CHARS_PER_SECOND: f64 = 15.7;

/// Characters a second of the Spanish aula-voice on the paragraphs of `fixtures/language-es/`
/// (#1418): 670 characters over 42.89 s of sound (48.99 s measured, less 4 s of pauses between
/// sentences and 2.1 s of margins), measured the same way as `PT_CHARS_PER_SECOND`.
const ES_CHARS_PER_SECOND: f64 = 15.6;

pub(crate) fn estimate_narration(cues: Vec<ScriptCue>) -> Narration {
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let estimated = match front_end().chars_per_second() {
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
    fn text_to_phonemes(&mut self, text: &str) -> String {
        crate::bindings::aula::espeak::espeak::text_to_phonemes(
            text,
            aula_voice_g2p::espeak::PHONEME_MODE,
        )
    }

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
    /// misaki's G2P, once `load-g2p-data` has run: the host downloads the data files (#600) and
    /// the engine builds the G2P from them.
    static G2P: RefCell<Option<aula_voice_g2p::G2p>> = const { RefCell::new(None) };
}

/// Runs `f` with misaki's G2P: an error when `load-g2p-data` has not run yet, telling the
/// host to call `initG2p()` of `@beff/aula/run` first.
fn with_g2p<T>(f: impl FnOnce(&aula_voice_g2p::G2p) -> T) -> Result<T, Diagnostic> {
    G2P.with(|g| {
        let borrowed = g.borrow();
        let Some(g2p) = borrowed.as_ref() else {
            return Err(crate::convert::err_code(
                "the G2P data is not loaded: the host gives it with initG2p() of \"@beff/aula/run\" first".to_string(),
                None,
                "g2p-not-loaded",
            ));
        };
        Ok(f(g2p))
    })
}

/// The G2P's data: the host downloads the data files and gives them here once (#600). The
/// buffers are leaked into `&'static [u8]`, which `from_static_parts` borrows for the life of
/// the G2P.
pub(crate) fn load_g2p_data(
    gold: Vec<u8>,
    silver: Vec<u8>,
    spacy: Vec<u8>,
    tagger: Vec<u8>,
    symbols: Vec<u8>,
) -> Result<(), Diagnostic> {
    let g2p = aula_voice_g2p::G2p::from_static_parts(
        Box::leak(gold.into_boxed_slice()),
        Box::leak(silver.into_boxed_slice()),
        Box::leak(spacy.into_boxed_slice()),
        Box::leak(tagger.into_boxed_slice()),
        Box::leak(symbols.into_boxed_slice()),
    )
    .map_err(|e| crate::convert::err_code(e, None, "g2p-load-error"))?;
    G2P.with(|g| *g.borrow_mut() = Some(g2p));
    Ok(())
}

thread_local! {
    /// The part-of-speech taggers that `load-tagger` has given: the host gives the tagger of a
    /// language when the engine first needs its tags.
    static TAGGERS: RefCell<Vec<(PosLanguage, aula_voice_g2p::PosTagger)>> = const { RefCell::new(Vec::new()) };
}

use aula_voice_g2p::PosLanguage;

/// The language of a tagger of the narration tag `language` (`"pt-BR"` or `"es"`); another tag
/// is an error.
fn tagger_language(language: &str) -> Result<PosLanguage, Diagnostic> {
    PosLanguage::from_tag(language).ok_or_else(|| {
        crate::convert::err_code(
            format!(
                "no part-of-speech tagger for the language \"{language}\": pt-BR and es have one"
            ),
            None,
            "tagger-language-error",
        )
    })
}

/// The data of the tagger of `language` (`load-tagger` of the WIT): the host gives it once, when
/// the engine first needs its tags. A language that is not the narration language (the root's
/// `aula.json`) is an error: each tagger loads only for its own language. The buffers are leaked into `&'static [u8]`, as for
/// [`load_g2p_data`].
pub(crate) fn load_tagger(
    language: &str,
    spacy: Vec<u8>,
    tagger: Vec<u8>,
    labels: Vec<u8>,
    symbols: Vec<u8>,
) -> Result<(), Diagnostic> {
    let narration = LANGUAGE.with(|l| l.borrow().clone());
    if narration != language {
        return Err(crate::convert::err_code(
            format!(
                "the {language} tagger loads only for a root whose aula.json language is \"{language}\"; the narration language is \"{narration}\""
            ),
            None,
            "tagger-language-error",
        ));
    }
    let language = tagger_language(language)?;
    let code = format!("tagger-{}-load-error", language.code());
    let fail = |e: String| crate::convert::err_code(e, None, &code);
    let labels = String::from_utf8(labels).map_err(|e| fail(format!("tagger labels: {e}")))?;
    let tagger = aula_voice_g2p::PosTagger::from_static_parts(
        Box::leak(spacy.into_boxed_slice()),
        Box::leak(tagger.into_boxed_slice()),
        Box::leak(labels.into_boxed_str()),
        Box::leak(symbols.into_boxed_slice()),
    )
    .map_err(fail)?;
    TAGGERS.with(|t| {
        let mut taggers = t.borrow_mut();
        taggers.retain(|(l, _)| *l != language);
        taggers.push((language, tagger));
    });
    Ok(())
}

/// The tag and the label of each word of `words` (the words of one caption block) with the
/// tagger of `language`: a UD UPOS tag (`VERB`), and the label with its features
/// (`...|POS=VERB|VerbForm=Inf`). The tagger reads the words as one text. The tag of a word is the
/// tag of its first token that is not `PUNCT` (of its first token when each is `PUNCT`). An error
/// when `load-tagger` has not given the tagger of `language`.
pub(crate) fn word_tags(
    language: PosLanguage,
    words: &[&str],
) -> Result<Vec<(&'static str, &'static str)>, Diagnostic> {
    TAGGERS.with(|t| {
        let taggers = t.borrow();
        let Some((_, tagger)) = taggers.iter().find(|(l, _)| *l == language) else {
            return Err(crate::convert::err_code(
                format!(
                    "the {language:?} tagger is not loaded: the host loads it when the engine first needs its tags"
                ),
                None,
                &format!("tagger-{}-not-loaded", language.code()),
            ));
        };
        let tagged = tagger.tag(&words.join(" ")).map_err(|e| {
            crate::convert::err_code(e.0, None, &format!("tagger-{}-read-error", language.code()))
        })?;
        Ok(tagged_word_tags(&tagged, words.len()))
    })
}

/// The tag and the label of each of the `n` words of the tokens `tagged`: a token with a space
/// after it ends its word.
fn tagged_word_tags(
    tagged: &[aula_voice_g2p::Tagged],
    n: usize,
) -> Vec<(&'static str, &'static str)> {
    let mut out = Vec::with_capacity(n);
    let mut first: Option<(&'static str, &'static str)> = None;
    let mut word: Option<(&'static str, &'static str)> = None;
    for t in tagged {
        first.get_or_insert((t.tag, t.label));
        if word.is_none() && t.tag != "PUNCT" {
            word = Some((t.tag, t.label));
        }
        if t.token.whitespace {
            out.extend(word.or(first));
            (first, word) = (None, None);
        }
    }
    out.extend(word.or(first));
    out
}

/// Loads the tagger of `language` of the data of `aula-voice-g2p` on this thread, for the tests.
#[cfg(test)]
pub(crate) fn load_test_tagger(language: PosLanguage) {
    if TAGGERS.with(|t| t.borrow().iter().all(|(l, _)| *l != language)) {
        let tagger = aula_voice_g2p::PosTagger::of(language).expect("a tagger of aula-voice-g2p");
        TAGGERS.with(|t| t.borrow_mut().push((language, tagger)));
    }
}

/// Loads the G2P of the data of `aula-voice-g2p` on this thread, for the tests.
#[cfg(test)]
pub(crate) fn load_test_g2p() {
    if G2P.with(|g| g.borrow().is_none()) {
        let g2p = aula_voice_g2p::G2p::new().expect("the G2P data of aula-voice-g2p");
        G2P.with(|g| *g.borrow_mut() = Some(g2p));
    }
}

/// One G2P pass: phonemes and the texts that went to eSpeak NG. No process-wide store: the
/// caller keeps the value and passes it (the notes of `aula check` take it from the clock).
pub(crate) fn phonemize_with_unknowns(text: &str) -> Result<(String, Vec<String>), Diagnostic> {
    with_g2p(|g2p| g2p.phonemize_with_unknowns(text, &mut Espeak))?.map_err(|e| {
        crate::convert::err_code(
            format!("misaki cannot read {text:?}: {}", e.0),
            None,
            "misaki-read-error",
        )
    })
}

/// The parts of a token with misaki's inline form `[word](/phonemes/)`: the marks before it,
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
    front_end: crate::lexicon::FrontEnd,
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
/// then eSpeak NG `pt-br` through misaki's `EspeakG2P`. No English tagger.
pub(crate) fn phonemize_pt_text(text: &str) -> String {
    use crate::lexicon::FrontEnd;
    phonemize_localized_text(text, FrontEnd::Portuguese, aula_voice_g2p::espeak::espeak_g2p)
}

/// Kokoro's Spanish phonemes of `text`: the Spanish spoken step first (`lexicon::say`), then
/// eSpeak NG `es-419` through misaki's `EspeakG2P`. No English tagger.
pub(crate) fn phonemize_es_text(text: &str) -> String {
    use crate::lexicon::FrontEnd;
    phonemize_localized_text(text, FrontEnd::Spanish, aula_voice_g2p::espeak::espeak_g2p_es)
}

/// The phonemes of English text as misaki reads it. The `phonemize` export puts the spoken step
/// and aula's pronunciation lexicon (`lexicon::say`) before it.
pub(crate) fn phonemize(text: &str) -> Result<String, Diagnostic> {
    Ok(phonemize_with_unknowns(text)?.0)
}

/// Phonemes of many independent texts. Each string equals [`phonemize`] of that text alone.
pub(crate) fn phonemize_many(texts: &[String]) -> Result<Vec<String>, Diagnostic> {
    let refs: Vec<&str> = texts.iter().map(String::as_str).collect();
    with_g2p(|g2p| g2p.phonemize_many(&refs, &mut Espeak))?.map_err(|e| {
        crate::convert::err_code(
            format!("misaki cannot read a batch: {}", e.0),
            None,
            "misaki-read-error",
        )
    })
}

/// The phonemes of the word `word` alone, with the phonemizer of the language now: the reading
/// an unknown word gets when the caller gave no alone-phonemes.
fn alone_reading(word: &str) -> Result<String, Diagnostic> {
    front_end().alone(word)
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`Line::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has misaki's inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// - Ambiguous: the context decides its reading, and aula's lexicon gives it one reading
///   (`lexicon::ambiguous`, the English list). Its reading is in words.
/// - Unknown: a part of it with a letter goes to eSpeak NG, because no dictionary has it. Its
///   reading is the phonemes of the word alone. misaki reads `spoken` here as the narrator
///   does, so these are the words that eSpeak NG reads in the narration. A symbol that eSpeak
///   NG reads (`=`, `≤`) is not a word.
///
/// Every language takes this path (#1462). English supplies the dictionary-miss parts of its
/// G2P pass. A localized language (pt-BR, es) has no dictionary in its pipe: eSpeak NG
/// reads each word by its rules (#1416, decision 5), so it supplies no such parts, and it has
/// no ambiguous list, so the common loop finds none. That missing data is named to the author
/// by the check's missing-data note, not by a silent empty list here alone.
pub(crate) fn unclear_words(given: &[String]) -> Result<Vec<UnclearWord>, Diagnostic> {
    let spoken = given.join(" ");
    // A text over the narration limit has its own error (`limit-narration-text`), and no notes.
    if tokens_over_limit(&spoken).is_some() {
        return Ok(Vec::new());
    }
    let parts = if front_end().has_dictionary_misses() {
        phonemize_with_unknowns(&crate::lexicon::say(&spoken, crate::lexicon::FrontEnd::British))?.1
    } else {
        Vec::new()
    };
    unclear_words_from(given, &parts, None)
}

/// Like [`unclear_words`], but the caller already has the eSpeak fallback parts of the spoken cue
/// and, when given, the alone-phonemes of each word (same order as `given`). No new G2P pass when
/// `alone` is `Some`.
pub(crate) fn unclear_words_from(
    given: &[String],
    parts: &[String],
    alone: Option<&[String]>,
) -> Result<Vec<UnclearWord>, Diagnostic> {
    let words: Vec<&str> = given.iter().map(String::as_str).collect();
    // The lexicon reads a square bracket as a round one.
    let said: Vec<String> = words.iter().map(|w| w.replace('[', "(").replace(']', ")")).collect();
    let open = |i: usize| !aula_stage::has_inline_form(words[i]);
    // Each part is a piece of one word, and the parts are in the order of the text: `at` is the
    // word and the byte in it after the last part.
    let mut unknown = vec![false; words.len()];
    let mut at = (0, 0);
    for part in parts.iter().filter(|p| p.chars().any(char::is_alphabetic)) {
        let found = (at.0..words.len()).filter(|i| open(*i)).find_map(|i| {
            let from = if i == at.0 { at.1 } else { 0 };
            said[i][from..].find(part.as_str()).map(|p| (i, from + p + part.len()))
        });
        if let Some(found) = found {
            unknown[found.0] = true;
            at = found;
        }
    }
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let word = crate::lexicon::middle(words[i]).to_string();
        let before = i.checked_sub(1).map(|j| words[j]);
        // The ambiguous list is English data: only the British front end has one (#1462).
        let ambiguous = front_end().ambiguous(words[i], before);
        if let Some(reading) = ambiguous {
            out.push(UnclearWord { word, kind: UnclearKind::Ambiguous, reading });
        } else if unknown[i] {
            let reading = match alone {
                Some(alone) if alone.get(i).is_some() => alone[i].trim().to_string(),
                _ => alone_reading(&word)?.trim().to_string(),
            };
            out.push(UnclearWord { word, kind: UnclearKind::Unknown, reading });
        }
    }
    Ok(out)
}

/// Samples of a list from WIT.
fn samples(x: Vec<u32>) -> Vec<i64> {
    x.into_iter().map(i64::from).collect()
}

/// The engine's form of a spoken cue.
fn spoken_cue(s: SpokenCue) -> narration::Spoken {
    narration::Spoken {
        samples: s.samples.into(),
        words: s.words.map(samples),
        sentences: s.sentences.map(samples),
        sounds: s.sounds.map(samples),
        spoken: s.spoken.map(|n| n as usize),
    }
}

/// The WIT form of a spoken cue.
fn spoken_record(s: narration::Spoken) -> SpokenCue {
    let u = |x: Vec<i64>| x.into_iter().map(|v| v as u32).collect();
    SpokenCue {
        samples: s.samples as u32,
        words: s.words.map(u),
        sentences: s.sentences.map(u),
        sounds: s.sounds.map(u),
        spoken: s.spoken.map(|n| n as u32),
    }
}

/// The predicted clock of a cue from the sound of each sentence.
pub(crate) fn pace_cue(sentences: Vec<SentenceSound>, pause: f64, sample_rate: f64) -> SpokenCue {
    let sentences: Vec<aula_script::pace::SentenceSound> = sentences
        .into_iter()
        .map(|s| aula_script::pace::SentenceSound {
            start: s.start.into(),
            end: s.end.into(),
            words: s.words.map(samples),
        })
        .collect();
    spoken_record(aula_script::pace::pace_cue(&sentences, pause, sample_rate))
}

/// The speech of a cue from the audio of each sentence.
pub(crate) fn pace_speech(
    audio: Vec<Vec<f32>>,
    texts: Vec<String>,
    words: Option<Vec<Vec<u32>>>,
    pause: f64,
    sample_rate: f64,
) -> Result<PacedSpeech, Diagnostic> {
    let words: Option<Vec<Vec<i64>>> = words.map(|w| w.into_iter().map(samples).collect());
    aula_script::pace::pace_speech(&audio, &texts, words.as_deref(), pause, sample_rate)
        .map(|(samples, clock)| PacedSpeech { samples, clock: spoken_record(clock) })
        .map_err(|message| crate::convert::err_code(message, None, "speech-no-sound"))
}

#[cfg(test)]
mod tests {
    use super::{narration_script, title_texts};
    use crate::bindings::exports::aula::engine::engine::{SayPart, WordReading};
    use aula_script::narration::Pauses;

    fn part(text: &str, reading: Option<WordReading>) -> SayPart {
        SayPart { text: text.to_string(), reading }
    }

    /// A reading in words that the narrator cannot read: a number of more than 4,300 digits
    /// (with the G2P data loaded, misaki's error; without it, the not-loaded error first).
    fn unreadable() -> WordReading {
        WordReading { say: Some("9".repeat(4301)), phonemes: None }
    }

    fn pauses() -> Pauses {
        Pauses { paragraphs: 2.0, sentences: 1.0 }
    }

    #[test]
    fn a_title_reading_that_cannot_be_read_is_an_error_not_the_part_as_written() {
        let parts =
            vec![part("The ", None), part("lead", Some(unreadable())), part(" pipes", None)];
        let err = title_texts(parts, &crate::lexicon::Project::default())
            .expect_err("a failing title reading must fail");
        assert!(
            matches!(err.code.as_deref(), Some("misaki-read-error" | "g2p-not-loaded")),
            "the say_parts error, not a written-text retry: {err:?}"
        );
    }

    #[test]
    fn a_failing_title_reading_fails_the_narration_script() {
        let err = narration_script(
            vec![part("The ", None), part("lead", Some(unreadable()))],
            vec![],
            vec![],
            pauses(),
        )
        .expect_err("a failing title reading must fail the script");
        assert!(matches!(err.code.as_deref(), Some("misaki-read-error" | "g2p-not-loaded")));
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
        let texts = title_texts(parts, &crate::lexicon::Project::default())
            .expect("a readable title reading must succeed");
        assert_eq!(texts.text, "The lead pipes.");
        assert_eq!(texts.spoken, "The [lead](/lˈɛd/) pipes.");
    }

    #[test]
    fn the_english_ambiguous_list_does_not_read_a_portuguese_cue() {
        use super::{set_language, unclear_words_from};
        set_language("pt-BR");
        // `GB` and `sin` are ambiguous in English; in Portuguese no list gives them a reading.
        let words: Vec<String> = ["GB", "sin", "coração"].iter().map(|s| s.to_string()).collect();
        assert!(unclear_words_from(&words, &[], None).expect("the pt-BR cue reads").is_empty());
        set_language("");
    }

    #[test]
    fn a_portuguese_cue_with_supplied_parts_takes_the_unknown_path() {
        use super::{set_language, unclear_words_from};
        use crate::bindings::exports::aula::engine::engine::UnclearKind;
        set_language("pt-BR");
        // The clock supplies the alone-phonemes of each word: a part that went to eSpeak NG is
        // an unknown word with that reading, in Portuguese as in English (#1462).
        let words: Vec<String> = ["O", "Docker"].iter().map(|s| s.to_string()).collect();
        let parts = vec!["Docker".to_string()];
        let alone = vec!["u".to_string(), "dˈɔkeʁ".to_string()];
        let out = unclear_words_from(&words, &parts, Some(&alone)).expect("the pt-BR cue reads");
        assert_eq!(out.len(), 1, "{out:?}");
        let word = &out[0];
        assert_eq!(word.word, "Docker");
        assert!(matches!(word.kind, UnclearKind::Unknown), "{word:?}");
        assert_eq!(word.reading, "dˈɔkeʁ");
        set_language("");
    }

    #[test]
    fn each_front_end_answers_its_own_rows() {
        use super::{ES_CHARS_PER_SECOND, PT_CHARS_PER_SECOND, front_end, set_language};
        use crate::lexicon::FrontEnd;
        // The tag registry: exact tags, and the empty reset is British.
        set_language("pt-BR");
        assert!(matches!(front_end(), FrontEnd::Portuguese));
        set_language("es");
        assert!(matches!(front_end(), FrontEnd::Spanish));
        set_language("");
        assert!(matches!(front_end(), FrontEnd::British));
        // The tagger limit and the dictionary misses are the British pass's alone.
        assert!(FrontEnd::British.has_tagger_limit());
        assert!(FrontEnd::British.has_dictionary_misses());
        assert!(!FrontEnd::Portuguese.has_tagger_limit());
        assert!(!FrontEnd::Spanish.has_tagger_limit());
        assert!(!FrontEnd::Portuguese.has_dictionary_misses());
        assert!(!FrontEnd::Spanish.has_dictionary_misses());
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
        let script = narration_script(vec![part("Pipes", None)], vec![], vec![], pauses())
            .expect("a plain title must succeed");
        let cue = &script[0][0];
        assert_eq!(cue.text, "Pipes.");
        assert_eq!(cue.words, ["Pipes."]);
    }

    /// The tag of a caption word is the tag of its first token that is not `PUNCT`.
    #[test]
    fn word_tags_read_the_first_token_that_is_not_punct() {
        use aula_voice_g2p::{PosLanguage, PosTagger};
        let not_loaded = super::word_tags(PosLanguage::Portuguese, &["Olá"]).unwrap_err();
        assert_eq!(not_loaded.code.as_deref(), Some("tagger-pt-not-loaded"));
        let not_loaded = super::word_tags(PosLanguage::Spanish, &["Hola"]).unwrap_err();
        assert_eq!(not_loaded.code.as_deref(), Some("tagger-es-not-loaded"));
        let cases: [(PosLanguage, &[&str], &[&str]); 2] = [
            (
                PosLanguage::Portuguese,
                &["O", "gráfico", "sobe", "devagar", "(no", "começo),", "e", "depois", "cresce."],
                &["DET", "NOUN", "VERB", "ADV", "ADP", "NOUN", "CCONJ", "ADV", "VERB"],
            ),
            (
                PosLanguage::Spanish,
                &[
                    "La",
                    "gráfica",
                    "sube",
                    "despacio",
                    "(al",
                    "principio),",
                    "y",
                    "después",
                    "crece.",
                ],
                &["DET", "NOUN", "VERB", "ADV", "ADP", "NOUN", "CCONJ", "ADV", "VERB"],
            ),
        ];
        for (language, words, want) in cases {
            let tagged = PosTagger::of(language).unwrap().tag(&words.join(" ")).unwrap();
            let tags = super::tagged_word_tags(&tagged, words.len());
            assert_eq!(tags.iter().map(|(tag, _)| *tag).collect::<Vec<_>>(), want);
            // The label has the features: the third word is a finite verb.
            assert!(tags[2].1.split('|').any(|f| f == "VerbForm=Fin"), "{}", tags[2].1);
        }
    }

    /// A language with no tagger is an error.
    #[test]
    fn load_tagger_of_another_language_is_an_error() {
        super::set_language("en-GB");
        let error = super::load_tagger("en-GB", vec![], vec![], vec![], vec![]).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("tagger-language-error"));
        // The Spanish tagger loads only when the narration language is Spanish.
        for narration in ["en-GB", "pt-BR"] {
            super::set_language(narration);
            let error = super::load_tagger("es", vec![], vec![], vec![], vec![]).unwrap_err();
            assert_eq!(error.code.as_deref(), Some("tagger-language-error"));
        }
        super::set_language("");
    }
}
