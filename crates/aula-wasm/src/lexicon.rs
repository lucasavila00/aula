//! aula's pronunciation lexicon: the words that misaki reads badly, and the dot in a file name.
//!
//! It changes the text before misaki's G2P reads it (`text::phonemize`), so the CLI, `aula web`
//! and the browser use the same lexicon. misaki's data does not change, so the parity tests of
//! aula-g2p stay as they are.
//!
//! - A word of [`WORDS`] becomes misaki's inline form `[word](/phonemes/)`. The match is the whole
//!   word, with any case: `ONNX`, `onnx` and `Onnx` are the same entry.
//! - A file name (`join.onnx`, `package.json`, `Node.js`) is said with "dot" between its parts.
//!   Each part can be a word of the table. A dot at the end of a word ends a sentence, and it
//!   stays.
//!
//! A text that the lexicon changes has one space between its words (misaki puts an inline form
//! on the wrong word after a new line, a tab or two spaces), and round brackets in place of
//! square ones (misaki's inline form would take them).
//!
//! A word keeps its place in the word timings: the narrator reads each word of a cue alone with
//! the same phonemizer (`timesOfWords`), so the lexicon gives it the same phonemes there.

/// Each word, in lower case, and its phonemes. The phonemes use misaki's symbols (`A` = eɪ,
/// `I` = aɪ, `Q` = əʊ), and each symbol is in Kokoro's token table. The standard is British
/// English, as a teacher says the word in a lesson. Issue #438 has the source of each entry.
const WORDS: &[(&str, &str)] = &[
    // "cooda", not "C U D A".
    ("cuda", "kˈuːdə"),
    // "E S build", not "esbild".
    ("esbuild", "ˌiːˌɛs bˈɪld"),
    // "jason", not "J S O N".
    ("json", "ʤˈAsᵊn"),
    // "kilohertz", not "K H Z".
    ("khz", "kˈɪlQhəːts"),
    // "KO-ko-ro", not "ko-KO-ro".
    ("kokoro", "kˈQkəɹQ"),
    // "onyx", not "O N N X" or "ongks".
    ("onnx", "ˈɒnɪks"),
    // "rust C", not "rustk".
    ("rustc", "ɹˈʌst sˈiː"),
    // "wazzum", not "W A S M".
    ("wasm", "wˈɒzəm"),
];

/// The phonemes of a word of the table, with any case.
fn phonemes_of(word: &str) -> Option<&'static str> {
    WORDS.iter().find(|(w, _)| w.eq_ignore_ascii_case(word)).map(|(_, p)| *p)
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
    match phonemes_of(word) {
        Some(p) if inline && s.is_empty() => format!("[{word}](/{p}/)"),
        Some(p) if inline => format!("[{word}{s}](/{p}{}/)", possessive(p)),
        _ => format!("{word}{s}"),
    }
}

/// True when every part of a dotted name has two or more characters and a letter. So
/// `package.json` and `Node.js` are file names, but `e.g`, `U.S` and `3.5` are not.
fn is_file_name(parts: &[&str]) -> bool {
    parts.len() > 1
        && parts.iter().all(|p| p.chars().count() > 1 && p.chars().any(char::is_alphabetic))
}

/// A run of letters, digits and dots, with no dot at its two ends, and its possessive `'s`.
fn name(run: &str, s: &str, inline: bool) -> String {
    let parts: Vec<&str> = run.split('.').collect();
    if is_file_name(&parts) {
        let last = parts.len() - 1;
        let said: Vec<String> = parts
            .iter()
            .enumerate()
            .map(|(i, p)| word(p, if i == last { s } else { "" }, inline))
            .collect();
        said.join(" dot ")
    } else {
        word(run, s, inline)
    }
}

const APOSTROPHES: [char; 2] = ['\'', '’'];

/// The marks that can come before a word in the inline form. After other marks, misaki puts
/// the inline form on the wrong word.
const OPENING: &str = "(\"“‘'«";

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
        // A dot at the end is a full stop, not a part of the name.
        let core = rest[..end].trim_end_matches('.');
        let after = &rest[core.len()..];
        let s = possessive_at(after);
        let tail = &after[s.len()..];
        let inline = first
            && before.chars().all(|c| OPENING.contains(c))
            && (tail.starts_with('-') || !tail.chars().any(char::is_alphanumeric));
        let s = if inline { s } else { "" };
        out.push_str(&name(core, s, inline));
        rest = &after[s.len()..];
        first = false;
    }
    out.push_str(rest);
    out
}

/// The text with the lexicon's words in misaki's inline form, and "dot" in file names.
pub(crate) fn apply(text: &str) -> String {
    // misaki's inline form has square brackets: a square bracket of the text would take a part
    // of the text into the inline form. So a changed text has round brackets.
    let round = text.replace('[', "(").replace(']', ")");
    let tokens: Vec<String> = round.split_whitespace().map(token).collect();
    if tokens.iter().map(String::as_str).eq(round.split_whitespace()) {
        return text.to_string();
    }
    // misaki puts an inline form on the wrong word when a space that is not one plain space (a
    // new line, a tab, two spaces) comes before it. So a changed text has one space between
    // its words. The narrator reads a new line as a space too.
    tokens.join(" ")
}

#[cfg(test)]
mod tests {
    use super::apply;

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
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn only_whole_words_match() {
        assert_eq!(apply("jsonl wasmtime rustcode"), "jsonl wasmtime rustcode");
        assert_eq!(
            apply("The ONNX file, at 24 kHz."),
            "The [ONNX](/ˈɒnɪks/) file, at 24 [kHz](/kˈɪlQhəːts/)."
        );
        assert_eq!(apply("(WASM)"), "([WASM](/wˈɒzəm/))");
    }

    #[test]
    fn a_file_name_has_dot_between_its_parts() {
        for (text, expected) in [
            ("join.onnx", "join dot [onnx](/ˈɒnɪks/)"),
            ("size.lock", "size dot lock"),
            ("index.ts", "index dot ts"),
            ("package.json", "package dot [json](/ʤˈAsᵊn/)"),
            ("Node.js", "Node dot js"),
            ("Open package.json.", "Open package dot [json](/ʤˈAsᵊn/)."),
        ] {
            assert_eq!(apply(text), expected, "{text}");
        }
    }

    #[test]
    fn a_possessive_is_inside_the_inline_form() {
        for (text, expected) in [
            ("Kokoro's voice", "[Kokoro's](/kˈQkəɹQz/) voice"),
            ("ONNX’s file", "[ONNX’s](/ˈɒnɪksɪz/) file"),
            ("the kHz's", "the [kHz's](/kˈɪlQhəːtsɪz/)"),
            ("package.json's keys", "package dot [json's](/ʤˈAsᵊnz/) keys"),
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
            ("a/package.json", "a/package dot json"),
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
            "$1.5 million, 3.5 seconds, v1.2",
            "SHA-256 and UTF-8.",
            "It's done!",
            "",
        ] {
            assert_eq!(apply(text), text);
        }
    }
}
