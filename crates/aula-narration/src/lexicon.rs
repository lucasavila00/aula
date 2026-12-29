//! aula's pronunciation lexicon: the words that the English G2P reads badly.
//!
//! The narrator reads the words of the spoken step first (`aula_voice_g2p::spoken`, #1541): it
//! writes numbers, amounts, units, dates, times, symbols and file names as words, for each
//! language, so no digit gets to a G2P or a voice. This lexicon then keeps only pronunciations:
//! for English, a word of `WORDS` (any case) or of `CASED` (this case only) gets the
//! inline form `[word](/sounds/)`. The match is the whole word. A plural of a word that ends in
//! a capital letter (`IDEs`) gets the sounds of the word and `s`.
//!
//! The sounds of each reading, of these tables and of the author, are in the standard IPA. A speech server gets them so
//! (`for_server`). For the voices of aula, `aula_voice_g2p::ipa` changes them into the phonemes (`say`).
//!
//! A text that the lexicon changes has one space between its words. Each text has round brackets in place
//! of square ones (the inline form would take them).
//!
//! A word keeps its place in the word timings: the narrator reads each word of a cue alone with
//! the same phonemizer (`timesOfWords`), so the lexicon gives it the same phonemes there.

use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::{Diagnostic, Location, plural};
use aula_stage::SayPart;
use aula_voice_g2p::ipa;
use aula_voice_g2p::spoken::{
    self, Language, OPENING, Said, Sure, has_inline_form, inline_form, is_end_mark, marks,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::say::SpokenPart;

/// Each word, in lower case, and its sounds in the standard IPA: the stress mark is before the syllable. The match has any case. The standard is British English, as a
/// teacher says the word in a lesson.
const WORDS: &[(&str, &str)] = &[
    // "arc cos", "arc sine", "arc tan", not "arcoz", "arksin", "arktan".
    ("arccos", "ˈɑːk ˈkɒz"),
    ("arcsin", "ˈɑːk ˈsaɪn"),
    ("arctan", "ˈɑːk ˈtæn"),
    // "arg max", "arg min", not "ogmax".
    ("argmax", "ˈɑːɡ ˈmæks"),
    ("argmin", "ˈɑːɡ ˈmɪn"),
    // "ber-NOO-lee", not "ber-NOO-ee".
    ("bernoulli", "bɜːˈnuːli"),
    // "KOH-shee", not "KAW-chee".
    ("cauchy", "ˈkəʊʃi"),
    // "change log", not "C H A N G E L O G".
    ("changelog", "ˈtʃeɪndʒ ˈlɒɡ"),
    // "CON-fig" (stress on the first syllable), not "con-FIG".
    ("config", "ˈkɒnfɪɡ"),
    ("configs", "ˈkɒnfɪɡz"),
    // "koz", the maths function, not "koss".
    ("cos", "ˈkɒz"),
    // "cosec", not "C S C".
    ("csc", "ˈkəʊsɛk"),
    // "EE-num", not "i-NUM".
    ("enum", "ˈiːnəm"),
    // "gigaflops", not "G F L O P S".
    ("gflops", "ˈɡɪɡəflɒps"),
    // "GOO-id", not "gid".
    ("guid", "ˈɡuːɪd"),
    // "hertz", not "H Z".
    ("hz", "ˈhɜːts"),
    // "I D E", not "eyed".
    ("ide", "ˌaɪˌdiːˈiː"),
    // "I triple E", not "I E E E".
    ("ieee", "ˌaɪ ˈtɹɪpəl ˈiː"),
    // "I O", not "Iowa".
    ("io", "ˌaɪˈəʊ"),
    // "I P V four", not "ipv four".
    ("ipv4", "ˌaɪˌpiːˈviː ˈfɔː"),
    ("ipv6", "ˌaɪˌpiːˈviː ˈsɪks"),
    // "I size", not "is-ize".
    ("isize", "ˈaɪ ˈsaɪz"),
    // "jason", not "J S O N".
    ("json", "ˈdʒeɪsən"),
    // "jason L", not "J S O N L".
    ("jsonl", "ˈdʒeɪsən ˈɛl"),
    // "kilohertz", not "K H Z".
    ("khz", "ˈkɪləʊhɜːts"),
    // "la-GRAHNZH", not "LAG-range".
    ("lagrange", "ləˈɡɹɑːndʒ"),
    // "la-PLAHSS", not "LAP-lace".
    ("laplace", "ləˈplɑːs"),
    // "LIBE-nits", not "LAYB-niz".
    ("leibniz", "ˈlaɪbnɪts"),
    // "mute" (Rust), not "moot".
    ("mut", "ˈmjuːt"),
    // "NER-ta", not "no there".
    ("noether", "ˈnɜːtə"),
    // "PWAH-son", not "poison".
    ("poisson", "ˈpwɑːsɒn"),
    // "print line", not "println".
    ("println", "ˈpɹɪnt ˈlaɪn"),
    // "ra-MAH-nu-jan".
    ("ramanujan", "ɹəˈmɑːnʊdʒən"),
    // "read me", not "R E A D M E".
    ("readme", "ˈɹiːd ˌmiː"),
    // "RAY-loo", not "R E L U".
    ("relu", "ˈɹeɪluː"),
    // "signum", not "S G N".
    ("sgn", "ˈsɪɡnəm"),
    // "SIM-dee", not "S I M D".
    ("simd", "ˈsɪmdiː"),
    // "sine", the maths function, not "sin".
    ("sin", "ˈsaɪn"),
    // "shine", not "sin".
    ("sinh", "ˈʃaɪn"),
    // "square root", not "S Q R T".
    ("sqrt", "ˈskwɛə ˈɹuːt"),
    // "standard error", "standard in", "standard out", not "S T D err".
    ("stderr", "ˈstændəd ˈɛɹə"),
    ("stdin", "ˈstændəd ˈɪn"),
    ("stdout", "ˈstændəd ˈaʊt"),
    // "than", not "tan".
    ("tanh", "ˈθæn"),
    // "teraflops", not "T F L O P S".
    ("tflops", "ˈtɛɹəflɒps"),
    // "to do", not "T O D O".
    ("todo", "ˈtuː ˈduː"),
    // "TOM-el", not "T O M L".
    ("toml", "ˈtɒməl"),
    // "U size", not "use-ize".
    ("usize", "ˈjuː ˈsaɪz"),
    // "wazzy", not "W A S I".
    ("wasi", "ˈwɒzi"),
    // "wazzum", not "W A S M".
    ("wasm", "ˈwɒzəm"),
    // "wave", not "W A V".
    ("wav", "ˈweɪv"),
    // "YAM-el", not "W Y A M L" or "IM-el".
    ("yaml", "ˈjæməl"),
    ("yml", "ˈjæməl"),
    // The abbreviations that the spoken step puts alone: the ending of a file name (`dot js`), and a
    // unit after a number (`60 fps`).
    ("css", "ˌsiːˌɛsˈɛs"),
    ("fps", "ˌɛfˌpiːˈɛs"),
    ("js", "ˌdʒeɪˈɛs"),
    ("jsx", "ˌdʒeɪˌɛsˈɛks"),
    ("md", "ˌɛmˈdiː"),
    ("mp", "ˌɛmˈpiː"),
    ("pdf", "ˌpiːˌdiːˈɛf"),
    ("png", "ˌpiːˌɛnˈdʒiː"),
    ("py", "ˈpaɪ"),
    ("rs", "ˌɑːˈɛs"),
    ("svg", "ˌɛsˌviːˈdʒiː"),
    ("ts", "ˌtiːˈɛs"),
    ("tsx", "ˌtiːˌɛsˈɛks"),
    ("txt", "ˌtiːˌɛksˈtiː"),
    ("uk", "ˌjuːˈkeɪ"),
];

/// The words that match only in this case: in another case they are other words (`nan`, `os`).
const CASED: &[(&str, &str)] = &[
    // "nan", not "N A N".
    ("NaN", "ˈnæn"),
    // "O S", not "oss".
    ("OS", "ˌəʊˈɛs"),
    // "quick", not "Q U I C".
    ("QUIC", "ˈkwɪk"),
];

/// The sounds of a word of the tables.
fn sounds_of(word: &str) -> Option<&'static str> {
    let (_, sounds) = CASED
        .iter()
        .find(|(w, _)| *w == word)
        .or_else(|| WORDS.iter().find(|(w, _)| w.eq_ignore_ascii_case(word)))?;
    Some(sounds)
}

/// The sounds of a word of the tables, or of the plural of one that ends in a capital letter
/// (`IDEs`, `GUIDs`).
fn entry(word: &str) -> Option<String> {
    if let Some(sounds) = sounds_of(word) {
        return Some(sounds.to_owned());
    }
    let stem = word.strip_suffix('s')?;
    if !stem.ends_with(|c: char| c.is_ascii_uppercase()) {
        return None;
    }
    sounds_of(stem).map(with_s)
}

/// `sounds`, in the standard IPA, with those of the possessive `'s`. `tʃ` and `dʒ` end as `ʃ` and `ʒ` do.
fn with_s(sounds: &str) -> String {
    let end = match sounds.chars().last() {
        Some(c) if "ptkfθ".contains(c) => "s",
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        _ => "z",
    };
    format!("{sounds}{end}")
}

/// One word of the text and its possessive `'s` (or nothing): the word as the G2P must read it.
/// The `'s` goes inside the inline form. With
/// `inline` false, the word stays as it is.
fn word(word: &str, s: &str, inline: bool) -> String {
    match entry(word) {
        Some(p) if inline && s.is_empty() => format!("[{word}](/{p}/)"),
        Some(p) if inline => format!("[{word}{s}](/{}/)", with_s(&p)),
        _ => format!("{word}{s}"),
    }
}

const APOSTROPHES: [char; 2] = ['\'', '’'];

/// The possessive `'s` at the start of `after`, or nothing.
fn possessive_at(after: &str) -> &str {
    let mut next = after.chars();
    match (next.next(), next.next(), next.next()) {
        (Some(a), Some('s'), c)
            if APOSTROPHES.contains(&a)
                && !c.is_some_and(|c| c.is_alphanumeric() || APOSTROPHES.contains(&c)) =>
        {
            &after[..a.len_utf8() + 1]
        }
        _ => "",
    }
}

/// One token of the text (no spaces in it). A word of the table gets the inline form only when
/// it is the first word of the token, after opening marks only, and no other word is joined to
/// it (a hyphen can join one: `WASM-based`). Elsewhere (`x(WASM`, `-WASM`, `WASM'll`) the
/// word stays as the G2P reads it.
fn token(token: &str) -> String {
    let mut out = String::with_capacity(token.len());
    let mut rest = token;
    let mut first = true;
    while let Some(start) = rest.find(char::is_alphanumeric) {
        let before = &rest[..start];
        out.push_str(before);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        // A dot at the end is a full stop, not a part of the word.
        let core = rest[..end].trim_end_matches('.');
        let after = &rest[core.len()..];
        let s = possessive_at(after);
        let tail = &after[s.len()..];
        let inline = first
            && before.chars().all(|c| OPENING.contains(c))
            && (tail.starts_with('-') || !tail.chars().any(char::is_alphanumeric));
        let s = if inline { s } else { "" };
        out.push_str(&word(core, s, inline));
        rest = &after[s.len()..];
        first = false;
    }
    out.push_str(rest);
    out
}

/// A token with hyphens (`json-yaml`) whose second or later part is a word of the table: each
/// part is read as a token, since `token` gives the inline form only to the first word of one.
/// Other tokens go to `token` whole (`WASM-based`, `SHA-256`).
fn hyphens(t: &str) -> String {
    let parts: Vec<&str> = t.split('-').collect();
    let later = |p: &&str| entry(p.trim_end_matches(is_end_mark)).is_some();
    if parts.len() > 1 && parts.iter().skip(1).any(later) && parts.iter().all(|p| !p.is_empty()) {
        parts.into_iter().map(token).collect::<Vec<_>>().join("-")
    } else {
        token(t)
    }
}

impl FrontEnd {
    /// The language of the spoken step and of the neural G2P of this front end.
    #[must_use]
    pub fn language(self) -> Language {
        match self {
            FrontEnd::British => Language::English,
            FrontEnd::Portuguese => Language::Portuguese,
            FrontEnd::Spanish => Language::Spanish,
        }
    }
}

/// What is said for each of `words`, the written words of a text: the words of the spoken step, then, in English, each word
/// of the tables in the inline form. An English word of the tables with a digit in it (`ipv4`) gets its inline form first,
/// so the step does not read its digit. A word that has the inline form already (a reading of the author) stays as it is,
/// but the possessive `'s` after it goes inside.
fn said(words: &[&str], front_end: FrontEnd) -> Vec<String> {
    let english = front_end == FrontEnd::British;
    let with_digit = |w: &str| {
        let (lead, core, trail) = marks(w);
        let digit = english && core.contains(|c: char| c.is_ascii_digit());
        match entry(core).filter(|_| digit) {
            Some(p) => format!("{lead}{}{trail}", inline(core, &p)),
            None => w.to_string(),
        }
    };
    let in_tables = |w: &str| {
        if english {
            w.split_whitespace().map(hyphens).collect::<Vec<_>>().join(" ")
        } else {
            w.to_string()
        }
    };
    let mut said = spoken::say_words(words, front_end.language(), with_digit, in_tables);
    if front_end.has_possessive() {
        for word in said.iter_mut().filter(|word| has_inline_form(word)) {
            *word = with_possessives(word);
        }
    }
    said
}

/// The text as the narrator of `front_end` reads it: its words as they are said ([`said`]), with the phonemes of each word in
/// the inline form.
///
/// # Errors
///
/// The language does not have a sound of an inline form.
pub(crate) fn say(text: &str, front_end: FrontEnd) -> Result<String, Diagnostic> {
    let words = aula_stage::words(text);
    let mut said = said(&words, front_end);
    if said == words && !text.contains('[') {
        return Ok(text.to_owned());
    }
    said.retain(|word| !word.is_empty());
    let mut out = String::new();
    for part in parts(&said.join(" ")) {
        match part {
            Part::Text(text) => out.push_str(text),
            Part::Word { word, sounds } => {
                let phonemes = ipa::symbols(front_end.language(), sounds)
                    .map_err(|why| Diagnostic::error(format!("the reading of {word:?}: {why}")))?;
                out.push_str(&inline(word, &phonemes));
            }
        }
    }
    Ok(out)
}

/// The inline form of `word` with `sounds`.
pub(crate) fn inline(word: &str, sounds: &str) -> String {
    format!("[{word}](/{sounds}/)")
}

/// A part of a text.
#[derive(Clone, Copy)]
enum Part<'a> {
    Text(&'a str),
    /// A word in the inline form.
    Word {
        word: &'a str,
        sounds: &'a str,
    },
}

/// The parts of `text`, in order. Two texts are never one after the other.
fn parts(text: &str) -> Vec<Part<'_>> {
    let mut out = Vec::new();
    // Where the open text starts.
    let (mut start, mut at) = (0, 0);
    while let Some(open) = text[at..].find('[') {
        at += open;
        let Some((word, sounds, length)) = inline_form(&text[at..]) else {
            at += 1;
            continue;
        };
        if start < at {
            out.push(Part::Text(&text[start..at]));
        }
        out.push(Part::Word { word, sounds });
        at += length;
        start = at;
    }
    if start < text.len() {
        out.push(Part::Text(&text[start..]));
    }
    out
}

/// `text` with each possessive `'s` that comes after an inline form in that form: `[nginx](/…/)'s` is `[nginx's](/…/)`.
fn with_possessives(text: &str) -> String {
    let parts = parts(text);
    let s_at = |i: usize| match parts.get(i) {
        Some(Part::Text(after)) => possessive_at(after),
        _ => "",
    };
    let mut out = String::with_capacity(text.len());
    for (i, part) in parts.iter().enumerate() {
        match *part {
            // A text that is not the first part comes after a word.
            Part::Text(text) => out.push_str(if i > 0 { &text[s_at(i).len()..] } else { text }),
            Part::Word { word, sounds } if s_at(i + 1).is_empty() => {
                out.push_str(&inline(word, sounds));
            }
            Part::Word { word, sounds } => {
                out.push_str(&inline(&format!("{word}{}", s_at(i + 1)), &with_s(sounds)));
            }
        }
    }
    out
}

/// `text` with each inline form `[word](/sounds/)` replaced by its word.
pub(crate) fn written_words(text: &str) -> String {
    let written = |part| match part {
        Part::Text(text) => text,
        Part::Word { word, .. } => word,
    };
    parts(text).into_iter().map(written).collect()
}

/// What a speech server gets for the written words of a cue.
#[derive(Default)]
pub(crate) struct ServerText {
    /// The text of each written word: the words of the spoken step, or the word itself when it has a reading. A form of two
    /// written words (`R$ 20`) is read in one piece: the sign has no words, and the number has all of them.
    pub(crate) words: Vec<String>,
    /// The sounds of each word that has a reading, of the author or of the tables. Its place is that in all of `words`: the
    /// parts between the spaces.
    pub(crate) ipa: Vec<WordSounds>,
}

/// What a speech server gets for `words`, the written words of a cue. Each voice says the same words: the voices of aula
/// read [`said`] too.
pub(crate) fn for_server(words: &[&str], front_end: FrontEnd) -> ServerText {
    let mut out = ServerText::default();
    let mut before = 0;
    for said in said(words, front_end) {
        let parts = parts(&said);
        let mut text = String::new();
        for (i, part) in parts.iter().enumerate() {
            match *part {
                Part::Text(joint) => text.push_str(&apart(joint, i > 0, i + 1 < parts.len())),
                Part::Word { word, sounds } => {
                    text.push_str(word);
                    // Its opening marks are already there, in the same place.
                    let word = before + text.split_whitespace().count() as u32;
                    out.ipa.push(WordSounds { word, sounds: sounds.to_owned() });
                }
            }
        }
        before += text.split_whitespace().count() as u32;
        out.words.push(text);
    }
    out
}

/// `text`, which has a word with sounds before it (`after`) or after it (`before`). A place in the text of a speech server
/// has all the sounds of its word, so another word that is joined to it (`OS-level`, `TCP/IP`) gets a space. Marks stay
/// with their word.
fn apart(text: &str, after: bool, before: bool) -> String {
    let gap = |joint: &str| {
        if joint.contains(char::is_whitespace) {
            return joint.to_owned();
        }
        let close = joint.trim_end_matches(|c| OPENING.contains(c));
        format!("{} {}", close.trim_matches(['-', '/']), &joint[close.len()..])
    };
    let Some(first) = text.find(char::is_alphanumeric) else {
        return if after && before { gap(text) } else { text.to_owned() };
    };
    let last = text.trim_end_matches(|c: char| !c.is_alphanumeric()).len();
    let (lead, trail) = (&text[..first], &text[last..]);
    let lead = if after { gap(lead) } else { lead.to_owned() };
    let trail = if before { gap(trail) } else { trail.to_owned() };
    format!("{lead}{}{trail}", &text[first..last])
}

/// What a person hears for each of `words`: a word with a reading is its sounds, which have a space between two spoken
/// words.
pub(crate) fn heard(words: &[&str], front_end: FrontEnd) -> Vec<String> {
    let part = |part| match part {
        Part::Text(text) => text,
        Part::Word { sounds, .. } => sounds,
    };
    said(words, front_end).iter().map(|said| parts(said).into_iter().map(part).collect()).collect()
}

/// The words of a sentence that a program sends to a speech server, in the form of a cue: `text`, with the sounds `ipa`.
///
/// # Errors
///
/// A place that is not in the text, that is only a mark or that comes two times, and sounds that the language does not have.
pub(crate) fn of_server(
    text: &str,
    ipa: &[WordSounds],
    front_end: FrontEnd,
) -> Result<Vec<String>, Diagnostic> {
    // A square bracket of the text is never the start of an inline form.
    let text = text.replace('[', "(").replace(']', ")");
    let mut words: Vec<String> = text.split_whitespace().map(str::to_owned).collect();
    let count = plural(words.len(), "word", "words");
    for WordSounds { word: place, sounds } in ipa {
        let word = place.checked_sub(1).and_then(|place| words.get_mut(place as usize));
        let Some(word) = word else {
            let message = format!("`ipa` has the word {place}, and the text has {count}");
            return Err(Diagnostic::error(message));
        };
        if has_inline_form(word) {
            return Err(Diagnostic::error(format!("`ipa` has the word {place} two times")));
        }
        let (lead, core, trail) = marks(word);
        if core.is_empty() {
            let message = format!("the word {place} of the text, {word:?}, is only a mark");
            return Err(Diagnostic::error(message));
        }
        let sounds = reading(sounds, front_end)
            .map_err(|why| Diagnostic::error(format!("the sounds of {core:?}: {why}")))?;
        *word = format!("{lead}{}{trail}", inline(core, &sounds));
    }
    Ok(words)
}

/// The middle of a token: the token with no marks around it and no possessive `'s`.
pub(crate) fn middle(t: &str, front_end: FrontEnd) -> &str {
    let core = marks(t).1;
    if !front_end.has_possessive() {
        return core;
    }
    let s = core.char_indices().rev().nth(1).map_or(core.len(), |(i, _)| i);
    if possessive_at(&core[s..]).is_empty() { core } else { &core[..s] }
}

/// The words of the reading of token `t`, when it is a word with two readings and this lexicon gives it one (issue
/// #495): the maths functions `sin` and `cos` ("sine", "koz"), or the English word "sin" and "cosine". `aula check`
/// gives a note for each one, as for a number or a sign that the spoken step guesses.
pub(crate) fn ambiguous(t: &str) -> Option<&'static str> {
    match middle(t, FrontEnd::British).to_ascii_lowercase().as_str() {
        "sin" => Some("sine"),
        "cos" => Some("koz"),
        _ => None,
    }
}

/// The words of a cue, each with how sure the spoken step of `front_end` is of it. A word of the tables of this file
/// is read.
pub(crate) fn read(words: &[&str], front_end: FrontEnd) -> Vec<Said> {
    let mut read = spoken::read(words, front_end.language());
    for (word, said) in words.iter().zip(&mut read) {
        if front_end == FrontEnd::British && entry(middle(word, front_end)).is_some() {
            said.sure = Sure::Read;
        }
    }
    read
}

/// An entry of the project lexicon.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct LexiconEntry {
    /// The written word.
    pub word: String,
    /// Its sounds, in the International Phonetic Alphabet.
    pub ipa: String,
}

/// The project lexicon (`theme.narration.lexicon`, issue #483): each written word of the
/// project and its sounds. The narrator speaks a word of it as a `pronounce` word: the
/// script splits each `say` at its words (`Project::split`), so the written word keeps its
/// word time. It comes before the tables of this file, which do not read a word in the
/// inline form.
///
/// The match is the match of `token`: the whole word, after opening marks and before
/// closing marks, with or without a possessive `'s`. The case must be the same, but a key that
/// starts with a lowercase letter also matches the word with a capital first letter (the start
/// of a sentence).
#[derive(Clone, Debug, Default)]
pub(crate) struct Project {
    /// Each key and its sounds.
    words: Vec<(String, String)>,
    /// True when a word can have a possessive `'s` ([`FrontEnd::has_possessive`]).
    possessive: bool,
}

/// True when `key` can be a key of the project lexicon: one word with no space, no square
/// bracket, and no mark at its start or end that the match takes away.
pub(crate) fn is_project_key(key: &str) -> bool {
    !key.contains(|c: char| c.is_whitespace() || c == '[' || c == ']')
        && key.chars().any(char::is_alphanumeric)
        && marks(key) == ("", key, "")
}

/// `word` with a capital first letter.
fn capital(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

impl Project {
    /// The lexicon of `words` (a key and its sounds), for text of `front_end`. A later key replaces
    /// an earlier one, as in a JavaScript object.
    fn new(words: Vec<(String, String)>, front_end: FrontEnd) -> Project {
        Project { words: words.into_iter().rev().collect(), possessive: front_end.has_possessive() }
    }

    /// The sounds of `word`: its key, or the key in lower case of a word with a capital first
    /// letter.
    fn find(&self, word: &str) -> Option<&String> {
        let same = self.words.iter().find(|(w, _)| w == word);
        let capitalised = || {
            self.words
                .iter()
                .find(|(w, _)| w.starts_with(|c: char| c.is_lowercase()) && capital(w) == word)
        };
        same.or_else(capitalised).map(|(_, sounds)| sounds)
    }

    /// The sounds of the middle of a token (the token with no marks): a word of the lexicon,
    /// or a word of the lexicon with its possessive `'s`.
    fn sounds(&self, core: &str) -> Option<String> {
        if let Some(sounds) = self.find(core) {
            return Some(sounds.clone());
        }
        if !self.possessive {
            return None;
        }
        let s = core.char_indices().rev().nth(1).map(|(i, _)| i)?;
        let sounds = self.find(&core[..s])?;
        (possessive_at(&core[s..]).len() == core.len() - s).then(|| with_s(sounds))
    }

    /// The parts of `text`: plain text (none), and each word of the lexicon with its sounds.
    /// The parts in order are `text`. A word in the inline form (a `pronounce` word) stays
    /// in the plain text.
    pub(crate) fn split(&self, text: &str) -> Vec<(String, Option<String>)> {
        let mut out: Vec<(String, Option<String>)> = Vec::new();
        let mut plain = String::new();
        let mut at = 0;
        for t in aula_stage::words(text) {
            // `words` gives slices of `text`: the start of each is its byte offset.
            let start = t.as_ptr() as usize - text.as_ptr() as usize;
            plain.push_str(&text[at..start]);
            at = start + t.len();
            let (lead, core, trail) = marks(t);
            let found =
                (!core.is_empty() && !has_inline_form(t)).then(|| self.sounds(core)).flatten();
            match found {
                Some(p) => {
                    plain.push_str(lead);
                    if !plain.is_empty() {
                        out.push((std::mem::take(&mut plain), None));
                    }
                    out.push((core.to_string(), Some(p)));
                    plain.push_str(trail);
                }
                None => plain.push_str(t),
            }
        }
        plain.push_str(&text[at..]);
        if !plain.is_empty() || out.is_empty() {
            out.push((plain, None));
        }
        out
    }
}

/// The front end of a narration language: the G2P that reads its words. Each export that reads
/// a `say` takes the language and gives its front end to the project rules and to the speech of
/// aula-voice.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum FrontEnd {
    /// English.
    British,
    /// Brazilian Portuguese.
    Portuguese,
    /// Spanish.
    Spanish,
}

impl FrontEnd {
    /// The front end of the narration language `language`.
    pub fn of(language: NarrationLanguage) -> FrontEnd {
        match language {
            NarrationLanguage::En => FrontEnd::British,
            NarrationLanguage::PtBr => FrontEnd::Portuguese,
            NarrationLanguage::Es => FrontEnd::Spanish,
        }
    }

    /// True when a word can have a possessive `'s`, which is not a part of the word: only in English.
    fn has_possessive(self) -> bool {
        self == FrontEnd::British
    }
}

/// The sounds `ipa` of a reading, with one space between two spoken words, or why the narrator of `front_end` cannot speak
/// them.
fn reading(ipa: &str, front_end: FrontEnd) -> Result<String, String> {
    ipa::symbols(front_end.language(), ipa)?;
    Ok(ipa.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// The error of the reading of `word` in `place`, which starts its text and its code.
fn bad_reading(place: &str, word: &str, why: &str) -> Diagnostic {
    Diagnostic::error(format!("{place}: the reading of {word:?}: {why}"))
        .code(format!("{place}-ipa"))
        .hint("give all the sounds of the word in the International Phonetic Alphabet: { ipa: \"…\" }")
}

/// The spoken parts of one part of a `say` (a `say` item, the title or a heading). Plain text is split at
/// the words of the project lexicon: each is a `pronounce` word. A reading with a sound that the language does not have is
/// the error.
pub(crate) fn spoken_parts(
    part: &SayPart,
    lexicon: &Project,
    front_end: FrontEnd,
) -> Result<Vec<SpokenPart>, Diagnostic> {
    let written = &part.text;
    if let Some(ipa) = &part.ipa {
        let sounds =
            reading(ipa, front_end).map_err(|why| bad_reading("pronounce", written, &why))?;
        return Ok(vec![SpokenPart::Pronounce { written: written.clone(), sounds }]);
    }
    let parts = lexicon.split(written).into_iter().map(|(text, sounds)| match sounds {
        Some(sounds) => SpokenPart::Pronounce { written: text, sounds },
        None => SpokenPart::Text(text),
    });
    Ok(parts.collect())
}

/// The project lexicon of `entries`, and the problems of its entries, at `place`. An entry
/// with a problem is left out of the lexicon.
pub(crate) fn project(
    entries: &[LexiconEntry],
    place: &Location,
    front_end: FrontEnd,
) -> (Project, Vec<Diagnostic>) {
    let mut words = Vec::new();
    let mut problems = Vec::new();
    for LexiconEntry { word, ipa } in entries {
        if !is_project_key(word) {
            let key = Diagnostic::error(format!("lexicon: the key {word:?} is not one word"));
            problems.push(key.code("lexicon-key").at(place.clone()).hint(
                "write one word with no space, no square bracket and no mark at its start or end: the match finds the marks around the word and a possessive `'s`",
            ));
            continue;
        }
        match reading(ipa, front_end) {
            Ok(sounds) => words.push((word.clone(), sounds)),
            Err(why) => problems.push(bad_reading("lexicon", word, &why).at(place.clone())),
        }
    }
    (Project::new(words, front_end), problems)
}

#[cfg(test)]
mod server_tests {
    use super::{FrontEnd, for_server, of_server};

    /// The text of `words`, with `|` between two written words, and each word that has sounds with its place.
    fn of(text: &str, front_end: FrontEnd) -> (String, Vec<(u32, String)>) {
        let server = for_server(&aula_stage::words(text), front_end);
        let ipa = server.ipa.into_iter().map(|one| (one.word, one.sounds)).collect();
        (server.words.join("|"), ipa)
    }

    #[test]
    fn a_word_with_a_reading_keeps_its_spelling_and_its_place_is_after_the_words_of_the_numbers() {
        for (text, said, ipa) in [
            ("It takes 50 ms -> x.", "It|takes|fifty|milliseconds|arrow|x.", &[][..]),
            // A word of the author, with its marks, after a number of two words.
            (
                "The 42 files, ([nginx](/ˈɛndʒɪn ˈɛks/)), run.",
                "The|forty two|files,|(nginx),|run.",
                &[(5, "ˈɛndʒɪn ˈɛks")],
            ),
            // Two spoken words are one place.
            ("An [I/O](/ˌaɪ ˈəʊ/) call.", "An|I/O|call.", &[(2, "ˌaɪ ˈəʊ")]),
            // The words of the tables: alone, with a digit, and in a word that the step writes as three.
            (
                "The JSON, ipv4 and package.json files.",
                "The|JSON,|ipv4|and|package dot json|files.",
                &[(2, "ˈdʒeɪsən"), (3, "ˌaɪˌpiːˈviː ˈfɔː"), (7, "ˈdʒeɪsən")],
            ),
            // The possessive is a part of the word.
            (
                "[nginx](/ˈɛndʒɪn ˈɛks/)'s and [George](/ˈdʒɔːdʒ/)’s, and JSON's.",
                "nginx's|and|George’s,|and|JSON's.",
                &[(1, "ˈɛndʒɪn ˈɛksɪz"), (3, "ˈdʒɔːdʒɪz"), (5, "ˈdʒeɪsənz")],
            ),
            // A word joined to a word with sounds gets its own place.
            (
                "An OS-level, \"json-yaml\" [TCP](/ˌtiːˌsiːˈpiː/)/[IP](/ˌaɪˈpiː/) link.",
                "An|OS level,|\"json yaml\"|TCP IP|link.",
                &[
                    (2, "ˌəʊˈɛs"),
                    (4, "ˈdʒeɪsən"),
                    (5, "ˈjæməl"),
                    (6, "ˌtiːˌsiːˈpiː"),
                    (7, "ˌaɪˈpiː"),
                ],
            ),
            ("A non-([OS](/ˌəʊˈɛs/)) thing.", "A|non (OS)|thing.", &[(3, "ˌəʊˈɛs")]),
        ] {
            let ipa = ipa.iter().map(|(word, sounds)| (*word, (*sounds).to_owned())).collect();
            assert_eq!(of(text, FrontEnd::British), (said.to_owned(), ipa), "{text}");
        }
    }

    #[test]
    fn an_amount_of_two_words_is_read_in_one_piece() {
        let ipa = vec![(4, "ˈtʃaw".to_owned())];
        let said = of("custa R$ 20. [Ciao](/ˈtʃaw/)", FrontEnd::Portuguese);
        assert_eq!(said, ("custa||vinte reais.|Ciao".to_owned(), ipa.clone()));
        let said = of("cuesta $ 20 [Ciao](/ˈtʃaw/)", FrontEnd::Spanish);
        assert_eq!(said, ("cuesta||veinte pesos|Ciao".to_owned(), ipa));
    }

    /// aula-cloud is a speech server that gets what aula sends.
    #[test]
    fn a_speech_server_reads_what_aula_sends() {
        for text in [
            "The 42 files, ([nginx](/ˈɛndʒɪn ˈɛks/)), run.",
            "[nginx](/ˈɛndʒɪn ˈɛks/)'s OS-level \"JSON\" is package.json.",
        ] {
            let words = aula_stage::words(text);
            let sent = for_server(&words, FrontEnd::British);
            let text = sent.words.join(" ");
            let read = of_server(&text, &sent.ipa, FrontEnd::British).unwrap();
            let words: Vec<&str> = read.iter().map(String::as_str).collect();
            let again = for_server(&words, FrontEnd::British);
            assert_eq!((again.words.join(" "), again.ipa), (text, sent.ipa));
        }
    }
}

#[cfg(test)]
mod project_tests {
    use super::{FrontEnd, Project, inline, is_project_key};

    /// The English lexicon of `words`: a key and its sounds.
    fn lexicon(words: &[(&str, &str)]) -> Project {
        let words = words.iter().map(|(w, p)| (w.to_string(), p.to_string())).collect();
        Project::new(words, FrontEnd::British)
    }

    /// `text` with each word of `lexicon` in the inline form `[word](/sounds/)`.
    fn apply(lexicon: &Project, text: &str) -> String {
        let part = |(t, sounds): (String, Option<String>)| match sounds {
            Some(sounds) => inline(&t, &sounds),
            None => t,
        };
        lexicon.split(text).into_iter().map(part).collect()
    }

    fn project() -> Project {
        lexicon(&[
            ("aula", "ˈaʊlə"),
            ("Mobject", "ˈɛm ˈɒbʤɪkt"),
            ("GB", "ɡɹˈeɪt bɹˈɪtən"),
            ("Node.js", "nˈəʊd ʤˈeɪɛs"),
        ])
    }

    #[test]
    fn a_word_of_the_project_becomes_the_inline_form() {
        let p = project();
        assert_eq!(apply(&p, "I like aula."), "I like [aula](/ˈaʊlə/).");
        assert_eq!(apply(&p, "the Mobject class"), "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class");
        assert_eq!(apply(&p, "in GB, then"), "in [GB](/ɡɹˈeɪt bɹˈɪtən/), then");
        assert_eq!(apply(&p, "Node.js."), "[Node.js](/nˈəʊd ʤˈeɪɛs/).");
        // The spaces of the text stay as they are.
        assert_eq!(apply(&p, "a\n  aula  b "), "a\n  [aula](/ˈaʊlə/)  b ");
        assert_eq!(apply(&p, ""), "");
        // A `pronounce` word stays as it is, also with spaces in its phonemes.
        assert_eq!(apply(&p, "[aula](/æ b/) aula"), "[aula](/æ b/) [aula](/ˈaʊlə/)");
    }

    #[test]
    fn the_match_has_marks_around_the_word_and_a_possessive() {
        let p = project();
        assert_eq!(apply(&p, "(aula)"), "([aula](/ˈaʊlə/))");
        assert_eq!(apply(&p, "“aula”,"), "“[aula](/ˈaʊlə/)”,");
        assert_eq!(apply(&p, "aula's engine"), "[aula's](/ˈaʊləz/) engine");
        assert_eq!(apply(&p, "aula’s"), "[aula’s](/ˈaʊləz/)");
        assert_eq!(apply(&p, "Mobject's"), "[Mobject's](/ˈɛm ˈɒbʤɪkts/)");
        // Only the whole word.
        for text in ["aulas", "x(aula", "aula-based", "a/aula", "aula'll", "Mobjects"] {
            assert_eq!(apply(&p, text), text);
        }
    }

    #[test]
    fn the_case_is_the_same_or_a_capital_first_letter_of_a_lowercase_key() {
        let p = project();
        assert_eq!(apply(&p, "Aula is"), "[Aula](/ˈaʊlə/) is");
        for text in ["AULA", "aUla", "mobject", "MOBJECT", "gb", "Gb"] {
            assert_eq!(apply(&p, text), text);
        }
        // A key with the capital letter comes before the lowercase key.
        let both = lexicon(&[("aula", "a"), ("Aula", "b")]);
        assert_eq!(apply(&both, "aula Aula"), "[aula](/a/) [Aula](/b/)");
    }

    #[test]
    fn a_later_key_replaces_an_earlier_one() {
        let p = lexicon(&[("aula", "a"), ("aula", "b")]);
        assert_eq!(apply(&p, "aula"), "[aula](/b/)");
    }

    #[test]
    fn the_parts_in_order_are_the_text() {
        let p = project();
        assert_eq!(
            p.split("So (aula's) GB."),
            vec![
                ("So (".to_string(), None),
                ("aula's".to_string(), Some("ˈaʊləz".to_string())),
                (") ".to_string(), None),
                ("GB".to_string(), Some("ɡɹˈeɪt bɹˈɪtən".to_string())),
                (".".to_string(), None),
            ]
        );
        assert_eq!(p.split("no words"), vec![("no words".to_string(), None)]);
        assert_eq!(p.split(""), vec![(String::new(), None)]);
    }

    #[test]
    fn a_word_has_a_possessive_only_in_english() {
        let words = vec![("Felix".to_string(), "fˈilɪks".to_string())];
        let portuguese = Project::new(words.clone(), FrontEnd::Portuguese);
        assert_eq!(apply(&portuguese, "Felix's Felix"), "Felix's [Felix](/fˈilɪks/)");
        assert_eq!(
            Project::new(words, FrontEnd::British).split("Felix's"),
            vec![("Felix's".to_string(), Some("fˈilɪksɪz".to_string()))]
        );
    }

    #[test]
    fn a_word_before_each_end_mark_is_the_word() {
        let p = project();
        for end in [".", "?", "!", "…", "?!", "!\"", "!)", "]…"] {
            assert_eq!(apply(&p, &format!("aula{end}")), format!("[aula](/ˈaʊlə/){end}"));
        }
    }

    #[test]
    fn a_key_is_one_word() {
        for key in ["aula", "Mobject", "GB", "Node.js", "addUpdater", "f(x)", "C++", "x²"] {
            assert!(is_project_key(key), "{key}");
        }
        for key in ["", " ", "two words", "a\tb", "[aula]", "(aula)", "aula.", "\"aula\"", "--"] {
            assert!(!is_project_key(key), "{key}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{CASED, FrontEnd, WORDS, ambiguous, middle};

    fn apply(text: &str) -> String {
        super::say(text, FrontEnd::British).unwrap()
    }

    #[test]
    fn an_inline_form_of_the_text_stays_as_it_is() {
        // A `pronounce` word of a say: the lexicon does not read it, also with spaces in it.
        assert_eq!(
            apply("the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"),
            "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"
        );
        assert_eq!(
            apply("4 [GB](/ɡˈɪɡə bˌaɪts/), in  JSON [1]."),
            "four [GB](/ɡˈɪɡə bˌaɪts/), in [JSON](/ʤˈeɪsən/) (one)."
        );
        for front_end in [FrontEnd::Portuguese, FrontEnd::Spanish] {
            assert_eq!(
                super::say("o [Docker](/ˈdokeɾ/) aqui", front_end).unwrap(),
                "o [Docker](/dˈokeɾ/) aqui"
            );
        }
    }

    #[test]
    fn no_digit_gets_past_the_lexicon() {
        for (text, front_end) in [
            (
                "It costs $1.5 million, 3.5 seconds, v1.2 and 1,024 files in 2024.",
                FrontEnd::British,
            ),
            (
                "Custa R$ 3,5 milhões, 1.024 arquivos em 2024, às 9:30 de 02/12/2026.",
                FrontEnd::Portuguese,
            ),
            (
                "Cuesta $ 3,5 millones, 1.024 archivos en 2024, a las 9:30 del 02/12/2026.",
                FrontEnd::Spanish,
            ),
        ] {
            let said = super::say(text, front_end).unwrap();
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{said}");
        }
    }

    #[test]
    fn a_word_of_the_tables_with_a_digit_keeps_its_phonemes() {
        assert_eq!(apply("the ipv4 address"), "the [ipv4](/ˌaɪpˌiːvˈiː fˈɔː/) address");
        assert_eq!(super::say("o ipv4", FrontEnd::Portuguese).unwrap(), "o ipv quatro");
    }

    #[test]
    fn an_ambiguous_word_has_the_words_of_its_reading() {
        for (t, said) in [
            ("sin", Some("sine")),
            ("(Sin),", Some("sine")),
            ("cos", Some("koz")),
            ("sine", None),
            ("sinh", None),
        ] {
            assert_eq!(ambiguous(t), said, "{t}");
        }
    }

    #[test]
    fn the_middle_of_a_token_has_no_marks_and_no_possessive() {
        for (t, m) in [("(Manim),", "Manim"), ("“Manim's”", "Manim"), ("Manim’s.", "Manim")] {
            assert_eq!(middle(t, FrontEnd::British), m);
        }
        for t in ["Node.js", "f(x)", "s", "*"] {
            assert_eq!(middle(t, FrontEnd::British), t);
        }
    }

    /// Another symbol is another sound of the word, and the narrator makes each kept sentence with it again.
    #[test]
    fn each_word_of_the_tables_has_its_symbols() {
        let rows: Vec<(&str, &str)> = include_str!("../tests/data/lexicon.tsv")
            .lines()
            .filter_map(|row| row.split_once('\t'))
            .collect();
        let words = |rows: &[(&'static str, &'static str)]| -> Vec<&str> {
            rows.iter().map(|(w, _)| *w).collect()
        };
        assert_eq!(words(&rows), [words(WORDS), words(CASED)].concat());
        for (w, p) in rows {
            assert_eq!(apply(w), format!("[{w}](/{p}/)"), "{w}");
            if !CASED.iter().any(|(c, _)| *c == w) {
                let upper = w.to_ascii_uppercase();
                assert_eq!(apply(&upper), format!("[{upper}](/{p}/)"), "{upper}");
            }
        }
    }

    #[test]
    fn a_cased_entry_matches_only_its_case() {
        for text in ["Quic Smith", "a quic", "my nan", "the os module", "Ok, so", "nAn"] {
            assert_eq!(apply(text), text);
        }
        assert_eq!(apply("OS"), "[OS](/ˌəʊˈɛs/)");
    }

    #[test]
    fn a_plural_of_capitals_has_the_phonemes_and_s() {
        assert_eq!(apply("IDEs"), "[IDEs](/ˌaɪdˌiːˈiːz/)");
        assert_eq!(apply("GUIDs"), "[GUIDs](/ɡˈuːɪdz/)");
        assert_eq!(apply("the ides"), "the ides");
    }

    #[test]
    fn a_word_of_the_table_in_the_words_of_the_step_becomes_the_inline_form() {
        for (text, expected) in [
            ("24kHz", "twenty four kilohertz"),
            ("60 Hz", "sixty hertz"),
            (".json", "dot [json](/ʤˈeɪsən/)"),
            ("(.yml)", "(dot [yml](/jˈæməl/))"),
            ("join.wasm", "join dot [wasm](/wˈɒzəm/)"),
            ("package.json", "package dot [json](/ʤˈeɪsən/)"),
            ("Open package.json.", "Open package dot [json](/ʤˈeɪsən/)."),
            ("package.json's keys", "package dot [json's](/ʤˈeɪsənz/) keys"),
            ("Node.js", "Node dot J S"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_word_of_the_table_after_a_hyphen_is_a_word() {
        assert_eq!(apply("json-yaml"), "[json](/ʤˈeɪsən/)-[yaml](/jˈæməl/)");
        assert_eq!(apply("OS-level"), "[OS](/ˌəʊˈɛs/)-level");
        assert_eq!(apply("a-yaml."), "a-[yaml](/jˈæməl/).");
        assert_eq!(apply("well-known"), "well-known");
    }

    #[test]
    fn each_word_of_the_table_becomes_the_inline_form() {
        for (text, expected) in [
            ("stdout", "[stdout](/stˈændəd ˈaʊt/)"),
            ("kHz", "[kHz](/kˈɪləʊhɜːts/)"),
            ("simd", "[simd](/sˈɪmdiː/)"),
            ("SIMD", "[SIMD](/sˈɪmdiː/)"),
            ("JSON", "[JSON](/ʤˈeɪsən/)"),
            ("json", "[json](/ʤˈeɪsən/)"),
            ("WASM", "[WASM](/wˈɒzəm/)"),
            ("TOML", "[TOML](/tˈɒməl/)"),
            ("println", "[println](/pɹˈɪnt lˈaɪn/)"),
            ("Noether", "[Noether](/nˈɜːtə/)"),
            ("config", "[config](/kˈɒnfɪɡ/)"),
            ("Config.", "[Config](/kˈɒnfɪɡ/)."),
            ("configs", "[configs](/kˈɒnfɪɡz/)"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn only_whole_words_match() {
        assert_eq!(apply("jsonish wasmtime rustcode"), "jsonish wasmtime rustcode");
        assert_eq!(
            apply("The WASM file, at 24 kHz."),
            "The [WASM](/wˈɒzəm/) file, at twenty four kilohertz."
        );
        assert_eq!(apply("(WASM)"), "([WASM](/wˈɒzəm/))");
    }

    #[test]
    fn a_possessive_is_inside_the_inline_form() {
        for (text, expected) in [
            ("Noether's voice", "[Noether's](/nˈɜːtəz/) voice"),
            ("Laplace’s file", "[Laplace’s](/ləplˈɑːsɪz/) file"),
            ("the kHz's", "the [kHz's](/kˈɪləʊhɜːtsɪz/)"),
            ("Noether'sBBC", "Noether'sBBC"),
            ("Noether'll", "Noether'll"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_word_joined_to_another_word_stays() {
        for (text, expected) in [
            ("(WASM)", "([WASM](/wˈɒzəm/))"),
            ("“WASM”", "“[WASM](/wˈɒzəm/)”"),
            ("'WASM'", "'[WASM](/wˈɒzəm/)'"),
            ("WASM-based", "[WASM](/wˈɒzəm/)-based"),
            ("x(WASM", "x(WASM"),
            ("-WASM", "-WASM"),
            ("a/WASM", "a [WASM](/wˈɒzəm/)"),
            ("WASM/WASM", "[WASM](/wˈɒzəm/) [WASM](/wˈɒzəm/)"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_changed_text_has_one_space_between_words() {
        assert_eq!(apply("a\n\tNoether  b\n"), "a [Noether](/nˈɜːtə/) b");
        assert_eq!(apply("a\n\tb  c\n"), "a\n\tb  c\n");
    }

    #[test]
    fn a_text_has_round_brackets() {
        assert_eq!(apply("[a] WASM"), "(a) [WASM](/wˈɒzəm/)");
        assert_eq!(apply("[a] b"), "(a) b");
    }

    #[test]
    fn other_text_does_not_change() {
        for text in [
            "It ends here.",
            "It ends here. Then it starts again...",
            "this and that, the U.S.",
            "It's done!",
            "",
        ] {
            assert_eq!(apply(text), text);
        }
    }
}
