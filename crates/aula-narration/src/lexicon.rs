//! The words of a cue as a voice gets them.
//!
//! 1. A word with a reading of the author (`pronounce` or the project lexicon) keeps it. A cue has it in the inline form,
//!    `[word](/sounds/)`.
//! 2. A name with a sign or a digit that aula knows (`C++`, `ipv4`) gets its sounds from the tables of this file.
//! 3. `aula_text_to_words` writes all the other words as a person says them, so no digit and no sign gets to a voice.
//! 4. A word that the G2P reads badly gets its sounds from the same tables.
//!
//! The match is the whole word. A plural of a word that ends in a capital letter (`IDEs`) gets the sounds of the word and
//! `s`.
//!
//! The sounds are in the standard IPA. A speech server gets them so ([`for_server`]). For the voices of aula,
//! `aula_voice_g2p::ipa` changes them into the phonemes ([`say`]).

use std::ops::Range;

use aula_contract::{NarrationLanguage, WordSounds};
use aula_diagnostic::{Diagnostic, plural};
use aula_text_to_words::{Language, OPENING, Unclear, composed, is_end_mark, text_to_words};
use aula_timing::{SayPart, has_inline_form, inline_form};
use aula_voice_g2p::ipa;
use aula_voice_g2p::neural::Given;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::say::{SayTexts, SpokenPart, say_texts};
use crate::unclear::{self, Source};

/// The words of one language and their sounds in the standard IPA: the stress mark is before the syllable.
struct Words {
    /// The match has any case.
    any: &'static [(&'static str, &'static str)],
    /// The match has this case only: in another case it is another word (`nan`, `os`).
    exact: &'static [(&'static str, &'static str)],
    /// The place of the language in the sounds of an ending.
    at: usize,
}

/// The endings of the files, with their sounds in English, Portuguese and Spanish: the G2P does not read all of them as a person
/// does. An ending needs its sounds in the three languages. The match has any case.
const ENDINGS: &[(&str, [&str; 3])] = &[
    ("css", ["ˌsiːˌɛsˈɛs", "ˌseˌɛsɪˈɛsɪ", "ˌseˌeseˈese"]),
    ("csv", ["ˌsiːˌɛsˈviː", "ˌseˌɛsɪˈve", "ˌseˌeseˈbe"]),
    ("html", ["ˌeɪtʃˌtiːˌɛmˈɛl", "aˌɡaˌteˌemɪˈɛlɪ", "ˌatʃeˌteˌemeˈele"]),
    ("jpg", ["ˈdʒeɪpɛɡ", "ˌʒɔtɐˌpeˈʒe", "ˌxotaˌpeˈxe"]),
    ("json", ["ˈdʒeɪsən", "ˈdʒejzõ", "ˈʝejson"]),
    ("jsonl", ["ˈdʒeɪsən ˈɛl", "ˈdʒejzõ ˈɛlɪ", "ˈʝejson ˈele"]),
    ("pdf", ["ˌpiːˌdiːˈɛf", "ˌpeˌdeˈɛfɪ", "ˌpeˌdeˈefe"]),
    ("php", ["ˌpiːˌeɪtʃˈpiː", "ˌpeaˌɡaˈpe", "ˌpeˌatʃeˈpe"]),
    ("png", ["ˌpiːˌɛnˈdʒiː", "ˌpeˌenɪˈʒe", "ˌpeˌeneˈxe"]),
    ("sql", ["ˌɛsˌkjuːˈɛl", "ˌɛsɪˌkeˈɛlɪ", "ˌeseˌkuˈele"]),
    ("svg", ["ˌɛsˌviːˈdʒiː", "ˌɛsɪˌveˈʒe", "ˌeseˌbeˈxe"]),
    ("toml", ["ˈtɒməl", "ˈtomew", "ˈtomel"]),
    ("txt", ["ˌtiːˌɛksˈtiː", "ˌteˌʃisˈte", "ˌteˌekisˈte"]),
    ("wasm", ["ˈwɒzəm", "ˈwazmɪ", "ˈwasem"]),
    ("wav", ["ˈweɪv", "ˈwejvɪ", "ˈwab"]),
    ("xml", ["ˌɛksˌɛmˈɛl", "ˌʃisˌemɪˈɛlɪ", "ˌekisˌemeˈele"]),
    ("yaml", ["ˈjæməl", "ˈjamew", "ˈʃamel"]),
    ("yml", ["ˈjæməl", "ˌipsiˌlõˌemɪˈɛlɪ", "ˌʃeˌemeˈele"]),
];

/// The endings that are another word with capital letters (`Rs 100`, `MD`): the match has this case only.
const SMALL_ENDINGS: &[(&str, [&str; 3])] = &[
    ("js", ["ˌdʒeɪˈɛs", "ˌʒɔtɐˈɛsɪ", "ˌxotaˈese"]),
    ("jsx", ["ˌdʒeɪˌɛsˈɛks", "ˌʒɔtɐˌɛsɪˈʃis", "ˌxotaˌeseˈekis"]),
    ("md", ["ˌɛmˈdiː", "ˌemɪˈde", "ˌemeˈde"]),
    ("mp", ["ˌɛmˈpiː", "ˌemɪˈpe", "ˌemeˈpe"]),
    ("py", ["ˈpaɪ", "ˈpaj", "ˈpaj"]),
    ("rs", ["ˌɑːˈɛs", "ˌɛʁɪˈɛsɪ", "ˌereˈese"]),
    ("ts", ["ˌtiːˈɛs", "ˌteˈɛsɪ", "ˌteˈese"]),
    ("tsx", ["ˌtiːˌɛsˈɛks", "ˌteˌɛsɪˈʃis", "ˌteˌeseˈekis"]),
];

/// The standard is British English, as a teacher says the word in a lesson.
const ENGLISH: Words = Words { any: ENGLISH_ANY, exact: ENGLISH_EXACT, at: 0 };

const ENGLISH_ANY: &[(&str, &str)] = &[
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
    // "EE-num", not "i-NUM".
    ("enum", "ˈiːnəm"),
    // "gigaflops", not "G F L O P S".
    ("gflops", "ˈɡɪɡəflɒps"),
    // "GOO-id", not "gid".
    ("guid", "ˈɡuːɪd"),
    // "hertz", not "H Z".
    ("hz", "ˈhɜːts"),
    // "I triple E", not "I E E E".
    ("ieee", "ˌaɪ ˈtɹɪpəl ˈiː"),
    // "I P V four", not "ipv four".
    ("ipv4", "ˌaɪˌpiːˈviː ˈfɔː"),
    ("ipv6", "ˌaɪˌpiːˈviː ˈsɪks"),
    // "I size", not "is-ize".
    ("isize", "ˈaɪ ˈsaɪz"),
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
    // "U size", not "use-ize".
    ("usize", "ˈjuː ˈsaɪz"),
    // "wazzy", not "W A S I".
    ("wasi", "ˈwɒzi"),
    // A unit after a number: `60 fps`.
    ("fps", "ˌɛfˌpiːˈɛs"),
];

const ENGLISH_EXACT: &[(&str, &str)] = &[
    // "nan", not "N A N".
    ("NaN", "ˈnæn"),
    // "O S", not "oss".
    ("OS", "ˌəʊˈɛs"),
    // "quick", not "Q U I C".
    ("QUIC", "ˈkwɪk"),
    ("csc", "ˈkəʊsɛk"),
    ("IDE", "ˌaɪˌdiːˈiː"),
    ("IO", "ˌaɪˈəʊ"),
    ("UK", "ˌjuːˈkeɪ"),
    // The names with a sign or a digit.
    (".NET", "ˈdɒt ˈnɛt"),
    ("2D", "ˌtuːˈdiː"),
    ("3D", "ˌθɹiːˈdiː"),
    ("3G", "ˌθɹiːˈdʒiː"),
    ("4G", "ˌfɔːˈdʒiː"),
    ("4K", "ˌfɔːˈkeɪ"),
    ("5G", "ˌfaɪvˈdʒiː"),
    ("C#", "ˌsiːˈʃɑːp"),
    ("C++", "ˌsiː ˌplʌs ˈplʌs"),
    ("F#", "ˌɛfˈʃɑːp"),
    ("GPT-4o", "ˌdʒiːˌpiːˈtiː ˌfɔːɹˈəʊ"),
    ("I/O", "ˌaɪˈəʊ"),
    ("N/A", "ˌɛnˈeɪ"),
    ("TCP/IP", "ˌtiːˌsiːˈpiː ˌaɪˈpiː"),
];

/// The names with a sign or a digit.
const PORTUGUESE: Words = Words {
    any: &[],
    exact: &[
        (".NET", "ˈdɔtʃɪ ˈnɛtʃɪ"),
        ("2D", "ˌdojzˈde"),
        ("3D", "ˌtɾeʒˈde"),
        ("3G", "ˌtɾeʒˈʒe"),
        ("4G", "ˌkwatɾʊˈʒe"),
        ("4K", "ˌkwatɾʊˈka"),
        ("5G", "ˌsĩkʊˈʒe"),
        ("C#", "ˌseˈʃaʁpɪ"),
        ("C++", "ˌse ˌmajz ˈmajs"),
        ("F#", "ˌɛfɪˈʃaʁpɪ"),
        ("GPT-4o", "ˌʒeˌpeˈte ˌkwatɾʊˈɔ"),
        ("I/O", "ˌajˈow"),
        ("N/A", "ˌenɪˈa"),
        ("TCP/IP", "ˌteˌseˈpe iˈpe"),
    ],
    at: 1,
};

/// The names with a sign or a digit.
const SPANISH: Words = Words {
    any: &[],
    exact: &[
        (".NET", "ˈdot ˈnet"),
        ("2D", "ˌdosˈde"),
        ("3D", "ˌtɾesˈde"),
        ("3G", "ˌtɾesˈxe"),
        ("4G", "ˌkwatɾoˈxe"),
        ("4K", "ˌkwatɾoˈka"),
        ("5G", "ˌsinkoˈxe"),
        ("C#", "ˌseˈʃaɾp"),
        ("C++", "ˌse ˌmas ˈmas"),
        ("F#", "ˌefeˈʃaɾp"),
        ("GPT-4o", "ˌxeˌpeˈte ˌkwatɾoˈo"),
        ("I/O", "ˌajˈow"),
        ("N/A", "ˌeneˈa"),
        ("TCP/IP", "ˌteˌseˈpe iˈpe"),
    ],
    at: 2,
};

impl Words {
    fn of(front_end: FrontEnd) -> &'static Words {
        match front_end {
            FrontEnd::British => &ENGLISH,
            FrontEnd::Portuguese => &PORTUGUESE,
            FrontEnd::Spanish => &SPANISH,
        }
    }

    /// The sounds of a word of the tables.
    fn find(&self, word: &str) -> Option<&'static str> {
        let any = |one: &str| one.eq_ignore_ascii_case(word);
        let ending = || {
            let small = SMALL_ENDINGS.iter().find(|(one, _)| *one == word);
            small.or_else(|| ENDINGS.iter().find(|(one, _)| any(one))).map(|(_, all)| all[self.at])
        };
        let exact = self.exact.iter().find(|(one, _)| *one == word);
        let name = exact.or_else(|| self.any.iter().find(|(one, _)| any(one)));
        name.map(|(_, sounds)| *sounds).or_else(ending)
    }

    /// The sounds of a word of the tables, or of the plural of one that ends in a capital letter (`IDEs`, `GUIDs`).
    fn sounds(&self, word: &str) -> Option<String> {
        let plural = || {
            let stem =
                word.strip_suffix('s').filter(|w| w.ends_with(|c: char| c.is_uppercase()))?;
            self.find(stem).map(with_s)
        };
        self.find(word).map(str::to_owned).or_else(plural)
    }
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

/// What is said for one written word: a text, and the sounds of each of its words that has them.
#[derive(Clone, Debug, Default)]
struct Said {
    text: String,
    /// The place of the word in `text`, and its sounds. They are in order.
    sounds: Vec<(Range<usize>, String)>,
}

impl Said {
    /// Adds `word` with its possessive `s`, or nothing.
    fn push(&mut self, word: &str, s: &str, sounds: Option<String>) {
        let start = self.text.len();
        self.text.push_str(word);
        self.text.push_str(s);
        if let Some(sounds) = sounds {
            let sounds = if s.is_empty() { sounds } else { with_s(&sounds) };
            self.sounds.push((start..self.text.len(), sounds));
        }
    }

    /// Adds all of `next`.
    fn append(&mut self, next: Said) {
        let start = self.text.len();
        self.text.push_str(&next.text);
        let sounds = next.sounds.into_iter();
        self.sounds.extend(sounds.map(|(at, sounds)| (start + at.start..start + at.end, sounds)));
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

/// One token of the text (no spaces in it). A word of the tables gets its sounds only when it is the first word of the
/// token, after opening marks only, and no other word is joined to it (a hyphen can join one: `WASM-based`). Elsewhere
/// (`x(WASM`, `-WASM`, `WASM'll`) the word stays as the G2P reads it.
fn token(token: &str, words: &Words) -> Said {
    let mut out = Said::default();
    let mut rest = token;
    let mut first = true;
    while let Some(start) = rest.find(char::is_alphanumeric) {
        let before = &rest[..start];
        out.text.push_str(before);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        // A dot at the end is a full stop, not a part of the word.
        let core = rest[..end].trim_end_matches('.');
        let after = &rest[core.len()..];
        let s = possessive_at(after);
        let tail = &after[s.len()..];
        let whole = first
            && before.chars().all(|c| OPENING.contains(c))
            && (tail.starts_with('-') || !tail.chars().any(char::is_alphanumeric));
        let sounds = words.sounds(core).filter(|_| whole);
        let s = if whole { s } else { "" };
        out.push(core, s, sounds);
        rest = &after[s.len()..];
        first = false;
    }
    out.text.push_str(rest);
    out
}

/// A token with hyphens (`json-yaml`) whose second or later part is a word of the tables: each part is read as a token,
/// since `token` gives sounds only to the first word of one. Other tokens go to `token` whole (`WASM-based`).
fn hyphens(t: &str, words: &Words) -> Said {
    let parts: Vec<&str> = t.split('-').collect();
    let later = |p: &&str| words.sounds(p.trim_end_matches(is_end_mark)).is_some();
    if parts.iter().skip(1).any(later) && parts.iter().all(|p| !p.is_empty()) {
        joined(parts.into_iter().map(|part| token(part, words)), "-")
    } else {
        token(t, words)
    }
}

/// `parts` with `joint` between two of them.
fn joined(parts: impl Iterator<Item = Said>, joint: &str) -> Said {
    parts
        .reduce(|mut all, next| {
            all.text.push_str(joint);
            all.append(next);
            all
        })
        .unwrap_or_default()
}

/// The marks before `word`, the word, and the marks after it. A closing bracket with its opening one in the word stays:
/// `f(x)`.
fn marks(word: &str) -> (&str, &str, &str) {
    let core = word.trim_start_matches(|c| OPENING.contains(c));
    let lead = &word[..word.len() - core.len()];
    let mut end = core.len();
    while let Some(c) = core[..end].chars().last() {
        let opened = || core[..end].matches('(').count() >= core[..end].matches(')').count();
        if !is_end_mark(c) || (c == ')' && opened()) {
            break;
        }
        end -= c.len_utf8();
    }
    (lead, &core[..end], &core[end..])
}

impl FrontEnd {
    /// The language of the words and of the neural G2P of this front end.
    pub(crate) fn language(self) -> Language {
        match self {
            FrontEnd::British => Language::English,
            FrontEnd::Portuguese => Language::Portuguese,
            FrontEnd::Spanish => Language::Spanish,
        }
    }
}

/// The words of a cue that have their sounds before the text is read: a reading of the author, or a name of the tables with
/// a sign or a digit (`C++`, `ipv4`).
fn given(word: &str, front_end: FrontEnd) -> Option<Said> {
    if has_inline_form(word) {
        return Some(readings(word, front_end));
    }
    let core = middle(word, front_end);
    let sounds =
        Words::of(front_end).sounds(core).filter(|_| !core.chars().all(char::is_alphabetic));
    let place = |sounds| {
        let start = core.as_ptr() as usize - word.as_ptr() as usize;
        let s = possessive_at(&word[start + core.len()..]);
        let s = if front_end.has_possessive() { s } else { "" };
        let mut said = Said { text: word[..start].to_owned(), sounds: vec![] };
        said.push(core, s, Some(sounds));
        said.text.push_str(&word[start + core.len() + s.len()..]);
        said
    };
    sounds.map(place)
}

/// The sounds of `word` in the tables of aula.
pub(crate) fn known(word: &str, front_end: FrontEnd) -> Option<String> {
    Words::of(front_end).sounds(word)
}

/// What is said for each of `words`, the written words of a sentence. A form of more than one written word has its words in
/// [`shared`] places.
///
/// # Errors
///
/// The parts of the sentence with no clear words, each with the numbers of its written words.
fn said(words: &[&str], front_end: FrontEnd) -> Result<Vec<Said>, Vec<(Range<usize>, Unclear)>> {
    let mut out: Vec<Said> = Vec::with_capacity(words.len());
    let mut text = String::new();
    let (mut places, mut known) = (Vec::with_capacity(words.len()), vec![]);
    for word in words {
        let said = given(word, front_end);
        let start = text.len();
        text.push_str(said.as_ref().map_or(word, |said| &said.text));
        places.push(start..text.len());
        // Only the word with the sounds is known: a mark after it is one of the sentence.
        let sounds = said.iter().flat_map(|said| &said.sounds);
        known.extend(sounds.map(|(place, _)| start + place.start..start + place.end));
        text.push(' ');
        out.push(said.unwrap_or_default());
    }
    // A given word can have a space in its inline form, so a place is not the number of a word of the text.
    let word_at = |byte: usize| places.partition_point(|place| place.end <= byte);
    let spoken = text_to_words(&text, front_end.language(), &known).map_err(|unclear| {
        let words = |at: &Range<usize>| word_at(at.start)..word_at(at.end - 1) + 1;
        unclear.into_iter().map(|one| (words(&one.written), one)).collect::<Vec<_>>()
    })?;
    for one in spoken {
        let (first, last) = (word_at(one.written.start), word_at(one.written.end - 1));
        for (words, said) in shared(&one.words, &words[first..=last]).iter().zip(&mut out[first..])
        {
            let tokens = words.iter().map(|token| hyphens(token, Words::of(front_end)));
            *said = joined(tokens, " ");
        }
    }
    Ok(out)
}

/// What is said for each of `words`, the written words of a sentence that has no error. [`unread_words`] finds the errors, in the
/// words of the author, and one of them is a short form with its point. So the point at the end of `words` ends the sentence: the
/// author wrote it, or aula put it after a heading or a title ("Modern art").
///
/// # Errors
///
/// Those of [`said`].
fn said_to_the_end(
    words: &[&str],
    front_end: FrontEnd,
) -> Result<Vec<Said>, Vec<(Range<usize>, Unclear)>> {
    let Some((last, before)) = words.split_last() else { return Ok(vec![]) };
    let letters = last.strip_suffix('.').filter(|one| !one.is_empty() && !one.ends_with('.'));
    let Some(letters) = letters else { return said(words, front_end) };
    let mut out = said(&[before, &[letters]].concat(), front_end)?;
    if let Some(last) = out.last_mut() {
        last.text.push('.');
    }
    Ok(out)
}

/// The words `said` of one form, in the places of its `written` words. A written word that is also said keeps its place:
/// "maio" of `2 de maio`. The words before it are those of the written word before it, and the words after the last one are
/// those of the last written word. So `R$ 20` is said in its last word, and its first one has nothing.
fn shared<'a>(said: &'a str, written: &[&str]) -> Vec<Vec<&'a str>> {
    let same = |a: &str, b: &str| marks(a).1 == marks(b).1;
    let mut rest: Vec<&str> = said.split_whitespace().collect();
    let mut out: Vec<Vec<&str>> = vec![vec![]; written.len()];
    for (at, word) in written.iter().enumerate() {
        let Some(place) = rest.iter().position(|said| same(said, word)) else { continue };
        let after = rest.split_off(place);
        out[at.saturating_sub(1)].extend(rest);
        out[at].push(after[0]);
        rest = after[1..].to_vec();
    }
    if let Some(last) = out.last_mut() {
        last.extend(rest);
    }
    out
}

/// The parts of `words`, the written words of a sentence, that have no clear words, each with the numbers of its written
/// words.
pub(crate) fn unread_words(words: &[&str], front_end: FrontEnd) -> Vec<(Range<usize>, Unclear)> {
    said(words, front_end).err().unwrap_or_default()
}

/// A text as the G2P gets it, and its words that have their phonemes.
pub(crate) type ForG2p = (String, Vec<Given>);

/// The sentence `text` as the G2P gets it: its words as they are said.
///
/// # Errors
///
/// A part of the text has no clear words, or the language does not have a sound of a reading.
pub(crate) fn say(text: &str, front_end: FrontEnd) -> Result<ForG2p, Diagnostic> {
    let said = said_or_error(&aula_timing::words(text), front_end)?;
    let said = said.into_iter().filter(|said| !said.text.is_empty());
    for_g2p(joined(said, " "), front_end)
}

/// Each of `words`, the written words of a sentence, as [`say`] says it in the sentence.
///
/// # Errors
///
/// Those of [`say`].
pub(crate) fn say_each(words: &[String], front_end: FrontEnd) -> Result<Vec<ForG2p>, Diagnostic> {
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    let said = said_or_error(&words, front_end)?.into_iter();
    said.map(|said| for_g2p(said, front_end)).collect()
}

fn said_or_error(words: &[&str], front_end: FrontEnd) -> Result<Vec<Said>, Diagnostic> {
    // The words of a request are clear here: `sentences_of` or `page_sentences` read them.
    said_to_the_end(words, front_end)
        .map_err(|mut unread| unclear::of_text(unread.swap_remove(0).1, Source::Say, None))
}

fn for_g2p(said: Said, front_end: FrontEnd) -> Result<ForG2p, Diagnostic> {
    let Said { text, sounds } = said;
    let given = sounds.into_iter().map(|(written, sounds)| {
        let phonemes = ipa::symbols(front_end.language(), &sounds).map_err(|why| {
            Diagnostic::error(format!("the reading of {:?}: {why}", &text[written.clone()]))
        })?;
        Ok(Given { written, phonemes })
    });
    let given = given.collect::<Result<_, Diagnostic>>()?;
    Ok((text, given))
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

/// The written word `word`, which has one inline form or more, with their sounds. The possessive `'s` after one is a part of
/// it: `[nginx](/…/)'s` is "nginx's".
fn readings(word: &str, front_end: FrontEnd) -> Said {
    let mut out = Said::default();
    let mut s = "";
    let parts = parts(word);
    for (i, part) in parts.iter().enumerate() {
        match *part {
            Part::Text(text) => out.text.push_str(&text[std::mem::take(&mut s).len()..]),
            Part::Word { word, sounds } => {
                if let (Some(Part::Text(after)), true) =
                    (parts.get(i + 1), front_end.has_possessive())
                {
                    s = possessive_at(after);
                }
                out.push(word, s, Some(sounds.to_owned()));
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

/// What a speech server gets for the written words of a sentence.
#[derive(Default)]
pub(crate) struct ServerText {
    /// What is said for each written word ([`shared`]).
    pub(crate) words: Vec<String>,
    /// The sounds of each word that has a reading, of the author or of the tables. Its place is that in all of `words`: the
    /// parts between the spaces.
    pub(crate) ipa: Vec<WordSounds>,
}

/// What a speech server gets for `words`, the written words of a sentence: the same words as the voices of aula. A sentence with a part
/// that is not clear has its written words: no voice gets it, because its script has the error.
pub(crate) fn for_server(words: &[&str], front_end: FrontEnd) -> ServerText {
    let mut out = ServerText::default();
    let mut before = 0;
    let as_written = |_| {
        let word = |word: &&str| Said { text: written_words(word), sounds: vec![] };
        words.iter().map(word).collect()
    };
    for Said { text: said, sounds } in said_to_the_end(words, front_end).unwrap_or_else(as_written)
    {
        let mut text = String::new();
        let mut at = 0;
        for (i, (place, sounds)) in sounds.iter().enumerate() {
            text.push_str(&apart(&said[at..place.start], i > 0, true));
            text.push_str(&said[place.clone()]);
            // Its opening marks are already there, in the same place.
            let word = before + text.split_whitespace().count() as u32;
            out.ipa.push(WordSounds { word, sounds: sounds.clone() });
            at = place.end;
        }
        text.push_str(&apart(&said[at..], at > 0, false));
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

/// Checks that `text` has no inline form.
///
/// # Errors
///
/// It has one.
pub(crate) fn no_reading(text: &str) -> Result<(), Diagnostic> {
    let word = aula_timing::words(text).into_iter().find(|word| has_inline_form(word));
    word.map_or(Ok(()), |word| {
        Err(Diagnostic::error(format!("the text has a reading in it: {word:?}"))
            .code(unclear::CODE))
    })
}

/// The words of a text that a program sends to a speech server, in the form of a cue: `text`, with the sounds `ipa`.
///
/// # Errors
///
/// An inline form in the text, a place that is not in the text, that is only a mark or that comes two times, and sounds that the
/// language does not have.
pub(crate) fn of_server(
    text: &str,
    ipa: &[WordSounds],
    front_end: FrontEnd,
) -> Result<Vec<String>, Diagnostic> {
    // Only `ipa` gives a reading: an inline form of the text is not one.
    no_reading(text).map_err(|error| {
        error.hint("give the sounds of a word in `ipa`, with the number of the word")
    })?;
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
/// script splits each `say` at its words (`Lexicon::split`), so the written word keeps its
/// word time. It comes before the tables of this file, which do not read a word in the
/// inline form.
///
/// The match is the match of `token`: the whole word, after opening marks and before
/// closing marks, with or without a possessive `'s`. The case must be the same, but a key that
/// starts with a lowercase letter also matches the word with a capital first letter (the start
/// of a sentence). The match is of the composed form of the key and of the word ([`composed`]).
#[derive(Clone, Debug, Default)]
pub struct Lexicon {
    /// Each key, in its composed form, and its sounds.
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

impl Lexicon {
    /// That of `entries`, for the texts of `language`.
    ///
    /// # Errors
    ///
    /// The first entry that is not correct: its key is not one word, or the language does not have a sound of its reading.
    pub fn of(entries: &[LexiconEntry], language: NarrationLanguage) -> Result<Self, Diagnostic> {
        let (lexicon, problems) = project(entries, FrontEnd::of(language));
        problems.into_iter().next().map_or(Ok(lexicon), Err)
    }

    /// The lexicon of `words` (a key and its sounds), for text of `front_end`. A later key replaces
    /// an earlier one, as in a JavaScript object.
    fn new(words: Vec<(String, String)>, front_end: FrontEnd) -> Lexicon {
        Lexicon { words: words.into_iter().rev().collect(), possessive: front_end.has_possessive() }
    }

    /// The sounds of `word`: its key, or the key in lower case of a word with a capital first
    /// letter.
    fn find(&self, word: &str) -> Option<&String> {
        let word = composed(word);
        let same = self.words.iter().find(|(w, _)| *w == word);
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

    /// `text` with each word of the lexicon in the inline form. A word that has a reading keeps it.
    ///
    /// # Errors
    ///
    /// A word of the lexicon is joined to another word.
    pub(crate) fn read(&self, text: &str) -> Result<String, Diagnostic> {
        let parts = self.split(text).into_iter().map(|(text, sounds)| match sounds {
            Some(sounds) => SpokenPart::Pronounce { written: text, sounds },
            None => SpokenPart::Text(text),
        });
        let SayTexts { spoken, problems, .. } = say_texts(&parts.collect::<Vec<_>>());
        problems.into_iter().next().map_or(Ok(spoken), |(code, message, hint)| {
            Err(Diagnostic::error(message).code(code).hint(hint))
        })
    }

    /// The parts of `text`: plain text (none), and each word of the lexicon with its sounds.
    /// The parts in order are `text`. A word in the inline form (a `pronounce` word) stays
    /// in the plain text.
    fn split(&self, text: &str) -> Vec<(String, Option<String>)> {
        let mut out: Vec<(String, Option<String>)> = Vec::new();
        let mut plain = String::new();
        let mut at = 0;
        for t in aula_timing::words(text) {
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

/// The front end of a narration language: its rules, and the G2P that reads its words.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum FrontEnd {
    /// English.
    British,
    /// Brazilian Portuguese.
    Portuguese,
    /// Spanish.
    Spanish,
}

impl FrontEnd {
    /// The front end of the narration language `language`.
    pub(crate) fn of(language: NarrationLanguage) -> FrontEnd {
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
    lexicon: &Lexicon,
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

/// The project lexicon of `entries`, and the problems of its entries. An entry with a problem is left out of the lexicon.
pub(crate) fn project(entries: &[LexiconEntry], front_end: FrontEnd) -> (Lexicon, Vec<Diagnostic>) {
    let mut words = Vec::new();
    let mut problems = Vec::new();
    for LexiconEntry { word, ipa } in entries {
        let word = composed(word);
        if !is_project_key(&word) {
            let key = Diagnostic::error(format!("lexicon: the key {word:?} is not one word"));
            problems.push(key.code("lexicon-key").hint(
                "write one word with no space, no square bracket and no mark at its start or end: the match finds the marks around the word and a possessive `'s`",
            ));
            continue;
        }
        match reading(ipa, front_end) {
            Ok(sounds) => words.push((word, sounds)),
            Err(why) => problems.push(bad_reading("lexicon", &word, &why)),
        }
    }
    (Lexicon::new(words, front_end), problems)
}

#[cfg(test)]
mod server_tests {
    use super::{FrontEnd, for_server, of_server};

    /// The text of `words`, with `|` between two written words, and each word that has sounds with its place.
    fn of(text: &str, front_end: FrontEnd) -> (String, Vec<(u32, String)>) {
        let server = for_server(&aula_timing::words(text), front_end);
        let ipa = server.ipa.into_iter().map(|one| (one.word, one.sounds)).collect();
        (server.words.join("|"), ipa)
    }

    #[test]
    fn a_word_with_a_reading_keeps_its_spelling_and_its_place_is_after_the_words_of_the_numbers() {
        for (text, said, ipa) in [
            (
                "It takes 50% at May 2, 2020.",
                "It|takes|fifty percent|at|May||the second, twenty twenty.",
                &[][..],
            ),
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
        let said = of("custa R$ 20, [Ciao](/ˈtʃaw/)", FrontEnd::Portuguese);
        assert_eq!(said, ("custa||vinte reais,|Ciao".to_owned(), ipa.clone()));
        let said = of("cuesta US$ 20 [Ciao](/ˈtʃaw/)", FrontEnd::Spanish);
        assert_eq!(said, ("cuesta||veinte dólares|Ciao".to_owned(), ipa));
    }

    /// aula-cloud is a speech server that gets what aula sends.
    #[test]
    fn a_speech_server_reads_what_aula_sends() {
        for text in [
            "The 42 files, ([nginx](/ˈɛndʒɪn ˈɛks/)), run.",
            "[nginx](/ˈɛndʒɪn ˈɛks/)'s OS-level \"JSON\" is package.json.",
        ] {
            let words = aula_timing::words(text);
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
    use super::{FrontEnd, Lexicon, inline, is_project_key};

    /// The English lexicon of `words`: a key and its sounds.
    fn lexicon(words: &[(&str, &str)]) -> Lexicon {
        let words = words.iter().map(|(w, p)| (w.to_string(), p.to_string())).collect();
        Lexicon::new(words, FrontEnd::British)
    }

    /// `text` with each word of `lexicon` in the inline form `[word](/sounds/)`.
    fn apply(lexicon: &Lexicon, text: &str) -> String {
        let part = |(t, sounds): (String, Option<String>)| match sounds {
            Some(sounds) => inline(&t, &sounds),
            None => t,
        };
        lexicon.split(text).into_iter().map(part).collect()
    }

    fn project() -> Lexicon {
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
        let portuguese = Lexicon::new(words.clone(), FrontEnd::Portuguese);
        assert_eq!(apply(&portuguese, "Felix's Felix"), "Felix's [Felix](/fˈilɪks/)");
        assert_eq!(
            Lexicon::new(words, FrontEnd::British).split("Felix's"),
            vec![("Felix's".to_string(), Some("fˈilɪksɪz".to_string()))]
        );
    }

    #[test]
    fn a_word_before_each_end_mark_is_the_word() {
        let p = project();
        for end in [".", "?", "!", "…", "?!", "!\"", "!)"] {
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
    use super::{ENDINGS, FrontEnd, SMALL_ENDINGS, Words, inline, middle};

    fn apply(text: &str) -> String {
        say(text, FrontEnd::British)
    }

    /// The words that the G2P gets for `text`, with each word that has its phonemes in the inline form.
    fn say(text: &str, front_end: FrontEnd) -> String {
        let (said, given) = super::say(text, front_end).unwrap();
        let mut out = String::new();
        let mut at = 0;
        for one in given {
            out.push_str(&said[at..one.written.start]);
            out.push_str(&inline(&said[one.written.clone()], &one.phonemes));
            at = one.written.end;
        }
        out + &said[at..]
    }

    #[test]
    fn an_inline_form_of_the_text_stays_as_it_is() {
        // A `pronounce` word of a say: the lexicon does not read it, also with spaces in it.
        assert_eq!(
            apply("the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"),
            "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class"
        );
        assert_eq!(
            apply("4 [GB](/ɡˈɪɡə bˌaɪts/), in  JSON."),
            "four [GB](/ɡˈɪɡə bˌaɪts/), in [JSON](/ʤˈeɪsən/)."
        );
        for front_end in [FrontEnd::Portuguese, FrontEnd::Spanish] {
            assert_eq!(say("o [Docker](/ˈdokeɾ/) aqui", front_end), "o [Docker](/dˈokeɾ/) aqui");
        }
    }

    #[test]
    fn no_digit_gets_past_the_lexicon() {
        for (text, front_end) in [
            ("It costs $1, 3.5 seconds, v1.2 and 1,024 files in May 2024.", FrontEnd::British),
            (
                "Custa R$ 3,5 milhões, 1.024 arquivos em maio de 2024, às 9h30 de 02/12/2026.",
                FrontEnd::Portuguese,
            ),
            (
                "Cuesta US$ 3,5 millones, 1024 archivos en mayo de 2024, a las 9h30 del 02/12/2026.",
                FrontEnd::Spanish,
            ),
        ] {
            let said = say(text, front_end);
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{said}");
        }
    }

    #[test]
    fn a_word_of_the_tables_with_a_digit_keeps_its_phonemes() {
        assert_eq!(apply("the ipv4 address"), "the [ipv4](/ˌaɪpˌiːvˈiː fˈɔː/) address");
        assert_eq!(say("o ipv4", FrontEnd::Portuguese), "o ipv quatro");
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

    fn has_symbols(word: &str, front_end: FrontEnd, phonemes: &str, any_case: bool) {
        assert_eq!(say(word, front_end), inline(word, phonemes));
        if any_case {
            let upper = word.to_ascii_uppercase();
            assert_eq!(say(&upper, front_end), inline(&upper, phonemes));
        }
    }

    /// Another symbol is another sound of the word, and the narrator makes each kept sentence with it again.
    #[test]
    fn each_word_of_the_tables_has_its_symbols() {
        let mut rows = include_str!("../tests/data/lexicon.tsv").lines();
        for front_end in [FrontEnd::British, FrontEnd::Portuguese, FrontEnd::Spanish] {
            let Words { any, exact, .. } = Words::of(front_end);
            for (n, (word, _)) in any.iter().chain(*exact).enumerate() {
                let row = rows.next().unwrap_or_default();
                let (kept, phonemes) = row.split_once('\t').unwrap_or((row, ""));
                assert_eq!(kept, *word);
                has_symbols(word, front_end, phonemes, n < any.len());
            }
        }
        // An ending of a file has one row, with its symbols in each language. `md` alone is a short form.
        for (n, (word, _)) in ENDINGS.iter().chain(SMALL_ENDINGS).enumerate() {
            let row: Vec<_> = rows.next().unwrap_or_default().split('\t').collect();
            let [kept, en, pt, es] = row[..] else { panic!("{word}: {row:?}") };
            assert_eq!(kept, *word);
            for (front_end, phonemes) in
                [(FrontEnd::British, en), (FrontEnd::Portuguese, pt), (FrontEnd::Spanish, es)]
            {
                if n < ENDINGS.len() {
                    has_symbols(word, front_end, phonemes, true);
                } else {
                    let said = say(&format!("name.{word}"), front_end);
                    assert!(said.ends_with(&inline(word, phonemes)), "{said}");
                }
            }
        }
        assert_eq!(rows.next(), None);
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
            ("24 kHz", "twenty four kilohertz"),
            ("60 Hz", "sixty hertz"),
            (".json", "dot [json](/ʤˈeɪsən/)"),
            ("(.yml)", "(dot [yml](/jˈæməl/))"),
            ("join.wasm", "join dot [wasm](/wˈɒzəm/)"),
            ("package.json", "package dot [json](/ʤˈeɪsən/)"),
            ("Open package.json.", "Open package dot [json](/ʤˈeɪsən/)."),
            ("package.json's keys", "package dot [json's](/ʤˈeɪsənz/) keys"),
            ("Node.js", "Node dot [js](/ʤˌeɪˈɛs/)"),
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
            ("khz", "[khz](/kˈɪləʊhɜːts/)"),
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
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_changed_text_has_one_space_between_words() {
        assert_eq!(apply("a\n\tNoether  b\n"), "a [Noether](/nˈɜːtə/) b");
        assert_eq!(apply("a\n\tb  c\n"), "a b c");
    }

    #[test]
    fn other_text_does_not_change() {
        for text in ["It ends here.", "Then it starts again...", "It's done!", ""] {
            assert_eq!(apply(text), text);
        }
    }
}
