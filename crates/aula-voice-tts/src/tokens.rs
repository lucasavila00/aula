//! The tokens of the model: Kokoro v1.0's token table, the cut of phonemes into the batches of the
//! model calls, the token ids of a batch, and what a sound is.
//!
//! These are the rules of kokoro-onnx 0.6's `create_timed`, with Kokoro's batches of at most
//! [`MAX_PHONEME_LENGTH`] (`aula tokens`) or the narrator's of at most [`MAX_CALL_PHONEMES`]. The
//! training data of aula-voice copies them, so a change here changes the training data.

/// Kokoro v1.0's token table: each phoneme and its token id. It is `model.vocab` of
/// `tokenizer.json` of the ONNX export `onnx-community/Kokoro-82M-v1.0-ONNX-timestamped` at the
/// revision `dd4401a9add81ac692d20e240d22ec9dda82cc29` (Apache-2.0).
/// packages/dev-scripts/fixtures/kokoro-tokenizer.json is a copy of that file; a test reads it.
pub const VOCAB: [(char, u32); 115] = [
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
pub const PAD: u32 = 0;

/// The phonemes of a batch of `aula tokens`: the context of a Kokoro run, without its two pads.
pub const MAX_PHONEME_LENGTH: usize = 510;

/// The phonemes of one call of the narrator: about 15 s of speech, the longest training clip.
pub const MAX_CALL_PHONEMES: usize = 250;

const SENTENCE_MARKS: &str = ".!?…";
const CLAUSE_MARKS: &str = ",;:";
const STRESS: &str = "ˈˌ";

/// The token id of `phoneme`, if the table has it.
pub fn id(phoneme: char) -> Option<u32> {
    VOCAB.iter().find(|(c, _)| *c == phoneme).map(|&(_, id)| id)
}

/// True for a symbol that a reading can use: a phoneme of the table that is not the pad `$`.
pub fn is_phoneme(c: char) -> bool {
    c != '$' && id(c).is_some()
}

/// True for a phoneme that is a sound: a letter of the table that is not a stress mark. In
/// context, eSpeak NG drops the stress of short words, so the alignment leaves the stress marks
/// out. Spaces and marks are not sounds.
pub fn is_sound(c: char) -> bool {
    c.is_alphabetic() && !STRESS.contains(c) && id(c).is_some()
}

/// The phonemes of `phonemes` that are in the table, as Kokoro's tokenizer keeps them, with no
/// space at the ends.
pub fn keep_vocab(phonemes: &str) -> String {
    phonemes.chars().filter(|&c| id(c).is_some()).collect::<String>().trim().to_string()
}

/// The ids of the phonemes of `phonemes` that are in the table, and those phonemes (one to one).
pub fn tokenize(phonemes: &str) -> (Vec<u32>, Vec<char>) {
    phonemes.chars().filter_map(|c| id(c).map(|id| (id, c))).unzip()
}

/// The number of words of `phonemes` that the narrator speaks: each run between spaces with a
/// sound in it. The G2P writes each spoken word as its own run, after its text normalization, so
/// "1,024" is four words ("one thousand twenty four"), and a mark alone ("—") is none.
pub fn spoken_words(phonemes: &str) -> usize {
    phonemes.split_whitespace().filter(|run| run.chars().any(is_sound)).count()
}

/// `text` cut at each run of spaces that comes after one of `marks` (at each run of spaces with
/// no marks).
fn cut<'a>(text: &'a str, marks: Option<&str>) -> Vec<&'a str> {
    let mut pieces = Vec::new();
    let mut start = 0;
    let mut before: Option<char> = None;
    let mut chars = text.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        if c.is_whitespace() && marks.is_none_or(|m| before.is_some_and(|b| m.contains(b))) {
            let mut end = i + c.len_utf8();
            while let Some(&(j, d)) = chars.peek() {
                if !d.is_whitespace() {
                    break;
                }
                end = j + d.len_utf8();
                chars.next();
            }
            pieces.push(&text[start..i]);
            start = end;
            before = None;
            continue;
        }
        before = Some(c);
    }
    pieces.push(&text[start..]);
    pieces
}

/// The pieces of `phonemes` of at most `max` phonemes each: cut at sentences, then clauses, then
/// words (from the cut `level`), and sliced only as a last resort.
fn atoms(phonemes: &str, max: usize, level: usize, out: &mut Vec<String>) {
    if phonemes.chars().count() <= max {
        if !phonemes.is_empty() {
            out.push(phonemes.to_string());
        }
        return;
    }
    let cuts = [Some(SENTENCE_MARKS), Some(CLAUSE_MARKS), None];
    for (index, marks) in cuts.iter().enumerate().skip(level) {
        let pieces = cut(phonemes, *marks);
        if pieces.len() > 1 {
            for piece in pieces {
                atoms(piece.trim(), max, index + 1, out);
            }
            return;
        }
    }
    let chars: Vec<char> = phonemes.chars().collect();
    out.extend(chars.chunks(max).map(|chunk| chunk.iter().collect::<String>()));
}

/// The batches of pieces of `lengths`, each at most `limit` with one space between two pieces:
/// `[start, end)` of each.
fn pack(lengths: &[usize], limit: usize) -> Vec<(usize, usize)> {
    let mut batches = Vec::new();
    let (mut start, mut size) = (0, 0);
    for (index, &length) in lengths.iter().enumerate() {
        let candidate = if index == start { length } else { size + 1 + length };
        if candidate > limit && index > start {
            batches.push((start, index));
            start = index;
            size = length;
        } else {
            size = candidate;
        }
    }
    if !lengths.is_empty() {
        batches.push((start, lengths.len()));
    }
    batches
}

/// `phonemes` cut into evenly sized batches of at most `max` phonemes, at the least disruptive
/// place: a sentence, a clause, a word, and only as a last resort inside a word.
pub fn split_phonemes(phonemes: &str, max: usize) -> Vec<String> {
    let mut all = Vec::new();
    atoms(phonemes.trim(), max, 0, &mut all);
    if all.is_empty() {
        return Vec::new();
    }
    let lengths: Vec<usize> = all.iter().map(|a| a.chars().count()).collect();
    let fewest = pack(&lengths, max).len();
    let mut low = lengths.iter().copied().max().unwrap_or(0);
    let mut high = max;
    while low < high {
        let middle = (low + high) / 2;
        if pack(&lengths, middle).len() <= fewest {
            high = middle;
        } else {
            low = middle + 1;
        }
    }
    pack(&lengths, low).into_iter().map(|(start, end)| all[start..end].join(" ")).collect()
}

/// The batches of `phonemes`, of at most `max` phonemes each. A newline is not in the table: the
/// lines are joined with one space first.
pub fn batches(phonemes: &str, max: usize) -> Vec<String> {
    split_phonemes(&phonemes.split_whitespace().collect::<Vec<_>>().join(" "), max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phonemes_split_at_sentences_first_into_balanced_batches() {
        let sentence = format!("{}.", "a".repeat(300));
        let batches = split_phonemes(&format!("{sentence} {sentence} {sentence}"), 700);
        let lengths: Vec<usize> = batches.iter().map(|b| b.chars().count()).collect();
        assert_eq!(lengths, [603, 301]);
    }

    #[test]
    fn a_long_word_is_sliced_not_dropped() {
        assert_eq!(split_phonemes(&"x".repeat(25), 10), ["xxxxxxxxxx", "xxxxxxxxxx", "xxxxx"]);
    }

    #[test]
    fn clauses_are_the_second_cut_and_words_the_third() {
        assert_eq!(split_phonemes("ab, cd ef", 5), ["ab,", "cd ef"]);
        assert_eq!(split_phonemes("abc def ghi", 7), ["abc def", "ghi"]);
    }

    #[test]
    fn token_batches_are_the_phoneme_batches_with_their_ids() {
        let batches = batches("ab,\nba.", MAX_PHONEME_LENGTH);
        assert_eq!(batches, ["ab, ba."]);
        assert_eq!(tokenize(&batches[0]).0, [43, 44, 3, 16, 44, 43, 4]);
        assert!(super::batches(" \n ", MAX_PHONEME_LENGTH).is_empty());
    }

    #[test]
    fn a_phoneme_that_is_not_in_the_table_has_no_token() {
        assert_eq!(tokenize("a\u{1}b"), (vec![43, 44], vec!['a', 'b']));
        assert_eq!(keep_vocab(" a\u{1}b. "), "ab.");
    }

    #[test]
    fn a_sound_is_a_letter_of_the_table_but_no_stress_mark() {
        assert!(is_sound('a') && is_sound('ː') && is_sound('ʰ'));
        assert!(!is_sound('ˈ') && !is_sound('ˌ') && !is_sound('.') && !is_sound(' '));
        assert!(!is_sound('\u{303}') && !is_sound('→'));
        // A letter that is not in the table is no sound of the narrator.
        assert!(!is_sound('g'));
        assert!(is_phoneme('a') && !is_phoneme('$') && !is_phoneme('g'));
    }

    #[test]
    fn spoken_words_are_the_runs_with_a_sound() {
        assert_eq!(spoken_words("wˈʌn θˈaʊzənd — ˈ"), 2);
    }

    /// The table is `model.vocab` of the pinned `tokenizer.json`.
    #[test]
    fn the_table_is_the_pinned_tokenizer() {
        let file = include_bytes!("../../../packages/dev-scripts/fixtures/kokoro-tokenizer.json");
        let json = aula_kernels::json::parse(file).unwrap();
        let Some(aula_kernels::json::Value::Object(vocab)) =
            json.get("model").and_then(|m| m.get("vocab"))
        else {
            panic!("no model.vocab");
        };
        let mut table: Vec<(String, Option<usize>)> =
            vocab.iter().map(|(k, v)| (k.clone(), v.as_count())).collect();
        let mut ours: Vec<(String, Option<usize>)> =
            VOCAB.iter().map(|&(c, id)| (c.to_string(), Some(id as usize))).collect();
        table.sort();
        ours.sort();
        assert_eq!(table, ours);
    }
}
