//! aula's pronunciation lexicon: the words that the English G2P reads badly.
//!
//! The narrator reads the words of the spoken step first (`aula_voice_g2p::spoken`, #1541): it
//! writes numbers, amounts, units, dates, times, symbols and file names as words, for each
//! language, so no digit gets to a G2P or a voice. This lexicon then keeps only pronunciations:
//! for English, a word of [`WORDS`] (any case) or of [`CASED`] (this case only) gets the
//! inline form `[word](/phonemes/)`. The match is the whole word. A plural of a word that ends in
//! a capital letter (`IDEs`) gets the phonemes of the word and `s`. The CLI and the
//! browser read the same lexicon (`text::phonemize`).
//!
//! A text that the lexicon changes has one space between its words, and round brackets in place of
//! square ones (the inline form would take them).
//!
//! A word keeps its place in the word timings: the narrator reads each word of a cue alone with
//! the same phonemizer (`timesOfWords`), so the lexicon gives it the same phonemes there.

use aula_site::catalog::NarrationLanguage;
use aula_voice_g2p::spoken::{self, Language, OPENING, is_end_mark, marks};
use unicode_normalization::UnicodeNormalization;

/// The symbols of the phonemes of a language: those that its neural G2P writes. Each is of the token
/// table of the voices, which has other symbols too (`A` for eɪ), so a reading with one of those is
/// an error.
pub(crate) struct Symbols {
    /// The symbols of one character.
    one: &'static str,
    /// The symbols of more characters. A part of one is not a symbol, if it is not in `one` too.
    more: &'static [&'static str],
}

impl Symbols {
    /// The symbol at the start of `phonemes`: the longest one.
    fn first<'a>(&self, phonemes: &'a str) -> Option<&'a str> {
        let more = self.more.iter().filter(|s| phonemes.starts_with(**s)).map(|s| s.len()).max();
        let one = || phonemes.chars().next().filter(|c| self.one.contains(*c)).map(char::len_utf8);
        more.or_else(one).map(|length| &phonemes[..length])
    }

    /// The characters of `phonemes` that are not a part of a symbol, each one time.
    pub(crate) fn other(&self, phonemes: &str) -> String {
        let mut other = String::new();
        let mut rest = phonemes;
        while let Some(c) = rest.chars().next() {
            let symbol = self.first(rest);
            if symbol.is_none() && !other.contains(c) {
                other.push(c);
            }
            rest = &rest[symbol.map_or(c.len_utf8(), str::len)..];
        }
        other
    }

    /// True when the one character `c` is a symbol.
    pub(crate) fn has(&self, c: char) -> bool {
        self.one.contains(c)
    }
}

/// The symbols of English. A long vowel and a diphthong are each one symbol.
const ENGLISH_SYMBOLS: Symbols = Symbols {
    one: " ;:,.!?—…\"()“”ˈˌæɒəɛɪiʊuʌbdfhjklmnpstvwxzðŋɡɹʃʒθʤʧ",
    more: &[
        "eɪ",
        "aɪ",
        "aʊ",
        "ɔɪ",
        "əʊ",
        "ɪə",
        "ɛə",
        "ʊə",
        "iː",
        "uː",
        "ɑː",
        "ɔː",
        "ɜː",
        "æ\u{303}",
        "æ\u{303}ː",
        "ɑ\u{303}",
        "ɑ\u{303}ː",
        "ɒ\u{303}",
        "ɒ\u{303}ː",
        "ɔ\u{303}",
        "ɔ\u{303}ː",
        "ɛ\u{303}",
        "ɛ\u{303}ː",
    ],
};

/// The symbols of Portuguese. The tilde can be on each vowel.
const PORTUGUESE_SYMBOLS: Symbols = Symbols {
    one: " ;:,.!?—…\"()“”ˈˌ\u{303}aɐɛeiɪɔouʊbdfjklmnpstvwxzɡɲɾrʃʎʒʤʧ",
    more: &[],
};

/// The symbols of Spanish. The G2P also writes "¿" and "¡", which are not in the token table: the
/// narrator leaves them out.
const SPANISH_SYMBOLS: Symbols =
    Symbols { one: " ;:,.!?—…\"()“”¿¡ˈˌaeioubdfjklmnpstwxɡɲɾrʃʝʧ", more: &[] };

/// Each word, in lower case, and its phonemes. The match has any case. The phonemes use the
/// symbols of the English G2P ([`ENGLISH_SYMBOLS`]), with each stress mark before its vowel. The
/// standard is British English, as a teacher says the word in a lesson.
const WORDS: &[(&str, &str)] = &[
    // "arc cos", "arc sine", "arc tan", not "arcoz", "arksin", "arktan".
    ("arccos", "ˈɑːk kˈɒz"),
    ("arcsin", "ˈɑːk sˈaɪn"),
    ("arctan", "ˈɑːk tˈæn"),
    // "arg max", "arg min", not "ogmax".
    ("argmax", "ˈɑːɡ mˈæks"),
    ("argmin", "ˈɑːɡ mˈɪn"),
    // "ber-NOO-lee", not "ber-NOO-ee".
    ("bernoulli", "bɜːnˈuːli"),
    // "KOH-shee", not "KAW-chee".
    ("cauchy", "kˈəʊʃi"),
    // "change log", not "C H A N G E L O G".
    ("changelog", "ʧˈeɪnʤ lˈɒɡ"),
    // "CON-fig" (stress on the first syllable), not "con-FIG".
    ("config", "kˈɒnfɪɡ"),
    ("configs", "kˈɒnfɪɡz"),
    // "koz", the maths function, not "koss".
    ("cos", "kˈɒz"),
    // "cosec", not "C S C".
    ("csc", "kˈəʊsɛk"),
    // "EE-num", not "i-NUM".
    ("enum", "ˈiːnəm"),
    // "gigaflops", not "G F L O P S".
    ("gflops", "ɡˈɪɡəflɒps"),
    // "GOO-id", not "gid".
    ("guid", "ɡˈuːɪd"),
    // "hertz", not "H Z".
    ("hz", "hˈɜːts"),
    // "I D E", not "eyed".
    ("ide", "ˌaɪdˌiːˈiː"),
    // "I triple E", not "I E E E".
    ("ieee", "ˌaɪ tɹˈɪpəl ˈiː"),
    // "I O", not "Iowa".
    ("io", "ˌaɪˈəʊ"),
    // "I P V four", not "ipv four".
    ("ipv4", "ˌaɪpˌiːvˈiː fˈɔː"),
    ("ipv6", "ˌaɪpˌiːvˈiː sˈɪks"),
    // "I size", not "is-ize".
    ("isize", "ˈaɪ sˈaɪz"),
    // "jason", not "J S O N".
    ("json", "ʤˈeɪsən"),
    // "jason L", not "J S O N L".
    ("jsonl", "ʤˈeɪsən ˈɛl"),
    // "kilohertz", not "K H Z".
    ("khz", "kˈɪləʊhɜːts"),
    // "la-GRAHNZH", not "LAG-range".
    ("lagrange", "ləɡɹˈɑːnʤ"),
    // "la-PLAHSS", not "LAP-lace".
    ("laplace", "ləplˈɑːs"),
    // "LIBE-nits", not "LAYB-niz".
    ("leibniz", "lˈaɪbnɪts"),
    // "mute" (Rust), not "moot".
    ("mut", "mjˈuːt"),
    // "NER-ta", not "no there".
    ("noether", "nˈɜːtə"),
    // "PWAH-son", not "poison".
    ("poisson", "pwˈɑːsɒn"),
    // "print line", not "println".
    ("println", "pɹˈɪnt lˈaɪn"),
    // "ra-MAH-nu-jan".
    ("ramanujan", "ɹəmˈɑːnʊʤən"),
    // "read me", not "R E A D M E".
    ("readme", "ɹˈiːd mˌiː"),
    // "RAY-loo", not "R E L U".
    ("relu", "ɹˈeɪluː"),
    // "signum", not "S G N".
    ("sgn", "sˈɪɡnəm"),
    // "SIM-dee", not "S I M D".
    ("simd", "sˈɪmdiː"),
    // "sine", the maths function, not "sin".
    ("sin", "sˈaɪn"),
    // "shine", not "sin".
    ("sinh", "ʃˈaɪn"),
    // "square root", not "S Q R T".
    ("sqrt", "skwˈɛə ɹˈuːt"),
    // "standard error", "standard in", "standard out", not "S T D err".
    ("stderr", "stˈændəd ˈɛɹə"),
    ("stdin", "stˈændəd ˈɪn"),
    ("stdout", "stˈændəd ˈaʊt"),
    // "than", not "tan".
    ("tanh", "θˈæn"),
    // "teraflops", not "T F L O P S".
    ("tflops", "tˈɛɹəflɒps"),
    // "to do", not "T O D O".
    ("todo", "tˈuː dˈuː"),
    // "TOM-el", not "T O M L".
    ("toml", "tˈɒməl"),
    // "U size", not "use-ize".
    ("usize", "jˈuː sˈaɪz"),
    // "wazzy", not "W A S I".
    ("wasi", "wˈɒzi"),
    // "wazzum", not "W A S M".
    ("wasm", "wˈɒzəm"),
    // "wave", not "W A V".
    ("wav", "wˈeɪv"),
    // "YAM-el", not "W Y A M L" or "IM-el".
    ("yaml", "jˈæməl"),
    ("yml", "jˈæməl"),
    // The abbreviations that the spoken step puts alone: the ending of a file name (`dot js`), and a
    // letter or a unit before or after a number (`v 1.2`, `60 fps`).
    ("css", "sˌiːˌɛsˈɛs"),
    ("fps", "ˌɛfpˌiːˈɛs"),
    ("js", "ʤˌeɪˈɛs"),
    ("jsx", "ʤˌeɪˌɛsˈɛks"),
    ("md", "ˌɛmdˈiː"),
    ("mp", "ˌɛmpˈiː"),
    ("pdf", "pˌiːdˌiːˈɛf"),
    ("png", "pˌiːˌɛnʤˈiː"),
    ("py", "pˈaɪ"),
    ("rs", "ˌɑːˈɛs"),
    ("svg", "ˌɛsvˌiːʤˈiː"),
    ("ts", "tˌiːˈɛs"),
    ("tsx", "tˌiːˌɛsˈɛks"),
    ("txt", "tˌiːˌɛkstˈiː"),
    ("uk", "jˌuːkˈeɪ"),
    ("v", "vˈiː"),
];

/// The words that match only in this case: in another case they are other words (`nan`, `os`).
const CASED: &[(&str, &str)] = &[
    // "nan", not "N A N".
    ("NaN", "nˈæn"),
    // "O S", not "oss".
    ("OS", "ˌəʊˈɛs"),
    // "quick", not "Q U I C".
    ("QUIC", "kwˈɪk"),
];

/// The phonemes of a word of the tables.
fn phonemes_of(word: &str) -> Option<&'static str> {
    CASED
        .iter()
        .find(|(w, _)| *w == word)
        .or_else(|| WORDS.iter().find(|(w, _)| w.eq_ignore_ascii_case(word)))
        .map(|(_, p)| *p)
}

/// The phonemes of a word of the tables, or of the plural of one that ends in a capital letter
/// (`IDEs`, `GUIDs`).
fn entry(word: &str) -> Option<String> {
    if let Some(p) = phonemes_of(word) {
        return Some(p.to_string());
    }
    let stem = word.strip_suffix('s')?;
    if !stem.ends_with(|c: char| c.is_ascii_uppercase()) {
        return None;
    }
    let p = phonemes_of(stem)?;
    Some(format!("{p}{}", possessive(p)))
}

/// The phonemes of the possessive `'s` after `phonemes`.
fn possessive(phonemes: &str) -> &'static str {
    match phonemes.chars().last() {
        Some(c) if "ptkfθ".contains(c) => "s",
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        _ => "z",
    }
}

/// One word of the text and its possessive `'s` (or nothing): the word as the G2P must read it.
/// The `'s` goes inside the inline form. With
/// `inline` false, the word stays as it is.
fn word(word: &str, s: &str, inline: bool) -> String {
    match entry(word) {
        Some(p) if inline && s.is_empty() => format!("[{word}](/{p}/)"),
        Some(p) if inline => format!("[{word}{s}](/{p}{}/)", possessive(&p)),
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
/// it (a hyphen can join one: `WASM-based`). Elsewhere (`x(WASM`, `a/WASM`, `WASM'll`) the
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

/// A token with hyphens (`json-yaml`) whose second or later part is a word of the table:
/// its parts as words, since the inline form can only be on the first word of a token. Other
/// tokens go to [`token`] whole (`WASM-based`, `SHA-256`).
fn hyphens(t: &str) -> String {
    let parts: Vec<&str> = t.split('-').collect();
    let later = |p: &&str| entry(p.trim_end_matches(is_end_mark)).is_some();
    if parts.len() > 1 && parts.iter().skip(1).any(later) && parts.iter().all(|p| !p.is_empty()) {
        parts.into_iter().map(token).collect::<Vec<_>>().join(" ")
    } else {
        token(t)
    }
}

impl FrontEnd {
    /// The language of the spoken step and of the neural G2P of this front end.
    pub(crate) fn language(self) -> Language {
        match self {
            FrontEnd::British => Language::English,
            FrontEnd::Portuguese => Language::Portuguese,
            FrontEnd::Spanish => Language::Spanish,
        }
    }
}

/// The words of a cue as aula-voice says them: the spoken step of the language of
/// `front_end`, for each written word. An English word of the tables with a digit in it (`ipv4`)
/// gets its inline form first, so the step does not read its digit.
fn step<S: AsRef<str>>(words: &[S], front_end: FrontEnd) -> Vec<String> {
    let words: Vec<String> = words
        .iter()
        .map(|w| {
            let w = w.as_ref();
            let (lead, core, trail) = marks(w);
            let digit = front_end == FrontEnd::British
                && !aula_stage::has_inline_form(w)
                && core.contains(|c: char| c.is_ascii_digit());
            match entry(core).filter(|_| digit) {
                Some(p) => format!("{lead}[{core}](/{p}/){trail}"),
                None => w.to_string(),
            }
        })
        .collect();
    let refs: Vec<&str> = words.iter().map(String::as_str).collect();
    spoken::spoken(&refs, front_end.language())
}

/// The text as the narrator of `front_end` reads it: the words of the spoken step, then, in
/// English, each word of the tables in the inline form. A word that has the inline form
/// already (a `pronounce` word of a `say`, whose phonemes can have spaces) stays as it is.
pub(crate) fn say(text: &str, front_end: FrontEnd) -> String {
    // The inline form has square brackets: a square bracket of the text would take a part
    // of the text into the inline form. So a changed text has round brackets.
    let words: Vec<String> = aula_stage::words(text)
        .into_iter()
        .map(|w| {
            if aula_stage::has_inline_form(w) {
                w.to_string()
            } else {
                w.replace('[', "(").replace(']', ")")
            }
        })
        .collect();
    let said: Vec<String> = step(&words, front_end)
        .into_iter()
        .filter(|w| !w.is_empty())
        .map(|w| {
            if aula_stage::has_inline_form(&w) || front_end != FrontEnd::British {
                w
            } else {
                w.split_whitespace().map(hyphens).collect::<Vec<_>>().join(" ")
            }
        })
        .collect();
    if said == words {
        return text.to_string();
    }
    said.join(" ")
}

/// `text` with each inline form `[word](/phonemes/)` replaced by its word.
pub(crate) fn written_words(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let tail = &rest[open..];
        let form = tail.find("](/").and_then(|mid| {
            let end = tail[mid + 3..].find("/)")?;
            Some((mid, mid + 3 + end + 2))
        });
        match form.filter(|(mid, _)| !tail[1..*mid].contains(char::is_whitespace)) {
            Some((mid, end)) => {
                out.push_str(&tail[1..mid]);
                rest = &tail[end..];
            }
            None => {
                out.push('[');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// The text that a voice that reads text speaks for each word of a cue (#934): `words` has, for
/// each written word, the words of its `{ say }` reading or the written word. It is the spoken
/// step of the language of `front_end` over the whole cue (#1541), so a form of two written
/// words (`R$ 20`) is read in one piece: the sign has no words, and the number has all of them.
/// A word of [`WORDS`] or [`CASED`] stays as written, since such a voice cannot speak phonemes.
pub(crate) fn plain(words: &[String], front_end: FrontEnd) -> Vec<String> {
    let tokens: Vec<(usize, &str)> = words
        .iter()
        .enumerate()
        .flat_map(|(i, w)| aula_stage::words(w).into_iter().map(move |t| (i, t)))
        .collect();
    // No table word gets an inline form here: a voice that reads text says `ipv4` as the step
    // writes it ("ipv four").
    let said =
        spoken::spoken(&tokens.iter().map(|(_, t)| *t).collect::<Vec<_>>(), front_end.language());
    let mut out = vec![String::new(); words.len()];
    for ((i, _), s) in tokens.iter().zip(said) {
        let s = written_words(&s);
        if s.is_empty() {
            continue;
        }
        if !out[*i].is_empty() {
            out[*i].push(' ');
        }
        out[*i].push_str(&s);
    }
    out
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

/// The words of the reading of token `t`, when the context decides its reading and this lexicon
/// gives it one reading (issue #495). `before` is the token before it, if any. `aula check`
/// gives a note for each such word. The list is short on purpose: each one has two readings
/// that a lesson can use.
///
/// - `sin` and `cos`: the maths functions ("sine", "koz"), or the English word "sin" and
///   "cosine".
/// - `GB` alone: "gigabytes", or Great Britain. After a number it is the unit.
/// - `*` alone: "times", or a star, a pointer or a wildcard.
/// - A time with no "am" or "pm" (`3:00`, `14:30`): a time of the day, or a length of time (3
///   minutes) or a ratio.
pub(crate) fn ambiguous(t: &str, before: Option<&str>) -> Option<String> {
    if t == "*" {
        return spoken::en::symbol(t).map(str::to_string);
    }
    let core = middle(t, FrontEnd::British);
    match core.to_ascii_lowercase().as_str() {
        "sin" => return Some("sine".to_string()),
        "cos" => return Some("koz".to_string()),
        _ => {}
    }
    let after_number =
        before.map(marks).is_some_and(|(_, n, end)| end.is_empty() && spoken::en::is_number(n));
    if core == "GB" && !after_number {
        return spoken::en::unit_alone(core).map(str::to_string);
    }
    core.ends_with(|c: char| c.is_ascii_digit()).then(|| spoken::en::time(core)).flatten()
}

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{LexiconEntry, SayPart, WordReading};

/// The project lexicon (`theme.narration.lexicon`, issue #483): each written word of the
/// project and its reading (#1132): the phonemes for `aula` (its phonemes, else its `say`) and
/// the words of its `say`. The narrator speaks a word of it as a `pronounce` word: the
/// chapter splits each `say` at its words ([`Project::split`]), so the written word keeps its
/// word time. It comes before the tables of this file, which do not read a word in the
/// inline form.
///
/// The match is the match of [`token`]: the whole word, after opening marks and before
/// closing marks, with or without a possessive `'s`. The case must be the same, but a key that
/// starts with a lowercase letter also matches the word with a capital first letter (the start
/// of a sentence).
#[derive(Clone, Debug, Default)]
pub(crate) struct Project {
    /// Each key, the phonemes for `aula` (its phonemes, else its `say`), and the words of its `say` (none
    /// for a reader with no reading).
    words: Vec<(String, Option<String>, Option<String>)>,
    /// True when a word can have a possessive `'s` ([`FrontEnd::has_possessive`]).
    possessive: bool,
}

/// The reading of a word of the project lexicon for each reader: the phonemes for `aula` (its phonemes, else its `say`) and the
/// words of its `say`, each none when that reader has no reading.
type Found = (Option<String>, Option<String>);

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
    /// The lexicon of `words` (a key and its phonemes). A later key replaces an earlier one, as
    /// in a JavaScript object.
    #[cfg(test)]
    pub(crate) fn new(words: Vec<(String, String)>) -> Project {
        let words = words.into_iter().map(|(w, p)| (w, Some(p), None)).collect();
        Project::with_said(words, FrontEnd::British)
    }

    /// The lexicon of `words` (a key, the phonemes for `aula` (its phonemes, else its `say`), and the words that
    /// a voice that reads text speaks), for text of `front_end`.
    pub(crate) fn with_said(
        words: Vec<(String, Option<String>, Option<String>)>,
        front_end: FrontEnd,
    ) -> Project {
        Project { words: words.into_iter().rev().collect(), possessive: front_end.has_possessive() }
    }

    /// The readings of `word`: its key, or the key in lower case of a word with a capital first
    /// letter.
    fn find(&self, word: &str) -> Option<(Option<&str>, Option<&str>)> {
        let same = self.words.iter().find(|(w, _, _)| w == word);
        let capitalised = || {
            self.words
                .iter()
                .find(|(w, _, _)| w.starts_with(|c: char| c.is_lowercase()) && capital(w) == word)
        };
        same.or_else(capitalised).map(|(_, p, said)| (p.as_deref(), said.as_deref()))
    }

    /// The readings of the middle of a token (the token with no marks): a word of the lexicon,
    /// or a word of the lexicon with its possessive `'s` (in its phonemes and its words).
    fn readings(&self, core: &str) -> Option<Found> {
        if let Some((p, said)) = self.find(core) {
            return Some((p.map(str::to_string), said.map(str::to_string)));
        }
        if !self.possessive {
            return None;
        }
        let s = core.char_indices().rev().nth(1).map(|(i, _)| i)?;
        let stem = &core[..s];
        let (p, said) =
            self.find(stem).filter(|_| possessive_at(&core[s..]).len() == core.len() - s)?;
        Some((
            p.map(|p| format!("{p}{}", possessive(p))),
            said.map(|w| format!("{w}{}", &core[s..])),
        ))
    }

    /// The parts of `text`: plain text (none), and each word of the lexicon with its readings.
    /// The parts in order are `text`. A word in the inline form (a `pronounce` word) stays
    /// in the plain text.
    pub(crate) fn split(&self, text: &str) -> Vec<(String, Option<Found>)> {
        let mut out: Vec<(String, Option<Found>)> = Vec::new();
        let mut plain = String::new();
        let mut at = 0;
        for t in aula_stage::words(text) {
            // `words` gives slices of `text`: the start of each is its byte offset.
            let start = t.as_ptr() as usize - text.as_ptr() as usize;
            plain.push_str(&text[at..start]);
            at = start + t.len();
            let (lead, core, trail) = marks(t);
            // A key `n` is not the `n` of the English "n factorial".
            let factorial = self.possessive && spoken::en::is_factorial(core, trail);
            let found = (!core.is_empty() && !factorial && !aula_stage::has_inline_form(t))
                .then(|| self.readings(core))
                .flatten();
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

    /// `text` with each word of the lexicon that has a reading for `aula` in the inline form
    /// `[word](/phonemes/)`.
    pub(crate) fn apply(&self, text: &str) -> String {
        self.split(text)
            .into_iter()
            .map(|(t, p)| match p {
                Some((Some(p), _)) => format!("[{t}](/{p}/)"),
                _ => t,
            })
            .collect()
    }
}

/// How the voices of `aula` read a word: words, which the front end of the narrator reads, or
/// phonemes.
enum Pronunciation {
    Words(String),
    Phonemes(String),
}

/// `phonemes` with the symbols of the token table: a letter and its mark in one character (`ẽ`) become
/// two (`e` and the tilde). A character stays when the table has no symbol for a part of it (`ç`).
fn decomposed(phonemes: &str) -> String {
    let mut out = String::with_capacity(phonemes.len());
    for c in phonemes.chars() {
        let parts: String = std::iter::once(c).nfd().collect();
        if parts.chars().all(aula_voice_tts::tokens::is_phoneme) {
            out.push_str(&parts);
        } else {
            out.push(c);
        }
    }
    out
}

/// The reading of the voices of `aula` of `reading`: its phonemes, else its `say` (#1132).
fn aula_reading(phonemes: Option<String>, say: Option<&str>) -> Option<Pronunciation> {
    match phonemes {
        Some(p) => Some(Pronunciation::Phonemes(decomposed(&p))),
        None => say.map(|w| Pronunciation::Words(w.to_string())),
    }
}

/// The front end of a narration language: the G2P that reads its words. Each export that reads
/// a `say` takes the language and gives its front end to the project rules and to the speech of
/// aula-voice.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum FrontEnd {
    British,
    Portuguese,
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

    /// The symbols that the neural G2P of this front end writes.
    pub(crate) fn symbols(self) -> &'static Symbols {
        match self {
            FrontEnd::British => &ENGLISH_SYMBOLS,
            FrontEnd::Portuguese => &PORTUGUESE_SYMBOLS,
            FrontEnd::Spanish => &SPANISH_SYMBOLS,
        }
    }

    /// True when a word can have a possessive `'s`, which is not a part of the word: only in English.
    fn has_possessive(self) -> bool {
        self == FrontEnd::British
    }

    /// The characters of the given phonemes `phonemes` that are in no symbol that the voices of this
    /// language read.
    fn unread_symbols(self, phonemes: &str) -> String {
        let mut unread = self.symbols().other(phonemes);
        // "¿" and "¡" are symbols of the G2P, but not of the voices.
        for c in phonemes.chars().filter(|&c| !aula_voice_tts::tokens::is_phoneme(c)) {
            if !unread.contains(c) {
                unread.push(c);
            }
        }
        unread
    }
}

/// The phonemes of a reading: phonemes as they are, or words with the front end of the
/// narrator of its language (this lexicon of the language, then its G2P). Of words, only the
/// symbols of the token table stay, as the narrator keeps only those. Phonemes given as
/// they are stay as they are, so the caller can name a symbol that is not in the token table
/// (`pronounce-symbols` of a `say`, `lexicon-symbols` of the lexicon) instead of dropping it.
fn reading_phonemes(reading: Pronunciation, front_end: FrontEnd) -> Result<String, Diagnostic> {
    Ok(match reading {
        Pronunciation::Phonemes(p) => p,
        Pronunciation::Words(words) => {
            let said = front_end.phonemize_words(&words)?;
            said.chars()
                .filter(|&c| aula_voice_tts::tokens::is_phoneme(c))
                .collect::<String>()
                .trim()
                .to_string()
        }
    })
}

/// The engine parts of the parts of a `say` (a `say` item, the title or a heading). The reading of the
/// voices of `aula` (the phonemes, else the `say` in words) becomes phonemes here, with the
/// front end of the narrator ([`reading_phonemes`]). So the spoken text has one inline form for
/// the written word, and the word times keep the written word as one word. The `say` is the
/// words of a voice that reads text. Plain text is split at the words of the project lexicon:
/// each is a `pronounce` word. A reading that the front end cannot read is the error.
pub(crate) fn say_parts(
    parts: Vec<SayPart>,
    lexicon: &Project,
    front_end: FrontEnd,
) -> Result<Vec<aula_stage::SayPart>, Diagnostic> {
    let mut out = Vec::new();
    for part in parts {
        let Some(reading) = part.reading else {
            out.extend(lexicon.split(&part.text).into_iter().map(
                |(text, reading)| match reading {
                    Some((phonemes, said)) => aula_stage::SayPart::Pronounce {
                        written: text,
                        phonemes,
                        unread: String::new(),
                        said,
                    },
                    None => aula_stage::SayPart::Text(text),
                },
            ));
            continue;
        };
        let WordReading { say, phonemes } = reading;
        let reading = aula_reading(phonemes, say.as_deref());
        let unread = match &reading {
            Some(Pronunciation::Phonemes(p)) => front_end.unread_symbols(p),
            _ => String::new(),
        };
        let phonemes = reading.map(|r| reading_phonemes(r, front_end)).transpose()?;
        let said = say.map(|w| w.trim().to_string());
        out.push(aula_stage::SayPart::Pronounce { written: part.text, phonemes, unread, said });
    }
    Ok(out)
}

/// The project lexicon of `entries` and the problems of its entries, each a code, a message and
/// a hint, with the readings of `front_end`. A reading with a problem is left out of the lexicon.
pub(crate) fn project(
    entries: Vec<LexiconEntry>,
    front_end: FrontEnd,
) -> (Project, Vec<(String, String, String)>) {
    let mut words = Vec::new();
    let mut problems = Vec::new();
    for LexiconEntry { word, reading: WordReading { say, phonemes } } in entries {
        if !is_project_key(&word) {
            problems.push((
                "lexicon-key".into(),
                format!("lexicon: the key {word:?} is not one word"),
                "write one word with no space, no square bracket and no mark at its start or end: the match finds the marks around the word and a possessive `'s`".into(),
            ));
            continue;
        }
        let said = match say.map(|w| w.trim().to_string()) {
            Some(w) if w.is_empty() => {
                problems.push((
                    "lexicon-empty-reading".into(),
                    format!("lexicon: the say of {word:?} is empty"),
                    "give the words that the narrator says, as { say: \"…\" }".into(),
                ));
                None
            }
            said => said,
        };
        let phonemes = match aula_reading(phonemes, said.as_deref())
            .map(|reading| aula_phonemes(&word, reading, front_end))
        {
            Some(Ok(p)) => Some(p),
            Some(Err(problem)) => {
                problems.push(problem);
                None
            }
            None => None,
        };
        if phonemes.is_some() || said.is_some() {
            words.push((word, phonemes, said));
        }
    }
    (Project::with_said(words, front_end), problems)
}

/// The phonemes of the reading of the voices of `aula` of the lexicon key `word`, or its
/// problem: a code, a message and a hint.
fn aula_phonemes(
    word: &str,
    reading: Pronunciation,
    front_end: FrontEnd,
) -> Result<String, (String, String, String)> {
    if let Pronunciation::Phonemes(p) = &reading {
        let unread = front_end.unread_symbols(p);
        if !unread.is_empty() {
            return Err((
                "lexicon-symbols".into(),
                format!(
                    "lexicon: the aula phonemes of {word:?} have symbols that the voices do not read: {unread:?}"
                ),
                "write the phonemes as `aula tokens` shows them for a similar word, or give only a say: { say: \"…\" }".into(),
            ));
        }
    }
    match reading_phonemes(reading, front_end) {
        Ok(p) if !p.trim().is_empty() => Ok(p.trim().to_string()),
        Ok(_) => Err((
            "lexicon-no-phonemes".into(),
            format!("lexicon: the reading of {word:?} has no phonemes"),
            "give the phonemes, or the words, that the narrator must say".into(),
        )),
        Err(e) => Err((
            e.code.unwrap_or_else(|| "lexicon-reading".to_string()),
            format!("lexicon: the reading of {word:?}: {}", e.message),
            String::new(),
        )),
    }
}

#[cfg(test)]
mod plain_tests {
    use super::{FrontEnd, plain};

    fn of(words: &[&str], front_end: FrontEnd) -> Vec<String> {
        plain(&words.iter().map(|w| w.to_string()).collect::<Vec<_>>(), front_end)
    }

    #[test]
    fn the_step_says_its_words_and_a_table_word_stays_written() {
        assert_eq!(
            of(
                &["It", "takes", "50", "ms,", "see", "package.json.", "The", "config", "->", "x."],
                FrontEnd::British
            ),
            [
                "It",
                "takes",
                "fifty",
                "milliseconds,",
                "see",
                "package dot json.",
                "The",
                "config",
                "arrow",
                "x."
            ]
        );
    }

    #[test]
    fn a_say_reading_is_said_as_its_words() {
        assert_eq!(
            of(&["The", "Gee Bee", "drive."], FrontEnd::British),
            ["The", "Gee Bee", "drive."]
        );
    }

    #[test]
    fn a_table_word_with_a_digit_has_no_digit_in_the_plain_text() {
        assert_eq!(
            of(&["the", "ipv4", "address"], FrontEnd::British),
            ["the", "ipv four", "address"]
        );
    }

    #[test]
    fn an_amount_of_two_words_is_read_in_one_piece() {
        assert_eq!(
            of(&["custa", "R$", "20."], FrontEnd::Portuguese),
            ["custa", "", "vinte reais."]
        );
        assert_eq!(of(&["cuesta", "$", "20"], FrontEnd::Spanish), ["cuesta", "", "veinte pesos"]);
    }
}

#[cfg(test)]
mod project_tests {
    use super::{FrontEnd, Project, is_project_key};

    fn project() -> Project {
        Project::new(vec![
            ("aula".into(), "ˈaʊlə".into()),
            ("Mobject".into(), "ˈɛm ˈɒbʤɪkt".into()),
            ("GB".into(), "ɡɹˈeɪt bɹˈɪtən".into()),
            ("Node.js".into(), "nˈəʊd ʤˈeɪɛs".into()),
        ])
    }

    #[test]
    fn a_word_of_the_project_becomes_the_inline_form() {
        let p = project();
        assert_eq!(p.apply("I like aula."), "I like [aula](/ˈaʊlə/).");
        assert_eq!(p.apply("the Mobject class"), "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class");
        assert_eq!(p.apply("in GB, then"), "in [GB](/ɡɹˈeɪt bɹˈɪtən/), then");
        assert_eq!(p.apply("Node.js."), "[Node.js](/nˈəʊd ʤˈeɪɛs/).");
        // The spaces of the text stay as they are.
        assert_eq!(p.apply("a\n  aula  b "), "a\n  [aula](/ˈaʊlə/)  b ");
        assert_eq!(p.apply(""), "");
        // A `pronounce` word stays as it is, also with spaces in its phonemes.
        assert_eq!(p.apply("[aula](/æ b/) aula"), "[aula](/æ b/) [aula](/ˈaʊlə/)");
    }

    #[test]
    fn the_match_has_marks_around_the_word_and_a_possessive() {
        let p = project();
        assert_eq!(p.apply("(aula)"), "([aula](/ˈaʊlə/))");
        assert_eq!(p.apply("“aula”,"), "“[aula](/ˈaʊlə/)”,");
        assert_eq!(p.apply("aula's engine"), "[aula's](/ˈaʊləz/) engine");
        assert_eq!(p.apply("aula’s"), "[aula’s](/ˈaʊləz/)");
        assert_eq!(p.apply("Mobject's"), "[Mobject's](/ˈɛm ˈɒbʤɪkts/)");
        // Only the whole word.
        for text in ["aulas", "x(aula", "aula-based", "a/aula", "aula'll", "Mobjects"] {
            assert_eq!(p.apply(text), text);
        }
    }

    #[test]
    fn the_case_is_the_same_or_a_capital_first_letter_of_a_lowercase_key() {
        let p = project();
        assert_eq!(p.apply("Aula is"), "[Aula](/ˈaʊlə/) is");
        for text in ["AULA", "aUla", "mobject", "MOBJECT", "gb", "Gb"] {
            assert_eq!(p.apply(text), text);
        }
        // A key with the capital letter comes before the lowercase key.
        let both = Project::new(vec![("aula".into(), "a".into()), ("Aula".into(), "b".into())]);
        assert_eq!(both.apply("aula Aula"), "[aula](/a/) [Aula](/b/)");
    }

    #[test]
    fn a_later_key_replaces_an_earlier_one() {
        let p = Project::new(vec![("aula".into(), "a".into()), ("aula".into(), "b".into())]);
        assert_eq!(p.apply("aula"), "[aula](/b/)");
    }

    #[test]
    fn the_parts_in_order_are_the_text() {
        let p = project();
        assert_eq!(
            p.split("So (aula's) GB."),
            vec![
                ("So (".to_string(), None),
                ("aula's".to_string(), Some((Some("ˈaʊləz".to_string()), None))),
                (") ".to_string(), None),
                ("GB".to_string(), Some((Some("ɡɹˈeɪt bɹˈɪtən".to_string()), None))),
                (".".to_string(), None),
            ]
        );
        assert_eq!(p.split("no words"), vec![("no words".to_string(), None)]);
        assert_eq!(p.split(""), vec![(String::new(), None)]);
    }

    #[test]
    fn an_entry_with_a_problem_is_left_out() {
        use super::project;
        use crate::bindings::exports::aula::engine::engine::{LexiconEntry, WordReading};
        let entry = |w: &str, say: Option<&str>, phonemes: Option<&str>| LexiconEntry {
            word: w.into(),
            reading: WordReading { say: say.map(Into::into), phonemes: phonemes.map(Into::into) },
        };
        let (lexicon, problems) = project(
            vec![
                entry("aula", None, Some("ˈaʊlə")),
                entry("two words", None, Some("tˈuː")),
                entry("GB", Some(" "), None),
                entry("Mobject", Some("M object"), Some("ɛm/x")),
                entry("x", None, Some(" ")),
                entry("Felix", Some(" "), Some("fˈilɪks")),
                entry("cat", None, Some("kˈat")),
                entry("eye", None, Some("ˈaɪ aʊ")),
                entry("ich", None, Some("ɪç")),
            ],
            super::FrontEnd::British,
        );
        // A say with a problem is left out, and so are phonemes with a problem: "Mobject" keeps
        // its say, and "Felix" its phonemes.
        // "ç" is one symbol of the token table, so it stays, and the English G2P has no such symbol.
        // An English "a" is a symbol only in "aɪ" and "aʊ".
        assert_eq!(
            lexicon.apply("aula GB Mobject x Felix cat eye"),
            "[aula](/ˈaʊlə/) GB Mobject x [Felix](/fˈilɪks/) cat [eye](/ˈaɪ aʊ/)"
        );
        assert_eq!(
            lexicon.split("Mobject"),
            vec![("Mobject".to_string(), Some((None, Some("M object".to_string()))))]
        );
        let messages: Vec<&str> = problems.iter().map(|(_, m, _)| m.as_str()).collect();
        assert_eq!(
            messages,
            [
                r#"lexicon: the key "two words" is not one word"#,
                r#"lexicon: the say of "GB" is empty"#,
                r#"lexicon: the aula phonemes of "Mobject" have symbols that the voices do not read: "/""#,
                r#"lexicon: the reading of "x" has no phonemes"#,
                r#"lexicon: the say of "Felix" is empty"#,
                r#"lexicon: the aula phonemes of "cat" have symbols that the voices do not read: "a""#,
                r#"lexicon: the aula phonemes of "ich" have symbols that the voices do not read: "ç""#,
            ]
        );
    }

    #[test]
    fn each_reader_has_its_own_reading() {
        let words = vec![
            ("Felix".into(), Some("fˈilɪks".into()), Some("fee-lix".into())),
            ("GB".into(), None, Some("gigabytes".into())),
        ];
        // Portuguese has no possessive: "Felix's" is another word.
        let portuguese = Project::with_said(words.clone(), FrontEnd::Portuguese);
        assert_eq!(portuguese.apply("Felix's Felix"), "Felix's [Felix](/fˈilɪks/)");
        let p = Project::with_said(words, FrontEnd::British);
        // Only the reading for `aula` is in the inline form: a word with no reading for `aula` stays as
        // written, and the G2P reads it in its context.
        assert_eq!(p.apply("Felix's GB."), "[Felix's](/fˈilɪksɪz/) GB.");
        assert_eq!(
            p.split("Felix's GB."),
            vec![
                (
                    "Felix's".to_string(),
                    Some((Some("fˈilɪksɪz".to_string()), Some("fee-lix's".to_string())))
                ),
                (" ".to_string(), None),
                ("GB".to_string(), Some((None, Some("gigabytes".to_string())))),
                (".".to_string(), None),
            ]
        );
    }

    #[test]
    fn phonemes_given_as_they_are_stay_as_they_are() {
        use super::{Pronunciation, reading_phonemes};
        // A symbol that the voices do not read stays in the phonemes, so the caller
        // names it (`pronounce-symbols`): filtering it here would drop the error.
        for front_end in [FrontEnd::British, FrontEnd::Portuguese, FrontEnd::Spanish] {
            assert_eq!(
                reading_phonemes(Pronunciation::Phonemes("ɡ/b".into()), front_end).unwrap(),
                "ɡ/b"
            );
            assert_eq!(
                reading_phonemes(Pronunciation::Phonemes("gigabytes/".into()), front_end).unwrap(),
                "gigabytes/"
            );
        }
    }

    #[test]
    fn a_word_before_each_end_mark_is_the_word() {
        let p = project();
        for end in [".", "?", "!", "…", "?!", "!\"", "!)", "]…"] {
            assert_eq!(p.apply(&format!("aula{end}")), format!("[aula](/ˈaʊlə/){end}"));
        }
        // The factorial is not the word "n".
        let n = Project::new(vec![("n".into(), "ˈɛn".into())]);
        assert_eq!(n.apply("n! n."), "n! [n](/ˈɛn/).");
    }

    #[test]
    fn each_language_has_its_symbols() {
        let unread = |front_end: FrontEnd, phonemes| front_end.unread_symbols(phonemes);
        for (phonemes, other) in [
            ("ˈastɹə", "a"),
            ("ˈaɪ aʊ nˈaɪəz", ""),
            ("bˈA1d", "A1"),
            ("ɹɛstəɹˈɒ\u{303} kˈɔː", ""),
            ("kˈɔt ɡˈet", "ɔe"),
        ] {
            assert_eq!(unread(FrontEnd::British, phonemes), other, "{phonemes}");
        }
        assert_eq!(unread(FrontEnd::Portuguese, "ˈastɾa a\u{303} kˈɔt"), "");
        assert_eq!(unread(FrontEnd::Spanish, "ˈastɾa"), "");
        assert_eq!(unread(FrontEnd::Spanish, "¿sˈi"), "¿");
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
        super::say(text, FrontEnd::British)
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
                super::say("o [Docker](/dˈɔkeʁ/) aqui", front_end),
                "o [Docker](/dˈɔkeʁ/) aqui"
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
            let said = super::say(text, front_end);
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{said}");
        }
    }

    #[test]
    fn a_word_of_the_tables_with_a_digit_keeps_its_phonemes() {
        assert_eq!(apply("the ipv4 address"), "the [ipv4](/ˌaɪpˌiːvˈiː fˈɔː/) address");
        assert_eq!(super::say("o ipv4", FrontEnd::Portuguese), "o ipv quatro");
    }

    #[test]
    fn an_ambiguous_word_has_the_words_of_its_reading() {
        let reading = |t, before| ambiguous(t, before).unwrap_or_default();
        assert_eq!(reading("sin", None), "sine");
        assert_eq!(reading("(Sin),", None), "sine");
        assert_eq!(reading("cos", Some("the")), "koz");
        assert_eq!(reading("GB", None), "gigabytes");
        assert_eq!(reading("GB's", Some("the")), "gigabytes");
        assert_eq!(reading("*", Some("a")), "times");
        assert_eq!(reading("3:00", None), "three o'clock");
        assert_eq!(reading("14:30.", Some("at")), "fourteen thirty");
        // A unit after a number, a time with "am" or "pm", and words with one reading.
        for (t, before) in [
            ("GB", Some("4")),
            ("GB.", Some("(1.5")),
            ("9:30am", None),
            ("3:00pm", None),
            ("MB", None),
            ("gb", None),
            ("sine", None),
            ("sinh", None),
            ("a*b", None),
            ("24:99", None),
        ] {
            assert_eq!(ambiguous(t, before), None, "{t}");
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

    #[test]
    fn each_entry_becomes_the_inline_form_and_its_phonemes_are_in_the_token_table() {
        for (w, p) in WORDS.iter().chain(CASED) {
            assert_eq!(apply(w), format!("[{w}](/{p}/)"), "{w}");
            if w.is_ascii() && !CASED.iter().any(|(c, _)| c == w) {
                let upper = w.to_ascii_uppercase();
                assert_eq!(apply(&upper), format!("[{upper}](/{p}/)"), "{upper}");
            }
            let missing: Vec<char> =
                p.chars().filter(|&c| c != ' ' && !aula_voice_tts::tokens::is_phoneme(c)).collect();
            assert!(missing.is_empty(), "{w}: {missing:?} is not in the token table");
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
            ("24kHz", "twenty four [kHz](/kˈɪləʊhɜːts/)"),
            ("60 Hz", "sixty [Hz](/hˈɜːts/)"),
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
        assert_eq!(apply("json-yaml"), "[json](/ʤˈeɪsən/) [yaml](/jˈæməl/)");
        assert_eq!(apply("OS-level"), "[OS](/ˌəʊˈɛs/)-level");
        assert_eq!(apply("a-yaml."), "a [yaml](/jˈæməl/).");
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
            "The [WASM](/wˈɒzəm/) file, at twenty four [kHz](/kˈɪləʊhɜːts/)."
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
            ("a/WASM", "a/WASM"),
            ("WASM/WASM", "WASM/WASM"),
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
    fn a_changed_text_has_round_brackets() {
        assert_eq!(apply("[a] WASM"), "(a) [WASM](/wˈɒzəm/)");
        assert_eq!(apply("[a] b"), "[a] b");
    }

    #[test]
    fn other_text_does_not_change() {
        for text in [
            "It ends here.",
            "It ends here. Then it starts again...",
            "e.g. this, i.e. that, the U.S.",
            "It's done!",
            "",
        ] {
            assert_eq!(apply(text), text);
        }
    }
}
