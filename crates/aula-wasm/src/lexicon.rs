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

/// One word of the text: the word as misaki must read it.
fn word(word: &str) -> String {
    match phonemes_of(word) {
        Some(p) => format!("[{word}](/{p}/)"),
        None => word.to_string(),
    }
}

/// True when every part of a dotted name has two or more characters and a letter. So
/// `package.json` and `Node.js` are file names, but `e.g`, `U.S` and `3.5` are not.
fn is_file_name(parts: &[&str]) -> bool {
    parts.len() > 1
        && parts.iter().all(|p| p.chars().count() > 1 && p.chars().any(char::is_alphabetic))
}

/// A run of letters, digits and dots, with no dot at its two ends.
fn name(run: &str) -> String {
    let parts: Vec<&str> = run.split('.').collect();
    if is_file_name(&parts) {
        parts.iter().map(|p| word(p)).collect::<Vec<_>>().join(" dot ")
    } else {
        word(run)
    }
}

/// The text with the lexicon's words in misaki's inline form, and "dot" in file names.
pub(crate) fn apply(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(char::is_alphanumeric) {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        let run = &rest[..end];
        // A dot at the end is a full stop, not a part of the name.
        let core = run.trim_end_matches('.');
        out.push_str(&name(core));
        out.push_str(&run[core.len()..]);
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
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
