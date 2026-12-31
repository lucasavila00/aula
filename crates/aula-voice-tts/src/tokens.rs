//! The tokens of the model: Kokoro v1.0's token table, the token ids of phonemes, and what a sound
//! is. The training data of aula-voice copies them, so a change here changes the training data.

/// Kokoro v1.0's token table: each phoneme and its token id. It is `model.vocab` of
/// `tokenizer.json` of the ONNX export `onnx-community/Kokoro-82M-v1.0-ONNX-timestamped` at the
/// revision `dd4401a9add81ac692d20e240d22ec9dda82cc29` (Apache-2.0).
/// tests/fixtures/kokoro-tokenizer.json is a copy of that file; a test reads it.
/// The hyphen between two words is not Kokoro's: it has an id that Kokoro's table leaves free.
const VOCAB: [(char, u32); 116] = [
    ('$', 0),
    (';', 1),
    (':', 2),
    (',', 3),
    ('.', 4),
    ('!', 5),
    ('?', 6),
    ('—', 9),
    ('…', 10),
    ('"', 11),
    ('(', 12),
    (')', 13),
    ('“', 14),
    ('”', 15),
    (' ', 16),
    ('\u{303}', 17),
    ('ʣ', 18),
    ('ʥ', 19),
    ('ʦ', 20),
    ('ʨ', 21),
    ('ᵝ', 22),
    ('ꭧ', 23),
    ('A', 24),
    ('I', 25),
    ('-', 26),
    ('O', 31),
    ('Q', 33),
    ('S', 35),
    ('T', 36),
    ('W', 39),
    ('Y', 41),
    ('ᵊ', 42),
    ('a', 43),
    ('b', 44),
    ('c', 45),
    ('d', 46),
    ('e', 47),
    ('f', 48),
    ('h', 50),
    ('i', 51),
    ('j', 52),
    ('k', 53),
    ('l', 54),
    ('m', 55),
    ('n', 56),
    ('o', 57),
    ('p', 58),
    ('q', 59),
    ('r', 60),
    ('s', 61),
    ('t', 62),
    ('u', 63),
    ('v', 64),
    ('w', 65),
    ('x', 66),
    ('y', 67),
    ('z', 68),
    ('ɑ', 69),
    ('ɐ', 70),
    ('ɒ', 71),
    ('æ', 72),
    ('β', 75),
    ('ɔ', 76),
    ('ɕ', 77),
    ('ç', 78),
    ('ɖ', 80),
    ('ð', 81),
    ('ʤ', 82),
    ('ə', 83),
    ('ɚ', 85),
    ('ɛ', 86),
    ('ɜ', 87),
    ('ɟ', 90),
    ('ɡ', 92),
    ('ɥ', 99),
    ('ɨ', 101),
    ('ɪ', 102),
    ('ʝ', 103),
    ('ɯ', 110),
    ('ɰ', 111),
    ('ŋ', 112),
    ('ɳ', 113),
    ('ɲ', 114),
    ('ɴ', 115),
    ('ø', 116),
    ('ɸ', 118),
    ('θ', 119),
    ('œ', 120),
    ('ɹ', 123),
    ('ɾ', 125),
    ('ɻ', 126),
    ('ʁ', 128),
    ('ɽ', 129),
    ('ʂ', 130),
    ('ʃ', 131),
    ('ʈ', 132),
    ('ʧ', 133),
    ('ʊ', 135),
    ('ʋ', 136),
    ('ʌ', 138),
    ('ɣ', 139),
    ('ɤ', 140),
    ('χ', 142),
    ('ʎ', 143),
    ('ʒ', 147),
    ('ʔ', 148),
    ('ˈ', 156),
    ('ˌ', 157),
    ('ː', 158),
    ('ʰ', 162),
    ('ʲ', 164),
    ('↓', 169),
    ('→', 171),
    ('↗', 172),
    ('↘', 173),
    ('ᵻ', 177),
];

/// The pad token: the model call has it at both ends.
const PAD: u32 = 0;

/// The most phonemes of one call of the narrator: about 15 s of speech, the longest training clip.
/// A call speaks one sentence, and a longer sentence is an error.
pub const MAX_CALL_PHONEMES: usize = 250;

const STRESS: &str = "ˈˌ";

/// The tilde that makes the vowel before it nasal.
const NASAL: char = '\u{303}';

/// The token id of `phoneme`, if the table has it.
fn id(phoneme: char) -> Option<u32> {
    VOCAB.iter().find(|(c, _)| *c == phoneme).map(|&(_, id)| id)
}

/// True for a phoneme that is a sound: a letter of the table that is not a stress mark. In
/// context, a short word can lose its stress, so the alignment leaves the stress marks out. Spaces and marks are not sounds.
pub fn is_sound(c: char) -> bool {
    c.is_alphabetic() && !is_stress(c) && id(c).is_some()
}

/// True for a stress mark. Its token has the frames of the start of the sound after it.
pub fn is_stress(c: char) -> bool {
    STRESS.contains(c)
}

/// True for the tilde of a nasal vowel. Its token has the frames of the end of the sound before it.
pub fn is_nasal(c: char) -> bool {
    c == NASAL
}

/// The input of the model for some phonemes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tokens {
    /// The token ids: a pad, the id of each one of `phonemes`, and a pad.
    pub ids: Vec<u32>,
    /// The phonemes that the voice knows, with one space between two words and none at the ends.
    pub phonemes: String,
    /// The place of each one of `phonemes` in the characters of the text that [`Tokens::of`] got.
    pub places: Vec<usize>,
}

impl Tokens {
    /// Those of `phonemes`. A character that is not in the token table has no token.
    pub fn of(phonemes: &str) -> Tokens {
        let (phonemes, places) = keep_vocab(phonemes);
        let mut ids = Vec::with_capacity(places.len() + 2);
        ids.push(PAD);
        ids.extend(phonemes.chars().filter_map(id));
        ids.push(PAD);
        Tokens { ids, phonemes, places }
    }
}

/// The phonemes of `phonemes` that are in the table, as Kokoro's tokenizer keeps them, with one
/// space between two words and none at the ends, and the place of each of them in the characters of `phonemes`.
fn keep_vocab(phonemes: &str) -> (String, Vec<usize>) {
    let known = phonemes.chars().enumerate().filter(|&(_, c)| id(c).is_some());
    let mut kept: Vec<(char, usize)> = Vec::new();
    for (place, c) in known {
        if c != ' ' || kept.last().is_some_and(|&(before, _)| before != ' ') {
            kept.push((c, place));
        }
    }
    if kept.last().is_some_and(|&(last, _)| last == ' ') {
        kept.pop();
    }
    kept.into_iter().unzip()
}

/// The number of words of `phonemes` that the narrator speaks: each run between spaces or
/// hyphens with a sound in it. The G2P writes each spoken word as its own run, after its text
/// normalization, so "1,024" is four words ("one thousand twenty four"), and a mark alone ("—") is
/// none.
pub fn spoken_words(phonemes: &str) -> usize {
    phonemes.split([' ', '-']).filter(|run| run.chars().any(is_sound)).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phoneme_that_is_not_in_the_table_has_no_token() {
        assert_eq!(
            Tokens::of(" a\u{1}b  \u{1} a. "),
            Tokens {
                ids: vec![0, 43, 44, 16, 43, 4, 0],
                phonemes: "ab a.".into(),
                places: vec![1, 3, 4, 8, 9]
            }
        );
        assert_eq!(
            Tokens::of(" "),
            Tokens { ids: vec![0, 0], phonemes: String::new(), places: vec![] }
        );
    }

    #[test]
    fn a_sound_is_a_letter_of_the_table_but_no_stress_mark() {
        assert!(is_sound('a') && is_sound('ː') && is_sound('ʰ'));
        assert!(
            !is_sound('ˈ') && !is_sound('ˌ') && !is_sound('.') && !is_sound(' ') && !is_sound('-')
        );
        assert!(!is_sound('\u{303}') && !is_sound('→'));
        // A letter that is not in the table is no sound of the narrator.
        assert!(!is_sound('g'));
    }

    #[test]
    fn spoken_words_are_the_runs_with_a_sound() {
        assert_eq!(spoken_words("wˈʌn θˈaʊzənd — ˈ"), 2);
        assert_eq!(spoken_words("wˈɜːd-fə-wˈɜːd, wˈaɪfaɪ"), 4);
    }

    /// The table is `model.vocab` of the pinned `tokenizer.json`, and the hyphen.
    #[test]
    fn the_table_is_the_pinned_tokenizer() {
        let file = include_bytes!("../tests/fixtures/kokoro-tokenizer.json");
        let json: serde_json::Value = serde_json::from_slice(file).unwrap();
        let vocab = json["model"]["vocab"].as_object().expect("model.vocab");
        let mut table: Vec<(String, Option<u64>)> =
            vocab.iter().map(|(k, v)| (k.clone(), v.as_u64())).collect();
        table.push(("-".to_string(), Some(26)));
        let mut ours: Vec<(String, Option<u64>)> =
            VOCAB.iter().map(|&(c, id)| (c.to_string(), Some(id.into()))).collect();
        table.sort();
        ours.sort();
        assert_eq!(table, ours);
    }
}
