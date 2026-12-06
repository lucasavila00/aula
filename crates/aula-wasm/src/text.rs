//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use std::cell::RefCell;

use aula_project::narration;
use aula_project::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, LexiconEntry, Narration, ParagraphFrames, SayPart, ScriptBeat, ScriptBeatKind,
    ScriptCue, SpokenCue, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
fn texts(t: Vec<ChapterText>) -> Vec<aula_engine::ChapterText> {
    t.into_iter().map(chapter_text).collect()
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
        lead_in: c.lead_in,
        pause: c.pause,
    }
}

/// The texts of the title: its parts with the readings of `pronounce` and of the project
/// lexicon, as a `say` row has them. A part whose reading has no phonemes is spoken as it is
/// written (`check-title` gives its error).
fn title_texts(parts: Vec<SayPart>, project: &crate::lexicon::Project) -> aula_engine::SayTexts {
    let mut all = Vec::new();
    for part in parts {
        let plain = SayPart { text: part.text.clone(), reading: None };
        let one = crate::lexicon::say_parts(vec![part], project)
            .or_else(|_| crate::lexicon::say_parts(vec![plain], project));
        all.extend(one.unwrap_or_default());
    }
    aula_engine::say_texts(&all)
}

/// True when `spoken` has a sound in Kokoro's token table (`timesOfWords`'s `isSound`): without
/// one, the narrator has no sound to time or speak. The pad `$` is not a sound; the other
/// symbols come from `aula_engine::PHONEMES` (from `vocab.ts`).
fn has_spoken_sound(spoken: &str) -> bool {
    let Ok(phonemes) = phonemize(&crate::lexicon::apply(spoken)) else {
        return false;
    };
    phonemes.chars().any(|c| {
        c != 'ˈ' && c != 'ˌ' && (c.is_alphabetic() || c == 'ː') && aula_engine::PHONEMES.contains(c)
    })
}

/// The problems of the title, at `place`: an empty title, a title with no spoken words, and the
/// problems of its `pronounce` words.
pub(crate) fn check_title(place: aula_engine::Place, parts: Vec<SayPart>) -> Vec<Diagnostic> {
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
    let texts = aula_engine::say_texts(&all);
    for (code, message, hint) in texts.problems {
        out.push(
            aula_diagnostic::Diagnostic::error(message).code(code).at(place.clone()).hint(hint),
        );
    }
    if out.is_empty() && texts.text.trim().is_empty() {
        out.push(
            aula_diagnostic::Diagnostic::error("defineProject: empty title")
                .code("empty-title")
                .at(place.clone())
                .hint("the title card is spoken first: give it a few words"),
        );
    } else if out.is_empty() && !has_spoken_sound(&texts.spoken) {
        out.push(
            aula_diagnostic::Diagnostic::error(format!(
                "defineProject: title {:?} has no spoken words",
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
) -> Vec<Vec<ScriptCue>> {
    let project = crate::lexicon::project(lexicon).0;
    let title = title_texts(title, &project);
    narration::script(&title.text, &title.spoken, &texts(t))
        .into_iter()
        .map(|chapter| {
            chapter
                .into_iter()
                .map(|line| ScriptCue {
                    text: line.text,
                    words: line.words,
                    kind: match line.kind {
                        narration::Kind::Title => CueKind::Title,
                        narration::Kind::Heading => CueKind::Heading,
                        narration::Kind::Paragraph => CueKind::Paragraph,
                    },
                    place: line.place,
                    lead_in: line.lead_in,
                    pause: line.pause,
                })
                .collect()
        })
        .collect()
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
    let spoken: Vec<narration::Spoken> = spoken
        .into_iter()
        .map(|s| narration::Spoken { samples: s.samples.into(), starts: s.starts })
        .collect();
    narration::narration(&lines, &spoken, sample_rate)
        .map(narration_record)
        .map_err(|message| crate::convert::err_code(message, None, "narration-error"))
}

pub(crate) fn check(t: ChapterText) -> Vec<Diagnostic> {
    let t = chapter_text(t);
    let mut out = storyboard::check(&t);
    if !t.heading.trim().is_empty() && !has_spoken_sound(&t.heading_spoken) {
        let mut d = aula_diagnostic::Diagnostic::error(format!(
            "defineChapter: heading {:?} has no spoken words",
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
            .hint("give the say rows words that the narrator can say");
            if let Some(place) = &p.place {
                d = d.at(place.clone());
            }
            out.push(d);
        }
    }
    out.iter().map(diagnostic).collect()
}

pub(crate) fn timeline(n: Narration, t: ChapterText) -> Vec<String> {
    storyboard::timeline(&crate::convert::narration(n), &chapter_text(t))
}

pub(crate) fn script_beats(n: Narration, t: ChapterText) -> Vec<ScriptBeat> {
    storyboard::script_beats(&crate::convert::narration(n), &chapter_text(t))
        .into_iter()
        .map(|b| ScriptBeat {
            seconds: b.seconds,
            kind: match b.kind {
                storyboard::ScriptBeatKind::Say => ScriptBeatKind::Say,
                storyboard::ScriptBeatKind::Embed => ScriptBeatKind::Embed,
            },
            text: b.text,
            on_screen: b.on_screen,
        })
        .collect()
}

pub(crate) fn move_frames(n: Narration, t: ChapterText) -> Vec<ParagraphFrames> {
    let n = crate::convert::narration(n);
    let frame = |f: i64| f.max(0) as u32;
    storyboard::move_frames(&n, &chapter_text(t))
        .into_iter()
        .map(|p| ParagraphFrames {
            start: frame(p.start),
            moves: p.moves.into_iter().map(frame).collect(),
        })
        .collect()
}

pub(crate) fn estimate_narration(cues: Vec<ScriptCue>) -> Narration {
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    narration_record(narration::estimate(&lines))
}

/// The words of a narration text (`aula_engine::words`).
pub(crate) fn words(text: &str) -> Vec<String> {
    aula_engine::words(text).into_iter().map(str::to_string).collect()
}

/// eSpeak NG: the component that engine-build.ts plugs into the engine.
struct Espeak;

impl aula_g2p::Espeak for Espeak {
    fn text_to_phonemes(&mut self, text: &str) -> String {
        crate::bindings::aula::espeak::espeak::text_to_phonemes(
            text,
            aula_g2p::espeak::PHONEME_MODE,
        )
    }
}

thread_local! {
    /// misaki's G2P, once `load-g2p-data` has run: the host downloads the data files (#600) and
    /// the engine builds the G2P from them.
    static G2P: RefCell<Option<aula_g2p::G2p>> = const { RefCell::new(None) };
}

/// Runs `f` with misaki's G2P: an error when `load-g2p-data` has not run yet, telling the
/// host to call `initG2p()` of `@beff/aula/run` first.
fn with_g2p<T>(f: impl FnOnce(&aula_g2p::G2p) -> T) -> Result<T, Diagnostic> {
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
    let g2p = aula_g2p::G2p::from_static_parts(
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

/// The phonemes of English text as misaki reads it. The `phonemize` export puts aula's
/// pronunciation lexicon (`lexicon.rs`) before it.
pub(crate) fn phonemize(text: &str) -> Result<String, Diagnostic> {
    Ok(phonemize_with_unknowns(text)?.0)
}

/// Keeps only Kokoro reading symbols (`aula_engine::PHONEMES`) and trims.
/// The pad `$` is not a reading symbol. The narrator used to do the same filter in JS
/// (`Array.from` / `filter` / `join`); the `phonemize` export does it before the string
/// crosses the wasm boundary. `misaki` stays unfiltered for fixture parity.
/// When every character is already in the table and there is no edge whitespace, returns
/// `phonemes` with no extra copy.
pub(crate) fn keep_kokoro_vocab(mut phonemes: String) -> String {
    if phonemes.chars().any(|c| !aula_engine::PHONEMES.contains(c)) {
        let mut out = String::with_capacity(phonemes.len());
        for c in phonemes.chars() {
            if aula_engine::PHONEMES.contains(c) {
                out.push(c);
            }
        }
        phonemes = out;
    }
    let trimmed = phonemes.trim();
    if trimmed.len() == phonemes.len() {
        phonemes
    } else if trimmed.is_empty() {
        String::new()
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod keep_kokoro_vocab_tests {
    use super::keep_kokoro_vocab;

    #[test]
    fn drops_symbols_outside_the_reading_table_and_trims() {
        assert_eq!(keep_kokoro_vocab("  hˈɛləʊ#  ".into()), "hˈɛləʊ");
        assert_eq!(keep_kokoro_vocab("$".into()), "");
        assert_eq!(keep_kokoro_vocab(String::new()), "");
        assert_eq!(keep_kokoro_vocab("hˈɛləʊ".into()), "hˈɛləʊ");
    }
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

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`Line::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has misaki's inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// - Ambiguous: the context decides its reading, and aula's lexicon gives it one reading
///   (`lexicon::ambiguous`). Its reading is in words.
/// - Unknown: a part of it with a letter goes to eSpeak NG, because no dictionary has it. Its
///   reading is the phonemes of the word alone. misaki reads `spoken` here as the narrator
///   does, so these are the words that eSpeak NG reads in the narration. A symbol that eSpeak
///   NG reads (`=`, `≤`) is not a word.
pub(crate) fn unclear_words(given: &[String]) -> Result<Vec<UnclearWord>, Diagnostic> {
    let spoken = given.join(" ");
    let parts = phonemize_with_unknowns(&crate::lexicon::apply(spoken.as_str()))?.1;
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
    let open = |i: usize| !aula_engine::has_inline_form(words[i]);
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
        if let Some(reading) = crate::lexicon::ambiguous(words[i], before) {
            out.push(UnclearWord { word, kind: UnclearKind::Ambiguous, reading });
        } else if unknown[i] {
            let reading = match alone {
                Some(alone) if alone.get(i).is_some() => alone[i].trim().to_string(),
                _ => phonemize(&crate::lexicon::apply(&word))?.trim().to_string(),
            };
            out.push(UnclearWord { word, kind: UnclearKind::Unknown, reading });
        }
    }
    Ok(out)
}
