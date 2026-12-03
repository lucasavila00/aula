//! The text rules: script, check, timeline, the narration of a chapter and its estimate.

use aula_project::narration;
use aula_project::storyboard;

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{
    CueKind, Narration, ParagraphFrames, ScriptCue, SpokenCue, UnclearKind, UnclearWord,
};
use crate::convert::{chapter_text, diagnostic, narration_record};
use crate::err;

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
        spoken: c.spoken,
        kind: match c.kind {
            CueKind::Title => narration::Kind::Title,
            CueKind::Heading => narration::Kind::Heading,
            CueKind::Paragraph => narration::Kind::Paragraph,
        },
        place: c.place,
        lead_in: c.lead_in,
        pause: c.pause,
        speed: c.speed,
    }
}

/// The narration script: for each chapter, its cues.
pub(crate) fn narration_script(title: String, t: Vec<ChapterText>) -> Vec<Vec<ScriptCue>> {
    narration::script(&title, &texts(t))
        .into_iter()
        .map(|chapter| {
            chapter
                .into_iter()
                .map(|line| ScriptCue {
                    text: line.text,
                    spoken: line.spoken,
                    kind: match line.kind {
                        narration::Kind::Title => CueKind::Title,
                        narration::Kind::Heading => CueKind::Heading,
                        narration::Kind::Paragraph => CueKind::Paragraph,
                    },
                    place: line.place,
                    lead_in: line.lead_in,
                    pause: line.pause,
                    speed: line.speed,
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
        return Err(err(format!("{} speeches for {} cues", spoken.len(), cues.len()), None));
    }
    let lines: Vec<narration::Line> = cues.into_iter().map(line).collect();
    let spoken: Vec<narration::Spoken> = spoken
        .into_iter()
        .map(|s| narration::Spoken {
            samples: s.samples.into(),
            words: s
                .words
                .into_iter()
                .map(|w| narration::SpokenWord {
                    text: w.text,
                    char: w.char as usize,
                    start: w.start,
                })
                .collect(),
        })
        .collect();
    Ok(narration_record(narration::narration(&lines, &spoken, sample_rate)))
}

pub(crate) fn check(t: ChapterText) -> Vec<Diagnostic> {
    storyboard::check(&chapter_text(t)).iter().map(diagnostic).collect()
}

pub(crate) fn timeline(n: Narration, t: ChapterText) -> Vec<String> {
    storyboard::timeline(&crate::convert::narration(n), &chapter_text(t))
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
    /// misaki's G2P, made on the first call: it reads its dictionaries and tagger then.
    static G2P: aula_g2p::G2p = aula_g2p::G2p::new().expect("the data of aula-g2p");
}

/// The phonemes of English text as misaki reads it. The `phonemize` export puts aula's
/// pronunciation lexicon (`lexicon.rs`) before it.
pub(crate) fn phonemize(text: &str) -> Result<String, Diagnostic> {
    G2P.with(|g2p| g2p.phonemize(text, &mut Espeak))
        .map_err(|e| err(format!("misaki cannot read {text:?}: {}", e.0), None))
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `text` is the written text and `spoken` is the spoken text. They have
/// the same number of words, and a word that `pronounce` or the project lexicon decides has
/// misaki's inline form in `spoken`, so it is never in the list.
///
/// - Ambiguous: the context decides its reading, and aula's lexicon gives it one reading
///   (`lexicon::ambiguous`). Its reading is in words.
/// - Unknown: a part of it with a letter goes to eSpeak NG, because no dictionary has it. Its
///   reading is the phonemes of the written word alone. misaki reads `spoken` here as the
///   narrator does, so these are the words that eSpeak NG reads in the narration. A symbol
///   that eSpeak NG reads (`=`, `≤`) is not a word.
pub(crate) fn unclear_words(text: &str, spoken: &str) -> Result<Vec<UnclearWord>, Diagnostic> {
    let written: Vec<&str> = aula_engine::words(text).into_iter().map(|(_, w)| w).collect();
    let words: Vec<&str> = aula_engine::words(spoken).into_iter().map(|(_, w)| w).collect();
    // The lexicon reads a square bracket as a round one.
    let said: Vec<String> = words.iter().map(|w| w.replace('[', "(").replace(']', ")")).collect();
    let open = |i: usize| !aula_engine::has_inline_form(words[i]);
    let mut kinds: Vec<Option<UnclearKind>> = vec![None; words.len()];
    let unknown = G2P
        .with(|g2p| g2p.unknown_words(&crate::lexicon::apply(spoken), &mut Espeak))
        .map_err(|e| err(format!("misaki cannot read {spoken:?}: {}", e.0), None))?;
    // Each part is a piece of one word, and the parts are in the order of the text.
    let mut from = 0;
    for part in unknown.iter().filter(|p| p.chars().any(char::is_alphabetic)) {
        let has = |i: &usize| open(*i) && said[*i].contains(part.as_str());
        if let Some(i) = (from..words.len()).find(has).or_else(|| (0..from).find(has)) {
            kinds[i] = Some(UnclearKind::Unknown);
            from = i;
        }
    }
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let before = i.checked_sub(1).map(|j| words[j]);
        let word = crate::lexicon::middle(written.get(i).copied().unwrap_or(words[i]));
        if let Some(reading) = crate::lexicon::ambiguous(words[i], before) {
            out.push(UnclearWord { word: word.to_string(), kind: UnclearKind::Ambiguous, reading });
        } else if kinds[i].is_some() {
            let reading = phonemize(&crate::lexicon::apply(word))?.trim().to_string();
            out.push(UnclearWord { word: word.to_string(), kind: UnclearKind::Unknown, reading });
        }
    }
    Ok(out)
}
