//! The sounds of a word in the standard International Phonetic Alphabet (IPA), as the symbols that the G2P writes.
//!
//! The neural G2P writes IPA with some habits of its own, and the voices learned them:
//!
//! | Standard IPA | The symbols | Language |
//! | --- | --- | --- |
//! | The stress mark before the syllable: `ˈstɹiːt` | Before the vowel: `stɹˈiːt` | All |
//! | A full stop between two syllables | Nothing | All |
//! | `dʒ`, `tʃ`, also with a tie | `ʤ`, `ʧ` | All that have the sound: Spanish has no `ʤ` |
//! | `g` of the keyboard | `ɡ` | All |
//! | `r` | `ɹ` | English. In Portuguese and Spanish, `r` is a sound of its own |
//! | `e`, but not in `eɪ`: `bed`, `eə` | `ɛ`: `bɛd`, `ɛə` | English |
//! | `oʊ` | `əʊ` | English: the voices are British |
//! | `l̩`, `m̩`, `n̩`: a consonant that is a syllable | `əl`, `əm`, `ən` | English |
//! | `ʁ`, `h`: the "r" of "rato" | `x` | Portuguese |
//! | `ã` | `ɐ̃` | Portuguese |

use aula_text_to_words::Language;

/// The symbols that the neural G2P of a language writes.
struct Table {
    /// The language, for an error.
    name: &'static str,
    /// The marks of a sentence.
    marks: &'static str,
    /// The sounds. A long vowel, a diphthong and a nasal vowel are each one sound.
    sounds: &'static [&'static str],
    /// The standard IPA that has other symbols here, only for this language.
    written: &'static [(&'static str, &'static str)],
}

/// The standard IPA that has another symbol in each language that has the sound.
const WRITTEN: &[(&str, &str)] = &[
    ("dʒ", "ʤ"),
    ("d\u{361}ʒ", "ʤ"),
    ("d\u{35c}ʒ", "ʤ"),
    ("tʃ", "ʧ"),
    ("t\u{361}ʃ", "ʧ"),
    ("t\u{35c}ʃ", "ʧ"),
    ("g", "ɡ"),
];

const ENGLISH: Table = Table {
    name: "British English",
    marks: " -;:,.!?—…\"()“”",
    sounds: &[
        "b",
        "d",
        "f",
        "h",
        "j",
        "k",
        "l",
        "m",
        "n",
        "p",
        "s",
        "t",
        "v",
        "w",
        "x",
        "z",
        "ð",
        "ŋ",
        "ɡ",
        "ɹ",
        "ʃ",
        "ʒ",
        "θ",
        "ʤ",
        "ʧ",
        "æ",
        "ɒ",
        "ə",
        "ɛ",
        "ɪ",
        "i",
        "ʊ",
        "u",
        "ʌ",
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
    written: &[
        ("r", "ɹ"),
        ("e", "ɛ"),
        ("oʊ", "əʊ"),
        ("l\u{329}", "əl"),
        ("m\u{329}", "əm"),
        ("n\u{329}", "ən"),
    ],
};

const PORTUGUESE: Table = Table {
    name: "Brazilian Portuguese",
    marks: " ;:,.!?—…\"()“”",
    sounds: &[
        "b",
        "d",
        "f",
        "j",
        "k",
        "l",
        "m",
        "n",
        "p",
        "s",
        "t",
        "v",
        "w",
        "x",
        "z",
        "ɡ",
        "ɲ",
        "ɾ",
        "r",
        "ʃ",
        "ʎ",
        "ʒ",
        "ʤ",
        "ʧ",
        "j\u{303}",
        "w\u{303}",
        "a",
        "ɛ",
        "e",
        "i",
        "ɔ",
        "o",
        "u",
        "ɐ",
        "ɪ",
        "ʊ",
        "ɐ\u{303}",
        "e\u{303}",
        "i\u{303}",
        "o\u{303}",
        "u\u{303}",
    ],
    written: &[
        ("ʁ", "x"),
        ("h", "x"),
        ("a\u{303}", "ɐ\u{303}"),
        // The letters of the keyboard that have the tilde in them.
        ("ã", "ɐ\u{303}"),
        ("ẽ", "e\u{303}"),
        ("ĩ", "i\u{303}"),
        ("õ", "o\u{303}"),
        ("ũ", "u\u{303}"),
    ],
};

/// The G2P also writes "¿" and "¡", which are not in the token table of the voices: the narrator leaves them out.
const SPANISH: Table = Table {
    name: "Spanish",
    marks: " ;:,.!?—…\"()“”¿¡",
    sounds: &[
        "b", "d", "f", "j", "k", "l", "m", "n", "p", "s", "t", "w", "x", "ɡ", "ɲ", "ɾ", "r", "ʃ",
        "ʝ", "ʧ", "a", "e", "i", "o", "u",
    ],
    written: &[],
};

/// The first characters of the vowels of the three languages.
const VOWELS: &str = "aeiouæɐɑɒɔəɛɜɪʊʌ";

const STRESS: [char; 2] = ['ˈ', 'ˌ'];

/// The ties between two letters that are one sound.
const TIES: [char; 2] = ['\u{361}', '\u{35c}'];

/// True for a character that changes the letter before it: a mark on it, or a small letter such as "ʰ" or "ː".
fn is_diacritic(c: char) -> bool {
    matches!(c, '\u{300}'..='\u{36f}' | '\u{2b0}'..='\u{2ff}') && !STRESS.contains(&c)
}

impl Table {
    fn of(language: Language) -> &'static Table {
        match language {
            Language::English => &ENGLISH,
            Language::Portuguese => &PORTUGUESE,
            Language::Spanish => &SPANISH,
        }
    }

    /// The longest sound at the start of `sounds`: how the standard IPA writes it, and its symbols.
    fn first(&self, sounds: &str) -> Option<(&'static str, &'static str)> {
        let same = self.sounds.iter().map(|sound| (*sound, *sound));
        let shared = WRITTEN.iter().copied().filter(|(_, symbol)| self.sounds.contains(symbol));
        same.chain(shared)
            .chain(self.written.iter().copied())
            .filter(|(standard, _)| sounds.starts_with(standard))
            .max_by_key(|(standard, _)| standard.len())
    }

    /// The symbols of `word`, which has no space.
    fn word(&self, word: &str) -> Result<String, String> {
        let mut out = String::with_capacity(word.len());
        let mut stress = None;
        let mut rest = word;
        while let Some(c) = rest.chars().next() {
            if c == '.' || STRESS.contains(&c) {
                if c != '.' && stress.replace(c).is_some() {
                    return Err(format!("two stress marks of {word:?} have no vowel between them"));
                }
                rest = &rest[c.len_utf8()..];
                continue;
            }
            let found = self.first(rest);
            let length = found.map_or(c.len_utf8(), |(standard, _)| standard.len());
            let end = sound_end(rest, length);
            // A sound with one more mark on it is another sound.
            let Some((_, symbols)) = found.filter(|_| end == length) else {
                return Err(format!(
                    "{} has no sound \"{}\". Its sounds are: {}",
                    self.name,
                    &rest[..end],
                    // As the standard writes them.
                    self.sounds.join(" ").replace('ʤ', "dʒ").replace('ʧ', "tʃ")
                ));
            };
            if symbols.starts_with(|c| VOWELS.contains(c)) {
                out.extend(stress.take());
            }
            out.push_str(symbols);
            rest = &rest[length..];
        }
        if stress.is_some() {
            return Err(format!("the last stress mark of {word:?} has no vowel after it"));
        }
        if out.is_empty() {
            return Err(format!("{word:?} has no sounds"));
        }
        Ok(out)
    }
}

/// The end of the sound of `rest` whose first `length` bytes are known: after the marks on it, and after the letter that a
/// tie joins to it.
fn sound_end(rest: &str, length: usize) -> usize {
    let mut end = length;
    let mut tied = false;
    for c in rest[length..].chars() {
        if !is_diacritic(c) && !tied {
            break;
        }
        tied = TIES.contains(&c);
        end += c.len_utf8();
    }
    end
}

/// The symbols of the G2P for `sounds`: one or more words of `language` in the standard IPA, with spaces
/// between them.
///
/// A stress mark that is already before the vowel stays there, so the symbols of the G2P give themselves.
///
/// # Errors
///
/// The language does not have one of the sounds, a stress mark has no vowel, or there are no sounds. The text names the
/// first one.
pub fn symbols(language: Language, sounds: &str) -> Result<String, String> {
    let table = Table::of(language);
    let words: Vec<String> =
        sounds.split_whitespace().map(|word| table.word(word)).collect::<Result<_, _>>()?;
    if words.is_empty() {
        return Err("there are no sounds".into());
    }
    Ok(words.join(" "))
}

/// The standard IPA for `symbols`, which the G2P of `language` wrote: [`symbols`] gives them again. A mark of a sentence is
/// left out.
pub fn standard(language: Language, symbols: &str) -> String {
    let marks = Table::of(language).marks;
    let words = symbols.split(|c| marks.contains(c)).filter(|word| !word.is_empty());
    words.map(standard_word).collect::<Vec<_>>().join(" ")
}

/// The standard IPA for the symbols of one word.
fn standard_word(word: &str) -> String {
    // Each letter with the marks on it.
    let mut letters: Vec<String> = vec![];
    for c in word.chars() {
        match letters.last_mut().filter(|_| is_diacritic(c)) {
            Some(letter) => letter.push(c),
            None => letters.push(c.to_string()),
        }
    }
    let mut out: Vec<&str> = vec![];
    for letter in &letters {
        match letter.as_str() {
            "ʤ" => out.push("dʒ"),
            "ʧ" => out.push("tʃ"),
            mark if mark.starts_with(STRESS) => out.insert(syllable(&out), mark),
            // The two sounds are not one.
            "ʒ" if out.last() == Some(&"d") => out.extend([".", "ʒ"]),
            "ʃ" if out.last() == Some(&"t") => out.extend([".", "ʃ"]),
            sound => out.push(sound),
        }
    }
    out.concat()
}

/// Where the syllable of the vowel after `sounds` starts: at the start of the word, or before the last consonant and the one
/// that can be joined to it ("tɹ", "pl", "nj").
fn syllable(sounds: &[&str]) -> usize {
    // "j̃" is the end of the nasal vowel before it.
    let is_consonant = |sound: &&str| {
        !sound.contains(|c| VOWELS.contains(c) || STRESS.contains(&c) || c == '\u{303}')
    };
    let first = sounds.iter().rposition(|sound| !is_consonant(sound)).map_or(0, |at| at + 1);
    if first == 0 {
        return 0;
    }
    match sounds[first..] {
        [] | [.., "ŋ"] => sounds.len(),
        [.., "ŋ", _] => sounds.len() - 1,
        [.., _, "j" | "w"] => sounds.len() - 2,
        [.., "p" | "b" | "t" | "d" | "k" | "ɡ" | "f" | "v" | "θ", "l" | "ɹ" | "ɾ"] => {
            sounds.len() - 2
        }
        _ => sounds.len() - 1,
    }
}

/// True when `c` is a mark of a sentence that the G2P of `language` writes.
pub(crate) fn is_mark(language: Language, c: char) -> bool {
    Table::of(language).marks.contains(c)
}

/// True when `symbol`, one that the model file of a G2P names, is one of `language`: a mark, or a sound with a stress mark
/// or without one.
pub fn has_symbol(language: Language, symbol: &str) -> bool {
    let table = Table::of(language);
    let mut chars = symbol.chars();
    let mark = chars.next().is_some_and(|c| table.marks.contains(c)) && chars.next().is_none();
    mark || table.sounds.contains(&symbol.strip_prefix(STRESS).unwrap_or(symbol))
}
