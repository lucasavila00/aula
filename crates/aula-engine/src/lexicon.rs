//! aula's pronunciation lexicon: the words that misaki reads badly.
//!
//! The narrator reads the words of the spoken step first (`aula_voice_g2p::spoken`, #1541): it
//! writes numbers, amounts, units, dates, times, symbols and file names as words, for each
//! language, so no digit gets to a G2P or a voice. This lexicon then keeps only pronunciations:
//! for English, a word of [`WORDS`] (any case) or of [`CASED`] (this case only) becomes misaki's
//! inline form `[word](/phonemes/)`. The match is the whole word. A plural of a word that ends in
//! a capital letter (`IDEs`) gets the phonemes of the word and `s`. misaki's data does not change,
//! so the parity tests of aula-voice-g2p stay as they are. Issue #438 started it, and issue #460
//! measured the words of the videos and of a course to find more. The CLI, `aula web` and the
//! browser read the same lexicon (`text::phonemize`).
//!
//! A text that the lexicon changes has one space between its words (misaki puts an inline form
//! on the wrong word after a new line, a tab or two spaces), and round brackets in place of
//! square ones (misaki's inline form would take them).
//!
//! A word keeps its place in the word timings: the narrator reads each word of a cue alone with
//! the same phonemizer (`timesOfWords`), so the lexicon gives it the same phonemes there.

use aula_site::catalog::NarrationLanguage;
use aula_voice_g2p::spoken::{self, CLOSING, Language, OPENING, marks};

/// Each word, in lower case, and its phonemes. The match has any case. The phonemes use misaki's
/// symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), and each symbol is in Kokoro's
/// token table. The standard is British English, as a teacher says the word in a lesson. Issues
/// #438 and #460 have the source of each entry.
const WORDS: &[(&str, &str)] = &[
    // "arc cos", "arc sine", "arc tan", not "arcoz", "arksin", "arktan".
    ("arccos", "ˈɑːk kˈɒz"),
    ("arcsin", "ˈɑːk sˈIn"),
    ("arctan", "ˈɑːk tˈan"),
    // "arg max", "arg min", not "ogmax".
    ("argmax", "ˈɑːɡ mˈaks"),
    ("argmin", "ˈɑːɡ mˈɪn"),
    // "ber-NOO-lee", not "ber-NOO-ee".
    ("bernoulli", "bəːnˈuːli"),
    // "bind gen" (wasm-bindgen), not "bin-jen".
    ("bindgen", "bˈInd ʤˈɛn"),
    // "KOH-shee", not "KAW-chee".
    ("cauchy", "kˈQʃi"),
    // "change log", not "C H A N G E L O G".
    ("changelog", "ʧˈAnʤ lˈɒɡ"),
    // "CON-fig" (stress on the first syllable), not eSpeak NG's "con-FIG".
    ("config", "kˈɒnfɪɡ"),
    ("configs", "kˈɒnfɪɡz"),
    // "koz", the maths function, not "koss".
    ("cos", "kˈɒz"),
    // "cosec", not "C S C".
    ("csc", "kˈQsɛk"),
    // "cooda", not "C U D A".
    ("cuda", "kˈuːdə"),
    // "DEE-no", not "di-NO".
    ("deno", "dˈiːnQ"),
    // "docker file", not "docafile".
    ("dockerfile", "dˈɒkə fˈIl"),
    // "EE-num", not "i-NUM".
    ("enum", "ˈiːnəm"),
    // "E S build", not "esbild".
    ("esbuild", "ˌiːˌɛs bˈɪld"),
    // "E S lint", not "eez lint".
    ("eslint", "ˌiːˈɛs lˈɪnt"),
    // "gigaflops", not "G F L O P S".
    ("gflops", "ɡˈɪɡəflɒps"),
    // "GOO-id", not "gid".
    ("guid", "ɡˈuːɪd"),
    // "hertz", not "H Z".
    ("hz", "hˈɜːts"),
    // "I D E", not "eyed".
    ("ide", "ˌIdˌiːˈiː"),
    // "I triple E", not "I E E E".
    ("ieee", "ˌI tɹˈɪpᵊl ˈiː"),
    // "I O", not "Iowa".
    ("io", "ˌIˈQ"),
    // "I P V four", not "ipv four".
    ("ipv4", "ˌIpˌiːvˈiː fˈɔː"),
    ("ipv6", "ˌIpˌiːvˈiː sˈɪks"),
    // "I size", not "is-ize".
    ("isize", "ˈI sˈIz"),
    // "jason", not "J S O N".
    ("json", "ʤˈAsᵊn"),
    // "jason L", not "J S O N L".
    ("jsonl", "ʤˈAsᵊn ˈɛl"),
    // "jupiter", not "jup-eye-ter".
    ("jupyter", "ʤˈuːpɪtə"),
    // "kah-tek", not "kah tee ex".
    ("katex", "kˈatɛk"),
    // "kilohertz", not "K H Z".
    ("khz", "kˈɪlQhəːts"),
    // "KO-ko-ro", not "ko-KO-ro".
    ("kokoro", "kˈQkəɹQ"),
    // "cube control", not "cubectal".
    ("kubectl", "kjˈuːb kəntɹˈQl"),
    // "la-GRAHNZH", not "LAG-range".
    ("lagrange", "ləɡɹˈɑːnʒ"),
    // "la-PLAHSS", not "LAP-lace".
    ("laplace", "ləplˈɑːs"),
    // "LIBE-nits", not "LAYB-niz".
    ("leibniz", "lˈIbnɪts"),
    // "make file", not "makeful".
    ("makefile", "mˈAk fˈIl"),
    // "mat lab", not "M A T L A B".
    ("matlab", "mˈat lˌab"),
    // "mat plot lib", not "mapletlib".
    ("matplotlib", "mˈat plˈɒt lˈɪb"),
    // "mute" (Rust), not "moot".
    ("mut", "mjˈuːt"),
    // "my pie", not "my pee".
    ("mypy", "mˈI pˈI"),
    // "NER-ta", not "no there".
    ("noether", "nˈɜːtə"),
    // "onyx", not "O N N X" or "ongks".
    ("onnx", "ˈɒnɪks"),
    // "ox format", as rustfmt.
    ("oxfmt", "ˈɒks fˈɔːmat"),
    // "pip X", not "pips".
    ("pipx", "pˈɪp ˈɛks"),
    // "PWAH-son", not "poison".
    ("poisson", "pwˈɑːsɒn"),
    // "print line", not "println".
    ("println", "pɹˈɪnt lˈIn"),
    // "pie test", not "pitest".
    ("pytest", "pˈI tˈɛst"),
    // "cute", not "Q T".
    ("qt", "kjˈuːt"),
    // "ra-MAH-nu-jan".
    ("ramanujan", "ɹəmˈɑːnʊʤən"),
    // "read me", not "R E A D M E".
    ("readme", "ɹˈiːd mˌiː"),
    // "REDD-iss", not "ridd-ies".
    ("redis", "ɹˈɛdɪs"),
    // "RAY-loo", not "R E L U".
    ("relu", "ɹˈAluː"),
    // "rust C", not "rustk".
    ("rustc", "ɹˈʌst sˈiː"),
    // "rust format", not "rustfmt".
    ("rustfmt", "ɹˈʌst fˈɔːmat"),
    // "SKAH-la", not "scalar".
    ("scala", "skˈɑːlə"),
    // "SER-dee", not "serd".
    ("serde", "sˈɜːdi"),
    // "SPAY-see", not "spa sigh".
    ("spacy", "spˈA sˌiː"),
    // "signum", not "S G N".
    ("sgn", "sˈɪɡnəm"),
    // "SIM-dee", not "S I M D".
    ("simd", "sˈɪmdiː"),
    // "sine", the maths function, not "sin".
    ("sin", "sˈIn"),
    // "shine", not "sin".
    ("sinh", "ʃˈIn"),
    // "spear" (SPIR-V), not "S P I R".
    ("spir", "spˈɪə"),
    // "square root", not "S Q R T".
    ("sqrt", "skwˈɛː ɹˈuːt"),
    // "standard error", "standard in", "standard out", not "S T D err".
    ("stderr", "stˈandəd ˈɛɹə"),
    ("stdin", "stˈandəd ˈɪn"),
    ("stdout", "stˈandəd ˈWt"),
    // "than", not "tan".
    ("tanh", "θˈan"),
    // "teraflops", not "T F L O P S".
    ("tflops", "tˈɛɹəflɒps"),
    // "to do", not "T O D O".
    ("todo", "tˈuː dˈuː"),
    // "TOM-el", not "T O M L".
    ("toml", "tˈɒmᵊl"),
    // "T S config", not "tee-skonfig".
    ("tsconfig", "tˌiːˈɛs kˈɒnfɪɡ"),
    // "unit test", not "unitist".
    ("unittest", "jˈuːnɪt tˈɛst"),
    // "U size", not "use-ize".
    ("usize", "jˈuː sˈIz"),
    // "V env", not "venv".
    ("venv", "vˈiː ˈɛnv"),
    // "ver-SELL", not "versatile".
    ("vercel", "vəːsˈɛl"),
    // "virtual env".
    ("virtualenv", "vˈɜːʧʊəl ˈɛnv"),
    // "veet", not "vite".
    ("vite", "vˈiːt"),
    // "VEE-test", not "VYE-test".
    ("vitest", "vˈiːtɛst"),
    // "wazzy", not "W A S I".
    ("wasi", "wˈɒzi"),
    // "wazzum", not "W A S M".
    ("wasm", "wˈɒzəm"),
    // "wave", not "W A V".
    ("wav", "wˈAv"),
    // "YAM-el", not "W Y A M L" or "IM-el".
    ("yaml", "jˈamᵊl"),
    ("yml", "jˈamᵊl"),
];

/// The words that match only in this case: in another case they are other words (`Mr`, `cap`,
/// `nan`, `os`).
const CASED: &[(&str, &str)] = &[
    // "A S P" (ASP.NET), not "asp".
    ("ASP", "ˌAˌɛspˈiː"),
    // "A W S", not "awes".
    ("AWS", "ˌAdˌʌbᵊljuːˈɛs"),
    // "burt", not "B E R T".
    ("BERT", "bˈɜːt"),
    // "cap" (the CAP theorem), not "C A P".
    ("CAP", "kˈap"),
    // "fin-ma", not "F I N M A".
    ("FINMA", "fˈɪnmə"),
    // "jacks", not "J A X".
    ("JAX", "ʤˈaks"),
    // "M R" (a merge request), not "mister".
    ("MR", "ˌɛmˈɑː"),
    // "nan", not "N A N".
    ("NaN", "nˈan"),
    // "O S", not "oss".
    ("OS", "ˌQˈɛs"),
    // "quick", not "Q U I C".
    ("QUIC", "kwˈɪk"),
    // "tek", not "T E X".
    ("TeX", "tˈɛk"),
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

/// The phonemes of the possessive `'s` after `phonemes`, as misaki gives them.
fn possessive(phonemes: &str) -> &'static str {
    match phonemes.chars().last() {
        Some(c) if "ptkfθ".contains(c) => "s",
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        _ => "z",
    }
}

/// One word of the text and its possessive `'s` (or nothing): the word as misaki must read it.
/// The `'s` goes inside the inline form, so misaki does not read the word a second time. With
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
/// it (a hyphen can join one: `ONNX-based`). Elsewhere (`x(ONNX`, `a/ONNX`, `ONNX'll`) misaki
/// puts the inline form on the wrong word, so the word stays as misaki reads it.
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

/// A token with hyphens (`wasm-bindgen`) whose second or later part is a word of the table:
/// its parts as words, since the inline form can only be on the first word of a token. Other
/// tokens go to [`token`] whole (`ONNX-based`, `SHA-256`).
fn hyphens(t: &str) -> String {
    let parts: Vec<&str> = t.split('-').collect();
    let later = |p: &&str| entry(p.trim_end_matches(|c| CLOSING.contains(c))).is_some();
    if parts.len() > 1 && parts.iter().skip(1).any(later) && parts.iter().all(|p| !p.is_empty()) {
        parts.into_iter().map(token).collect::<Vec<_>>().join(" ")
    } else {
        token(t)
    }
}

impl FrontEnd {
    /// The language of the spoken step of this front end.
    fn language(self) -> Language {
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
/// English, each word of the tables in misaki's inline form. A word that has misaki's inline form
/// already (a `pronounce` word of a `say`, whose phonemes can have spaces) stays as it is.
pub(crate) fn say(text: &str, front_end: FrontEnd) -> String {
    // misaki's inline form has square brackets: a square bracket of the text would take a part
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
    // misaki puts an inline form on the wrong word when a space that is not one plain space (a
    // new line, a tab, two spaces) comes before it. So a changed text has one space between
    // its words. The narrator reads a new line as a space too.
    said.join(" ")
}

/// `text` with each inline form `[word](/phonemes/)` replaced by its word.
fn written_words(text: &str) -> String {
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
pub(crate) fn middle(t: &str) -> &str {
    let core = marks(t).1;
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
    let core = middle(t);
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
/// word time. It comes before the tables of this file, which do not read a word in misaki's
/// inline form.
///
/// The match is the match of [`token`]: the whole word, after opening marks and before
/// closing marks, with or without a possessive `'s`. The case must be the same, but a key that
/// starts with a lowercase letter also matches the word with a capital first letter (the start
/// of a sentence).
#[derive(Clone, Debug, Default)]
pub(crate) struct Project {
    /// Each key, the phonemes for `aula` (its phonemes, else its `say`), and the words of its `say` (none
    /// for a provider with no reading).
    words: Vec<(String, Option<String>, Option<String>)>,
}

/// The reading of a word of the project lexicon for each provider: the phonemes for `aula` (its phonemes, else its `say`) and the
/// words of its `say`, each none when that provider has no reading.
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
        Project::with_said(words.into_iter().map(|(w, p)| (w, Some(p), None)).collect())
    }

    /// The lexicon of `words` (a key, the phonemes for `aula` (its phonemes, else its `say`), and the words of its
    /// `phonon` reading).
    pub(crate) fn with_said(words: Vec<(String, Option<String>, Option<String>)>) -> Project {
        Project { words: words.into_iter().rev().collect() }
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
    /// The parts in order are `text`. A word in misaki's inline form (a `pronounce` word) stays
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
            let found = (!core.is_empty() && !aula_stage::has_inline_form(t))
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

    /// `text` with each word of the lexicon that has a reading for `aula` in misaki's inline form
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
/// phonemes of Kokoro's token table.
enum Pronunciation {
    Words(String),
    Phonemes(String),
}

/// The reading of the voices of `aula` of `reading`: its phonemes, else its `say` (#1132).
fn aula_reading(phonemes: Option<String>, say: Option<&str>) -> Option<Pronunciation> {
    match phonemes {
        Some(p) => Some(Pronunciation::Phonemes(p)),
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

    /// True when the front end has the data of the word notes of `aula check` (its list of the
    /// ambiguous words): English only. Another language gets one `missing-data` note.
    pub(crate) fn has_word_data(self) -> bool {
        match self {
            FrontEnd::British => true,
            FrontEnd::Portuguese | FrontEnd::Spanish => false,
        }
    }
}

/// The phonemes of a reading: phonemes as they are, or words with the front end of the
/// narrator of its language (this lexicon of the language, then its G2P). Of words, only the
/// symbols of Kokoro's token table stay, as the narrator keeps only those. Phonemes given as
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
                    Some((phonemes, said)) => {
                        aula_stage::SayPart::Pronounce { written: text, phonemes, said }
                    }
                    None => aula_stage::SayPart::Text(text),
                },
            ));
            continue;
        };
        let WordReading { say, phonemes } = reading;
        let phonemes = aula_reading(phonemes, say.as_deref())
            .map(|r| reading_phonemes(r, front_end))
            .transpose()?;
        let said = say.map(|w| w.trim().to_string());
        out.push(aula_stage::SayPart::Pronounce { written: part.text, phonemes, said });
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
    (Project::with_said(words), problems)
}

/// The phonemes of the reading of the voices of `aula` of the lexicon key `word`, or its
/// problem: a code, a message and a hint.
fn aula_phonemes(
    word: &str,
    reading: Pronunciation,
    front_end: FrontEnd,
) -> Result<String, (String, String, String)> {
    if let Pronunciation::Phonemes(p) = &reading {
        let unknown: String =
            p.chars().filter(|&c| !aula_voice_tts::tokens::is_phoneme(c)).collect();
        if !unknown.is_empty() {
            return Err((
                "lexicon-symbols".into(),
                format!(
                    "lexicon: the aula phonemes of {word:?} have symbols that are not in Kokoro's token table: {unknown:?}"
                ),
                "write the phonemes with misaki's symbols (`A` = eɪ, `I` = aɪ, `Q` = əʊ, `W` = aʊ, `Y` = ɔɪ), as `aula tokens` shows them, or give only a say: { say: \"…\" }".into(),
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
    use super::{Project, is_project_key};

    fn project() -> Project {
        Project::new(vec![
            ("aula".into(), "ˈWlə".into()),
            ("Mobject".into(), "ˈɛm ˈɒbʤɪkt".into()),
            ("GB".into(), "ɡɹˈAt bɹˈɪtᵊn".into()),
            ("Node.js".into(), "nˈQd ʤˈAɛs".into()),
        ])
    }

    #[test]
    fn a_word_of_the_project_becomes_the_inline_form() {
        let p = project();
        assert_eq!(p.apply("I like aula."), "I like [aula](/ˈWlə/).");
        assert_eq!(p.apply("the Mobject class"), "the [Mobject](/ˈɛm ˈɒbʤɪkt/) class");
        assert_eq!(p.apply("in GB, then"), "in [GB](/ɡɹˈAt bɹˈɪtᵊn/), then");
        assert_eq!(p.apply("Node.js."), "[Node.js](/nˈQd ʤˈAɛs/).");
        // The spaces of the text stay as they are.
        assert_eq!(p.apply("a\n  aula  b "), "a\n  [aula](/ˈWlə/)  b ");
        assert_eq!(p.apply(""), "");
        // A `pronounce` word stays as it is, also with spaces in its phonemes.
        assert_eq!(p.apply("[aula](/a b/) aula"), "[aula](/a b/) [aula](/ˈWlə/)");
    }

    #[test]
    fn the_match_has_marks_around_the_word_and_a_possessive() {
        let p = project();
        assert_eq!(p.apply("(aula)"), "([aula](/ˈWlə/))");
        assert_eq!(p.apply("“aula”,"), "“[aula](/ˈWlə/)”,");
        assert_eq!(p.apply("aula's engine"), "[aula's](/ˈWləz/) engine");
        assert_eq!(p.apply("aula’s"), "[aula’s](/ˈWləz/)");
        assert_eq!(p.apply("Mobject's"), "[Mobject's](/ˈɛm ˈɒbʤɪkts/)");
        // Only the whole word.
        for text in ["aulas", "x(aula", "aula-based", "a/aula", "aula'll", "Mobjects"] {
            assert_eq!(p.apply(text), text);
        }
    }

    #[test]
    fn the_case_is_the_same_or_a_capital_first_letter_of_a_lowercase_key() {
        let p = project();
        assert_eq!(p.apply("Aula is"), "[Aula](/ˈWlə/) is");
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
                ("aula's".to_string(), Some((Some("ˈWləz".to_string()), None))),
                (") ".to_string(), None),
                ("GB".to_string(), Some((Some("ɡɹˈAt bɹˈɪtᵊn".to_string()), None))),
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
                entry("aula", None, Some("ˈWlə")),
                entry("two words", None, Some("tˈuː")),
                entry("GB", Some(" "), None),
                entry("Mobject", Some("M object"), Some("ɛm/x")),
                entry("x", None, Some(" ")),
                entry("Felix", Some(" "), Some("fˈilɪks")),
            ],
            super::FrontEnd::British,
        );
        // A say with a problem is left out, and so are phonemes with a problem: "Mobject" keeps
        // its say, and "Felix" its phonemes.
        assert_eq!(
            lexicon.apply("aula GB Mobject x Felix"),
            "[aula](/ˈWlə/) GB Mobject x [Felix](/fˈilɪks/)"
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
                r#"lexicon: the aula phonemes of "Mobject" have symbols that are not in Kokoro's token table: "/""#,
                r#"lexicon: the reading of "x" has no phonemes"#,
                r#"lexicon: the say of "Felix" is empty"#,
            ]
        );
    }

    #[test]
    fn each_provider_has_its_own_reading() {
        let p = Project::with_said(vec![
            ("Felix".into(), Some("fˈilɪks".into()), Some("fee-lix".into())),
            ("GB".into(), None, Some("gigabytes".into())),
        ]);
        // Only the reading for `aula` is in the inline form: a word with no reading for `aula` stays as
        // written, and misaki reads it in its context.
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
        use super::{FrontEnd, Pronunciation, reading_phonemes};
        // A symbol that is not in Kokoro's token table stays in the phonemes, so the caller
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
            apply("4 [GB](/ɡˈɪɡə bˌIts/), in  JSON [1]."),
            "four [GB](/ɡˈɪɡə bˌIts/), in [JSON](/ʤˈAsᵊn/) (one)."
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
        assert_eq!(apply("the ipv4 address"), "the [ipv4](/ˌIpˌiːvˈiː fˈɔː/) address");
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
            assert_eq!(middle(t), m);
        }
        for t in ["Node.js", "f(x)", "s", "*"] {
            assert_eq!(middle(t), t);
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
        for text in ["Mr Smith", "a cap", "my nan", "the os module", "Ok, so", "BeRT"] {
            assert_eq!(apply(text), text);
        }
        assert_eq!(apply("OS"), "[OS](/ˌQˈɛs/)");
    }

    #[test]
    fn a_plural_of_capitals_has_the_phonemes_and_s() {
        assert_eq!(apply("IDEs"), "[IDEs](/ˌIdˌiːˈiːz/)");
        assert_eq!(apply("GUIDs"), "[GUIDs](/ɡˈuːɪdz/)");
        assert_eq!(apply("the ides"), "the ides");
    }

    #[test]
    fn a_word_of_the_table_in_the_words_of_the_step_becomes_the_inline_form() {
        for (text, expected) in [
            ("24kHz", "twenty four [kHz](/kˈɪlQhəːts/)"),
            ("60 Hz", "sixty [Hz](/hˈɜːts/)"),
            (".json", "dot [json](/ʤˈAsᵊn/)"),
            ("(.yml)", "(dot [yml](/jˈamᵊl/))"),
            ("join.onnx", "join dot [onnx](/ˈɒnɪks/)"),
            ("package.json", "package dot [json](/ʤˈAsᵊn/)"),
            ("Open package.json.", "Open package dot [json](/ʤˈAsᵊn/)."),
            ("package.json's keys", "package dot [json's](/ʤˈAsᵊnz/) keys"),
            ("Node.js", "Node dot js"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_word_of_the_table_after_a_hyphen_is_a_word() {
        assert_eq!(apply("wasm-bindgen"), "[wasm](/wˈɒzəm/) [bindgen](/bˈInd ʤˈɛn/)");
        assert_eq!(apply("SPIR-V"), "[SPIR](/spˈɪə/)-V");
        assert_eq!(apply("a-yaml."), "a [yaml](/jˈamᵊl/).");
        assert_eq!(apply("well-known"), "well-known");
    }

    #[test]
    fn each_word_of_the_table_becomes_the_inline_form() {
        for (text, expected) in [
            ("rustc", "[rustc](/ɹˈʌst sˈiː/)"),
            ("kHz", "[kHz](/kˈɪlQhəːts/)"),
            ("onnx", "[onnx](/ˈɒnɪks/)"),
            ("ONNX", "[ONNX](/ˈɒnɪks/)"),
            ("JSON", "[JSON](/ʤˈAsᵊn/)"),
            ("json", "[json](/ʤˈAsᵊn/)"),
            ("WASM", "[WASM](/wˈɒzəm/)"),
            ("CUDA", "[CUDA](/kˈuːdə/)"),
            ("esbuild", "[esbuild](/ˌiːˌɛs bˈɪld/)"),
            ("Kokoro", "[Kokoro](/kˈQkəɹQ/)"),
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
            apply("The ONNX file, at 24 kHz."),
            "The [ONNX](/ˈɒnɪks/) file, at twenty four [kHz](/kˈɪlQhəːts/)."
        );
        assert_eq!(apply("(WASM)"), "([WASM](/wˈɒzəm/))");
    }

    #[test]
    fn a_possessive_is_inside_the_inline_form() {
        for (text, expected) in [
            ("Kokoro's voice", "[Kokoro's](/kˈQkəɹQz/) voice"),
            ("ONNX’s file", "[ONNX’s](/ˈɒnɪksɪz/) file"),
            ("the kHz's", "the [kHz's](/kˈɪlQhəːtsɪz/)"),
            ("Kokoro'sBBC", "Kokoro'sBBC"),
            ("Kokoro'll", "Kokoro'll"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_word_joined_to_another_word_stays() {
        for (text, expected) in [
            ("(ONNX)", "([ONNX](/ˈɒnɪks/))"),
            ("“ONNX”", "“[ONNX](/ˈɒnɪks/)”"),
            ("'ONNX'", "'[ONNX](/ˈɒnɪks/)'"),
            ("ONNX-based", "[ONNX](/ˈɒnɪks/)-based"),
            ("x(ONNX", "x(ONNX"),
            ("-ONNX", "-ONNX"),
            ("a/ONNX", "a/ONNX"),
            ("ONNX/WASM", "ONNX/WASM"),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_changed_text_has_one_space_between_words() {
        assert_eq!(apply("a\n\tKokoro  b\n"), "a [Kokoro](/kˈQkəɹQ/) b");
        assert_eq!(apply("a\n\tb  c\n"), "a\n\tb  c\n");
    }

    #[test]
    fn a_changed_text_has_round_brackets() {
        assert_eq!(apply("[a] ONNX"), "(a) [ONNX](/ˈɒnɪks/)");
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
