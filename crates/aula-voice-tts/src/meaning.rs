//! What a language model knows of each word of a sentence, for a voice that has one (`text_states` in the `student_config`
//! of its config.json). It has the form of ELECTRA-small, an encoder as BERT: the English one is ELECTRA-small of Google, and
//! the Spanish one is SELECTRA small of Recognai (both Apache-2.0). The networks of the lengths and of the pitch read its states
//! next to the tokens: `aula_voice.meaning` of aula-voice is the reference.
//!
//! 1. [`Vocabulary`] cuts each word of the text into pieces (WordPiece, with no accents, and in small letters if the vocabulary has no
//!    capitals).
//! 2. The blocks read the pieces of the whole sentence. Two of their outputs side by side are the states of a piece.
//! 3. A word has the mean of its pieces, on the scale of the training. Each token of a word has the states of its word. A
//!    token with no word has 0.

use std::collections::HashMap;

use aula_diagnostic::count;
use aula_kernels::layer_norm_eps;
use aula_kernels::transformer::{StackWork, attend, linear, take};
use aula_kernels::{Arena, gelu};
use unicode_general_category::{GeneralCategory as Category, get_general_category};
use unicode_normalization::UnicodeNormalization;

use crate::EngineError;
use crate::model::GROW;
use crate::weights::CHANNELS;

/// The channels of the blocks, those of a head and those in the feed-forward part.
const INNER: usize = 256;
const HEAD: usize = 64;
const FEEDFORWARD: usize = 1024;
const LAYERS: usize = 12;
/// The blocks whose outputs are the states.
const TAKEN: [usize; 2] = [6, 12];
/// The numbers of the states of a piece: `text_states` of config.json.
pub(crate) const STATES: usize = TAKEN.len() * INNER;
/// The most pieces of a sentence, with the start and the end: the places that the model has.
const PLACES: usize = 512;
/// The epsilon of its layer norms.
const EPS: f32 = 1e-12;

/// The table of the pieces of a language model.
#[derive(Clone, Copy, Default)]
pub(crate) struct Table {
    pub pieces: usize,
    /// The numbers of a piece. A layer (`up`) takes them to the blocks, if the blocks have another size.
    pub width: usize,
}

/// The tensors before the blocks, for a table with rows of `width` numbers.
fn before(width: usize) -> usize {
    if width == INNER { 4 } else { 6 }
}

/// Calls `add` with the name and the shape of each tensor of a model with the table `table`, in the order of [`states`].
pub(crate) fn tensors(prefix: &str, table: Table, add: &mut dyn FnMut(String, &[usize])) {
    let Table { pieces, width } = table;
    add(format!("{prefix}.tokens.weight"), &[pieces, width]);
    add(format!("{prefix}.places.weight"), &[PLACES, width]);
    add(format!("{prefix}.norm.weight"), &[width]);
    add(format!("{prefix}.norm.bias"), &[width]);
    if width != INNER {
        add(format!("{prefix}.up.weight"), &[width, INNER]);
        add(format!("{prefix}.up.bias"), &[INNER]);
    }
    for b in 0..LAYERS {
        post_norm_tensors(&format!("{prefix}.blocks.{b}"), add);
    }
    add(format!("{prefix}.mean"), &[STATES]);
    add(format!("{prefix}.scale"), &[STATES]);
}

/// The tensors of a block of [`post_norm_block`].
const POST_NORM_TENSORS: usize = 12;

/// Calls `add` with the name and the shape of each tensor of the block `prefix`, in the order of [`post_norm_block`].
fn post_norm_tensors(prefix: &str, add: &mut dyn FnMut(String, &[usize])) {
    let (c, f) = (INNER, FEEDFORWARD);
    let mut layer = |name: &str, weight: &[usize], bias: usize| {
        add(format!("{prefix}.{name}.weight"), weight);
        add(format!("{prefix}.{name}.bias"), &[bias]);
    };
    layer("attention.qkv", &[c, 3 * c], 3 * c);
    layer("attention.out", &[c, c], c);
    layer("norm1", &[c], c);
    layer("expand", &[c, f], f);
    layer("project", &[f, c], c);
    layer("norm2", &[c], c);
}

/// The work space of the blocks.
#[derive(Default)]
struct BlockWork {
    /// The rows that the buffers have the size for.
    rows: usize,
    stack: StackWork,
    rotary: Vec<f32>,
    h: Vec<f32>,
    qkv: Vec<f32>,
    inner: Vec<f32>,
}

impl BlockWork {
    fn grow(&mut self, rows: usize) {
        if rows > self.rows {
            self.rows = rows.next_multiple_of(GROW);
            // The widest product is that of the feed-forward part, which has a buffer of its own here.
            let bytes = StackWork::bytes_for::<INNER, HEAD>(self.rows, FEEDFORWARD, 0);
            let arena = Arena::with_bytes(bytes);
            self.stack = StackWork::default();
            self.stack.reserve::<INNER, HEAD>(self.rows, FEEDFORWARD, 0, &arena);
        }
    }
}

/// A transformer block of the form of BERT, in place: attention with no rotary places and a feed-forward part, each with
/// its layer norm after it. x is [rows, INNER], and `w` are the tensors of [`post_norm_tensors`], each linear weight packed.
fn post_norm_block(w: &[Vec<f32>], x: &mut [f32], rows: usize, s: &mut BlockWork) {
    let x = &mut x[..rows * INNER];
    // The cosines 1 and the sines 0: no turn.
    let rotary = take(&mut s.rotary, rows * HEAD);
    let (cos, sin) = rotary.split_at_mut(rows * HEAD / 2);
    cos.fill(1.0);
    sin.fill(0.0);
    let h = take(&mut s.h, rows * INNER);
    let qkv = take(&mut s.qkv, rows * 3 * INNER);
    linear(x, rows, INNER, &w[0], Some(&w[1]), 3 * INNER, qkv, false, &mut s.stack.gemm);
    attend::<INNER, HEAD>(qkv, rows, rotary, h, &mut s.stack);
    linear(h, rows, INNER, &w[2], Some(&w[3]), INNER, x, true, &mut s.stack.gemm);
    layer_norm_eps(x, rows, INNER, &w[4], &w[5], EPS);
    let inner = take(&mut s.inner, rows * FEEDFORWARD);
    linear(x, rows, INNER, &w[6], Some(&w[7]), FEEDFORWARD, inner, false, &mut s.stack.gemm);
    gelu(inner);
    linear(inner, rows, FEEDFORWARD, &w[8], Some(&w[9]), INNER, x, true, &mut s.stack.gemm);
    layer_norm_eps(x, rows, INNER, &w[10], &w[11], EPS);
}

/// The pieces of words that the model knows.
pub(crate) struct Vocabulary {
    /// The number of each piece. A piece that does not start a word has "##" before it.
    numbers: HashMap<String, usize>,
    start: usize,
    end: usize,
    unknown: usize,
    /// Whether a word keeps its capitals: a piece has one.
    cased: bool,
}

/// The longest word in letters. A longer one is unknown.
const LONGEST: usize = 100;

impl Vocabulary {
    /// That of the text `pieces`: a piece on each line, in the order of their numbers.
    pub fn new(pieces: &str) -> Result<Vocabulary, EngineError> {
        let numbers: HashMap<String, usize> =
            pieces.lines().enumerate().map(|(n, piece)| (piece.to_owned(), n)).collect();
        let special = |piece: &str| {
            let number = numbers.get(piece).copied();
            number.ok_or_else(|| {
                EngineError::new(format!("the vocabulary of the voice has no {piece}"))
            })
        };
        let (start, end, unknown) = (special("[CLS]")?, special("[SEP]")?, special("[UNK]")?);
        // "[CLS]" and the others are no pieces of words. "ℝ" is a capital with no small letter: a vocabulary of small letters has it.
        let cased = pieces
            .lines()
            .filter(|piece| !piece.starts_with('['))
            .any(|piece| piece.contains(|c: char| !c.to_lowercase().eq([c])));
        Ok(Vocabulary { numbers, start, end, unknown, cased })
    }

    /// Adds the pieces of `word` to `out`, as the tokenizer of BERT gives them.
    pub fn cut(&self, word: &str, out: &mut Vec<usize>) {
        let plain = word
            .chars()
            .filter(|&c| !matches!(c, '\0' | '\u{fffd}') && !is_control(c))
            .nfd()
            .filter(|&c| get_general_category(c) != Category::NonspacingMark);
        let letters: String =
            if self.cased { plain.collect() } else { plain.flat_map(char::to_lowercase).collect() };
        let mut rest = &letters[..];
        while let Some(first) = rest.chars().next() {
            // A mark is a word of its own.
            let length = if stands_alone(first) {
                first.len_utf8()
            } else {
                rest.find(|c: char| stands_alone(c) || c.is_whitespace()).unwrap_or(rest.len())
            };
            let (part, after) = rest.split_at(length.max(first.len_utf8()));
            rest = after;
            if !first.is_whitespace() {
                self.cut_part(part, out);
            }
        }
    }

    /// The longest piece that starts the word, then the longest one that starts the rest. A word with a part that is no
    /// piece is unknown.
    fn cut_part(&self, part: &str, out: &mut Vec<usize>) {
        let first = out.len();
        let mut at = if part.chars().count() > LONGEST { None } else { Some(0) };
        while let Some(start) = at.filter(|&start| start < part.len()) {
            let before = if start == 0 { "" } else { "##" };
            let ends = part[start..].char_indices().map(|(i, c)| start + i + c.len_utf8()).rev();
            let piece = ends
                .map(|end| (end, self.numbers.get(&format!("{before}{}", &part[start..end]))))
                .find_map(|(end, number)| Some((end, *number?)));
            out.extend(piece.map(|(_, number)| number));
            at = piece.map(|(end, _)| end);
        }
        if at.is_none() {
            out.truncate(first);
            out.push(self.unknown);
        }
    }

    /// The number of the pieces.
    pub fn len(&self) -> usize {
        self.numbers.len()
    }
}

fn is_control(c: char) -> bool {
    !c.is_whitespace()
        && matches!(
            get_general_category(c),
            Category::Control
                | Category::Format
                | Category::Surrogate
                | Category::PrivateUse
                | Category::Unassigned
        )
}

/// True for a mark, and for a Chinese character: each is a word of its own.
fn stands_alone(c: char) -> bool {
    c.is_ascii_punctuation()
        || matches!(
            get_general_category(c),
            Category::ConnectorPunctuation
                | Category::DashPunctuation
                | Category::OpenPunctuation
                | Category::ClosePunctuation
                | Category::InitialPunctuation
                | Category::FinalPunctuation
                | Category::OtherPunctuation
        )
        || matches!(c, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{2ceaf}' | '\u{2f800}'..='\u{2fa1f}')
}

/// The work space of a call. It grows to the longest sentence, then stays.
#[derive(Default)]
pub(crate) struct MeaningWork {
    blocks: BlockWork,
    pieces: Vec<usize>,
    /// The first piece of each word, and the end of the last one.
    edges: Vec<usize>,
    table: Vec<f32>,
    x: Vec<f32>,
    /// The states of each word [words, STATES].
    words: Vec<f32>,
    /// The states of each token [tokens, STATES].
    known: Vec<f32>,
}

/// Reads a sentence: the states of each of its tokens are in `s`. `text` has its words and its marks with a space between them, and
/// `words` the number of the one of each token, from 1, or 0. `w` are the tensors of [`tensors`], each linear weight packed.
pub(crate) fn states(
    w: &[Vec<f32>],
    vocabulary: &Vocabulary,
    text: &str,
    words: &[u32],
    s: &mut MeaningWork,
) -> Result<(), EngineError> {
    s.pieces.clear();
    s.pieces.push(vocabulary.start);
    s.edges.clear();
    for word in text.split(' ') {
        s.edges.push(s.pieces.len());
        vocabulary.cut(word, &mut s.pieces);
    }
    s.edges.push(s.pieces.len());
    s.pieces.push(vocabulary.end);
    let (rows, said) = (s.pieces.len(), s.edges.len() - 1);
    if let Some(word) = words.iter().find(|&&word| word as usize > said) {
        return Err(EngineError::new(format!(
            "a token has the word {word} of a text of {} words",
            count(said)
        )));
    }
    if rows > PLACES {
        return Err(EngineError::new(format!(
            "the sentence has {} pieces of words for the language model of the voice; the limit is {}",
            count(rows),
            count(PLACES)
        )));
    }
    s.blocks.grow(rows);
    // The weight of the norm has a number for each one of a row.
    let width = w[2].len();
    let before = before(width);
    let after = before + LAYERS * POST_NORM_TENSORS;
    let x = take(&mut s.x, rows * INNER);
    let read = |rows: &mut [f32]| {
        for (i, (row, &piece)) in rows.chunks_exact_mut(width).zip(&s.pieces).enumerate() {
            let (token, place) = (&w[0][piece * width..][..width], &w[1][i * width..][..width]);
            for ((out, token), place) in row.iter_mut().zip(token).zip(place) {
                *out = token + place;
            }
        }
        layer_norm_eps(rows, s.pieces.len(), width, &w[2], &w[3], EPS);
    };
    if width == INNER {
        read(x);
    } else {
        let table = take(&mut s.table, rows * width);
        read(table);
        linear(table, rows, width, &w[4], Some(&w[5]), INNER, x, false, &mut s.blocks.stack.gemm);
    }
    let means = take(&mut s.words, said * STATES);
    let (mean, scale) = (&w[after], &w[after + 1]);
    for b in 0..LAYERS {
        let t = &w[before + b * POST_NORM_TENSORS..][..POST_NORM_TENSORS];
        post_norm_block(t, x, rows, &mut s.blocks);
        let Some(side) = TAKEN.iter().position(|&layer| layer == b + 1) else { continue };
        for (word, row) in means.as_chunks_mut::<STATES>().0.iter_mut().enumerate() {
            let pieces = s.edges[word]..s.edges[word + 1];
            for (c, out) in row[side * INNER..][..INNER].iter_mut().enumerate() {
                let at = side * INNER + c;
                let sum: f32 = pieces.clone().map(|piece| x[piece * INNER + c]).sum();
                // A word with no piece is not known.
                *out = if pieces.is_empty() {
                    0.0
                } else {
                    (sum / pieces.len() as f32 - mean[at]) / scale[at]
                };
            }
        }
    }
    let known = take(&mut s.known, words.len() * STATES);
    for (row, &word) in known.as_chunks_mut::<STATES>().0.iter_mut().zip(words) {
        match word.checked_sub(1) {
            None => row.fill(0.0),
            Some(word) => row.copy_from_slice(&means[word as usize * STATES..][..STATES]),
        }
    }
    Ok(())
}

/// Adds the layer `weight` [STATES, CHANNELS] (packed, with no bias) of the states of `from` ([`states`]) to x [rows, CHANNELS].
pub(crate) fn add(
    weight: &[f32],
    from: &MeaningWork,
    rows: usize,
    x: &mut [f32],
    s: &mut StackWork,
) {
    linear(&from.known, rows, STATES, weight, None, CHANNELS, x, true, &mut s.gemm);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Capitals stay when the vocabulary has capitals, and accents never stay: the tokenizer of SELECTRA small.
    #[test]
    fn a_vocabulary_with_capitals_keeps_them() {
        let pieces = ["[UNK]", "[CLS]", "[SEP]", "El", "el", "Nan", "##du", "manana"];
        let vocabulary = Vocabulary::new(&pieces.join("\n")).unwrap();
        let mut out = Vec::new();
        for word in ["\u{c9}l", "el", "\u{d1}and\u{fa}", "ma\u{f1}ana", "Ma\u{f1}ana"] {
            vocabulary.cut(word, &mut out);
        }
        assert_eq!(out, [3, 4, 5, 6, 7, 0]);
    }

    /// The vocabulary of George has "ℝ", and no other capital.
    #[test]
    fn a_capital_with_no_small_letter_does_not_keep_the_capitals() {
        let pieces = ["[UNK]", "[CLS]", "[SEP]", "a", "bank", "\u{211d}"];
        let vocabulary = Vocabulary::new(&pieces.join("\n")).unwrap();
        let mut out = Vec::new();
        for word in ["A", "Bank", "\u{211d}"] {
            vocabulary.cut(word, &mut out);
        }
        assert_eq!(out, [3, 4, 5]);
    }

    /// The pieces are those of the tokenizer of ELECTRA-small with these pieces.
    #[test]
    fn a_word_is_cut_into_the_longest_pieces() {
        let pieces =
            ["[UNK]", "[CLS]", "[SEP]", "un", "##want", "##ed", "caf", "##e", "'", "s", "中"];
        let vocabulary = Vocabulary::new(&pieces.join("\n")).unwrap();
        for (word, want) in [
            ("Unwanted", &["un", "##want", "##ed"][..]),
            ("CAF\u{c9}'s", &["caf", "##e", "'", "s"]),
            ("un\u{ad}wanted", &["un", "##want", "##ed"]),
            ("中中", &["中", "中"]),
            ("unwise", &["[UNK]"]),
            ("un—s", &["un", "[UNK]", "s"]),
            ("\u{301}", &[]),
        ] {
            let mut out = Vec::new();
            vocabulary.cut(word, &mut out);
            assert_eq!(out.iter().map(|&n| pieces[n]).collect::<Vec<_>>(), want, "{word}");
        }
        assert_eq!(
            Vocabulary::new("[UNK]\n[CLS]").err().unwrap().to_string(),
            "the vocabulary of the voice has no [SEP]"
        );
    }
}
