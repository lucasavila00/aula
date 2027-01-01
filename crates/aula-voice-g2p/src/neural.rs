//! The neural G2P of [aula-voice](https://github.com/lucasavila00/aula-voice) (its
//! `docs/g2p.md`): the characters of a sentence to its phonemes, in one pass of a small transformer.
//!
//! 1. [`clean`] writes each mark in one way, and `sentences` cuts the text.
//! 2. The transformer reads the characters. Each character gives some slots, and each slot gives one
//!    symbol or nothing. The phonemes are the symbols in order, with no repeats (CTC).
//! 3. A word with two or more pronunciations gets the most probable one of the list of the model
//!    file. A word whose phonemes the caller gives ([`Given`]) has them: the model still reads
//!    the letters of the written word, so the words around it keep their context. A space of the text
//!    beside it is always in the phonemes.
//! 4. The slots also say which word of the text each phoneme comes from ([`TextReading::words`]): a voice can have a model
//!    that knows the words.
//! 5. A word that the training does not have, or whose phonemes the model is not sure of, is a
//!    [`Guess`]: its phonemes are often wrong.
//!
//! Each language has its own model file, with its characters, its symbols and its words. Two
//! rules are only for English: the sounds of the possessive "'s", and the titles ("Mr").
//!
//! The arithmetic is that of `aula-kernels`.

use std::collections::HashMap;
use std::ops::Range;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use aula_kernels::transformer::{
    BLOCK_TENSORS, CHANNELS, HEADS, Shape, StackWork, WIDTH, fill, linear, stack,
};
use aula_kernels::{Arena, decode_f16_le, decode_f32_le, decode_i8, pack, safetensors};
use aula_text_to_words::{
    FINAL, Language, OPENING, Unclear, is_end_mark, is_short_word, text_to_words,
};
use fancy_regex::Regex;
use serde_json::Value;

use crate::ipa::is_mark;

/// The output "nothing"; the input "a character that the model does not know".
const BLANK: usize = 0;
/// The marks around a word with given phonemes, while the text is cleaned and cut.
const OPEN: char = '\u{e000}';
const CLOSE: char = '\u{e001}';
/// The end of the name of the scales of an int8 weight: `x.weight.scale` (float32) has one value for each output channel of
/// `x.weight`.
const SCALE: &str = ".scale";
/// What the model reads for a given word with nothing to read (`_`, `24/7`): a word of the three languages. So the
/// marks and the words around it have the context of a word.
const STAND_IN: &str = "total";

/// The marks, the hyphen and the space: what is not in a word.
const BREAKS: &str = " -;:,.!?—…\"()“”¿¡";

/// The most slots of one sentence: the size of the work space of the model. A sentence in capitals has
/// about 2,800 slots at the limit of `aula check` (250 phonemes). A paragraph that
/// the G2P does not cut (for example, each sentence ends in a quote) can have more: this is about 250
/// usual words.
const MAX_SLOTS: usize = 4096;

/// A sentence is too large for the work space of the model. It has more phonemes than a voice speaks in one call too.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SentenceTooLarge;

/// How many symbols a character can give, as the model was trained: "7" is "seven", "W" is
/// "double-u", and a point can be " dot " and the names of the letters after it.
fn slots(c: char) -> usize {
    match c {
        '.' => 16,
        '%' | '£' | '$' | '€' => 10,
        '²' | '³' | '0'..='9' => 14,
        _ if c.is_uppercase() => 9,
        'a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'x' => 3,
        _ => 2,
    }
}

fn regex(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("a valid pattern"))
}

/// A letter with a mark that is written as two characters, as one: the letters that the model knows.
fn composed(text: &str) -> String {
    const MARKS: &[(char, &str, &str)] = &[
        ('\u{300}', "aeiouAEIOU", "àèìòùÀÈÌÒÙ"),
        ('\u{301}', "aeiouyAEIOU", "áéíóúýÁÉÍÓÚ"),
        ('\u{302}', "aeiouAEIOU", "âêîôûÂÊÎÔÛ"),
        ('\u{303}', "aonAON", "ãõñÃÕÑ"),
        ('\u{304}', "aeiou", "āēīōū"),
        ('\u{308}', "aeiouAOU", "äëïöüÄÖÜ"),
        ('\u{327}', "cC", "çÇ"),
    ];
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        let found = MARKS.iter().find(|(mark, _, _)| *mark == c).and_then(|(_, from, to)| {
            let last = out.chars().last()?;
            from.chars().zip(to.chars()).find(|(f, _)| *f == last).map(|(_, t)| t)
        });
        if let Some(letter) = found {
            out.pop();
            out.push(letter);
        } else {
            out.push(c);
        }
    }
    out
}

/// `text` with one way to write each mark, as the model reads it.
pub fn clean(text: &str) -> String {
    static QUOTED: OnceLock<Regex> = OnceLock::new();
    static DASH: OnceLock<Regex> = OnceLock::new();
    let mut text = composed(text)
        .replace(['’', '‘', '´', '`'], "'")
        .replace(['«', '»', '„'], "\"")
        .replace("...", "…");
    text.retain(|c| !matches!(c, '\u{ad}' | '\u{200b}'));
    // 'quoted' words, not the end of "boys'".
    let quoted = r#"(?<![\p{L}\p{N}_\x{e001}])'(?=[\p{L}\p{N}_\x{e000}])([^"]*?[\p{L}\p{N}_.,!?…\x{e001}])'(?![\p{L}\p{N}_\x{e000}])"#;
    let text = regex(&QUOTED, quoted).replace_all(&text, "\"$1\"");
    let text = regex(&DASH, r"\s+[-–—]+\s+|\s*(?:–|—|--)\s*").replace_all(&text, " — ");
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `clean` English text with no point after a title: "Mr Smith".
fn titles(text: &str) -> String {
    static TITLE: OnceLock<Regex> = OnceLock::new();
    regex(&TITLE, r"\b(Mr|Mrs|Ms)\.(?=\s)").replace_all(text, "$1").into_owned()
}

/// The sentences of `clean` text. A mark with a small letter after it does not end a sentence
/// ("e.g. the"), and the "No." of a number does not.
fn sentences(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let (mut start, mut before) = (0, ' ');
    for (i, c) in text.char_indices() {
        let next = text[i + c.len_utf8()..].chars().find(|&n| n != OPEN);
        if c == ' '
            && FINAL.contains(before)
            && next.is_some_and(|n| !n.is_lowercase())
            && !is_short_word(&text[start..i], &text[i + 1..])
        {
            out.push(&text[start..i]);
            start = i + 1;
        }
        if c != CLOSE {
            before = c;
        }
    }
    out.push(&text[start..]);
    out
}

/// The phonemes of a word that the caller knows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Given {
    /// The place of the word in the text, in bytes.
    pub written: Range<usize>,
    /// Its phonemes: the symbols of the model.
    pub phonemes: String,
}

/// A word of a sentence with given phonemes: its characters `[first, last)`, and the phonemes.
type Placed = (usize, usize, String);

/// What the model reads of the letters of a given word: each character that no word has is a gap, and a part between
/// two gaps with no letter goes out. `foo=bar` is "foo bar", and `__` is nothing.
fn readable(word: &str) -> String {
    let is_readable =
        |c: char| c.is_alphabetic() || is_end_mark(c) || OPENING.contains(c) || "-–—'’".contains(c);
    if word.chars().all(is_readable) {
        return word.to_string();
    }
    let parts = word.split(|c| !is_readable(c)).filter(|part| part.contains(char::is_alphabetic));
    parts.collect::<Vec<_>>().join(" ")
}

/// The sentences of `text`, as the model reads them: the characters of each one, and its words with
/// the phonemes of `given`, which is in the order of the text.
fn cut(text: &str, given: &[Given], language: Language) -> Vec<(Vec<char>, Vec<Placed>)> {
    // The given words between marks, which stay on their word when the text changes around it.
    let mut marked = String::with_capacity(text.len());
    let mut at = 0;
    for Given { written, .. } in given {
        marked.push_str(&text[at..written.start]);
        let word = readable(&text[written.clone()]);
        let word = if word.is_empty() { STAND_IN } else { &word };
        marked.extend([OPEN].into_iter().chain(word.chars()).chain([CLOSE]));
        at = written.end;
    }
    marked.push_str(&text[at..]);
    let mut given = given.iter().map(|one| one.phonemes.clone());
    let mut text = clean(&marked);
    if language == Language::English {
        text = titles(&text);
    }
    let cut = sentences(&text).into_iter().map(|sentence| {
        let mut chars = Vec::with_capacity(sentence.len());
        let mut places = Vec::new();
        let mut start = 0;
        for c in sentence.chars() {
            match c {
                OPEN => start = chars.len(),
                CLOSE => places.push((start, chars.len(), given.next().unwrap_or_default())),
                c => chars.push(c),
            }
        }
        (chars, places)
    });
    cut.filter(|(chars, _)| !chars.is_empty()).collect()
}

/// True when `text` has a letter or a digit. The model does not read a text that has only marks: it can
/// give a sound for it.
fn has_words(text: &str) -> bool {
    text.contains(char::is_alphanumeric)
}

/// The reading of a text that has only marks.
fn marks(text: &str, language: Language) -> TextReading {
    let mut marks = clean(text);
    // A hyphen is only between two words.
    marks.retain(|c| c != '-' && is_mark(language, c));
    let words = marks.chars().map(|_| 0).collect();
    TextReading { phonemes: marks, words, ..TextReading::default() }
}

/// The texts that the model of `language` gets for `text`, with no lexicon: its words, with one way to write each mark,
/// in sentences. The training of aula-voice reads its texts here, so it has the same texts as the narrator.
///
/// # Errors
///
/// The parts of the text that have no clear words.
pub fn inputs(text: &str, language: Language) -> Result<Vec<String>, Vec<Unclear>> {
    let said = text_to_words(text, language, &[])?;
    let said = said.into_iter().map(|one| one.words).collect::<Vec<_>>().join(" ");
    if !has_words(&said) {
        return Ok(Vec::new());
    }
    let cut = cut(&said, &[], language).into_iter();
    Ok(cut.map(|(chars, _)| chars.into_iter().collect()).collect())
}

/// A word with a choice of phonemes: its characters, and the pronunciations that it can have.
struct Choice {
    first: usize,
    last: usize,
    readings: Vec<String>,
    /// True for a word with given phonemes: they are all of its output.
    given: bool,
}

/// The English possessive of `sounds`.
fn add_s(sounds: &str) -> String {
    let end = match sounds.chars().last() {
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        Some(c) if "ptkfθ".contains(c) => "s",
        _ => "z",
    };
    format!("{sounds}{end}")
}

/// Why the phonemes of a word can be wrong.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Doubt {
    /// The word is not in the training of the model.
    New,
    /// The model gives the phonemes less than half of the chance, or they cannot be a word.
    Unsure,
}

/// A word whose phonemes can be wrong.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Guess {
    /// The word, as `clean` text has it.
    pub word: String,
    /// Its phonemes in the text.
    pub phonemes: String,
    /// Why they can be wrong.
    pub doubt: Doubt,
}

/// What the G2P reads for a text.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TextReading {
    /// The phonemes of the text.
    pub phonemes: String,
    /// The text that the model read: its words, its marks and its hyphens, each with one space before the next one.
    pub text: String,
    /// For each character of `phonemes`, the number of the word or the mark of `text` that gave it, from 1. It is 0 for a
    /// space, and for a mark that the text does not have there.
    pub words: Vec<u32>,
    /// Each use of a word whose phonemes can be wrong, in the order of the text. A word with given
    /// phonemes is never one.
    pub guesses: Vec<Guess>,
}

/// The words of the training, as a Bloom filter: it knows each of them, and it takes about 1 in 100
/// other words for one of them.
struct Known(Vec<u8>);

impl Known {
    /// True when the filter has `word`: "Cat", "cat" and "cat's" are one word in the filter of
    /// each language. A word in capitals is another one.
    fn has(&self, word: &str) -> bool {
        let word = word.strip_suffix('\'').unwrap_or(word);
        let word = word.strip_suffix("'s").unwrap_or(word);
        let name = if capitals(word) { word.to_string() } else { word.to_lowercase() };
        // The 64-bit FNV-1a hash: its two halves give the seven bits of the word.
        let hash = name.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3)
        });
        let (low, high, size) = (hash & 0xffff_ffff, hash >> 32, 8 * self.0.len() as u64);
        (0..7)
            .map(|n| (low + n * high) % size)
            .all(|bit| self.0[(bit / 8) as usize] >> (bit % 8) & 1 == 1)
    }
}

/// True for a word of two or more letters in capitals ("US").
fn capitals(word: &str) -> bool {
    word.chars().count() > 1
        && word.chars().any(char::is_uppercase)
        && !word.chars().any(char::is_lowercase)
}

/// True for a character of the sounds of a word: not a space or a mark.
fn sound(c: char) -> bool {
    c.is_alphabetic() || matches!(c, 'ˈ' | 'ˌ' | '\u{303}')
}

/// The shape of a word: consonants and whole vowels, each stress mark before a vowel. The vowels are
/// the `symbols` that also exist with a stress mark.
fn word_shape(symbols: &[String]) -> Result<Regex, String> {
    let vowels: Vec<&str> = symbols.iter().filter_map(|s| s.strip_prefix('ˈ')).collect();
    let consonants = symbols.iter().map(String::as_str).filter(|s| {
        s.starts_with(|c: char| c.is_alphabetic() && !"ˈˌ".contains(c)) && !vowels.contains(s)
    });
    let consonants: Vec<&str> = consonants.collect();
    // The longest symbol first: "eɪ" and not "e".
    let any = |mut list: Vec<&str>| {
        list.sort_by_key(|s| std::cmp::Reverse(s.len()));
        list.join("|")
    };
    let (vowel, consonant) = (any(vowels), any(consonants));
    Regex::new(&format!("^(?:(?:{consonant})*[ˈˌ]?(?:{vowel}))+(?:{consonant})*$"))
        .map_err(|e| format!("has symbols that give no shape of a word: {e}"))
}

/// The buffers of one inference, in one [`Arena`] with space for [`MAX_SLOTS`] slots.
struct Work {
    stack: StackWork,
    /// The input of the model for each character.
    ids: Vec<usize, Arena>,
    /// The first slot of each character, and the end.
    edges: Vec<usize, Arena>,
    x: Vec<f32, Arena>,
    hidden: Vec<f32, Arena>,
    /// The log chance of each symbol in each slot: [slots, symbols + 1].
    scores: Vec<f32, Arena>,
}

impl Work {
    /// The work space of a model with `columns` outputs for each slot.
    fn new(feedforward: usize, columns: usize) -> Work {
        let widest = MAX_SLOTS.max(columns);
        let arena = Arena::with_bytes(
            (2 * MAX_SLOTS + 1) * size_of::<usize>()
                + MAX_SLOTS * (2 * CHANNELS + columns) * size_of::<f32>()
                + StackWork::bytes_for::<CHANNELS, WIDTH>(MAX_SLOTS, widest, feedforward),
        );
        let mut stack = StackWork::default();
        stack.reserve::<CHANNELS, WIDTH>(MAX_SLOTS, widest, feedforward, &arena);
        Work {
            stack,
            ids: Vec::with_capacity_in(MAX_SLOTS, arena.clone()),
            edges: Vec::with_capacity_in(MAX_SLOTS + 1, arena.clone()),
            x: fill(&arena, MAX_SLOTS * CHANNELS),
            hidden: fill(&arena, MAX_SLOTS * CHANNELS),
            scores: fill(&arena, MAX_SLOTS * columns),
        }
    }
}

/// The neural G2P: a model and its work space.
pub struct NeuralG2p {
    model: Arc<Model>,
    work: Work,
}

/// What does not change after the load, and the readings.
struct Model {
    language: Language,
    characters: HashMap<char, usize>,
    symbols: Vec<String>,
    readings: HashMap<String, Vec<String>>,
    known: Known,
    word_shape: Regex,
    layers: usize,
    slot_layers: usize,
    shape: Shape,
    tensors: Vec<Vec<f32>>,
    /// The reading of each sentence of the run: the checks, the clock and the voice read the same
    /// texts.
    kept: Mutex<HashMap<(Vec<char>, Vec<Placed>), TextReading>>,
}

impl NeuralG2p {
    /// The G2P of `language` from its model file (`g2p.safetensors` of aula-voice): its weights and
    /// the words of its training, and its sizes, its characters, its symbols and its list of
    /// pronunciations in the header.
    pub fn new(language: Language, file: &[u8]) -> Result<NeuralG2p, String> {
        let bad = |message: String| format!("the G2P model {message}");
        let file = safetensors::read(file).map_err(bad)?;
        let header = |name: &str| {
            let text = file.metadata.get(name).and_then(Value::as_str);
            let text = text.ok_or_else(|| bad(format!("has no {name} in its header")))?;
            serde_json::from_str(text).map_err(|e| bad(format!("has a bad {name}: {e}")))
        };
        let config: Value = header("config")?;
        let count = |key: &str| {
            let value =
                config.get(key).and_then(safetensors::count).filter(|n| (1..=4096).contains(n));
            value.ok_or_else(|| bad(format!("has no valid {key}")))
        };
        let shape = Shape { feedforward: count("feedforward")?, kernel: count("kernel")? };
        if count("channels")? != CHANNELS
            || count("heads")? != HEADS
            || ![5, 7].contains(&shape.kernel)
        {
            return Err(bad(format!(
                "has other sizes than the engine: {CHANNELS} channels, {HEADS} heads, a kernel of 5 or 7"
            )));
        }
        let (layers, slot_layers) = (count("layers")?, count("slot_layers")?);
        let characters = config.get("characters").and_then(Value::as_str);
        let characters: Vec<char> =
            characters.ok_or_else(|| bad("has no characters".into()))?.chars().collect();
        let symbols = config.get("symbols").and_then(Value::as_array).and_then(|list| {
            list.iter()
                .map(|s| s.as_str().filter(|s| !s.is_empty()).map(str::to_string))
                .collect::<Option<Vec<_>>>()
        });
        let symbols = symbols.ok_or_else(|| bad("has no list of symbols".into()))?;
        if !symbols.iter().any(|s| s == " ") {
            return Err(bad("has no space in its symbols".into()));
        }
        let word_shape = word_shape(&symbols).map_err(bad)?;
        let known = file.tensors.iter().find(|t| t.name == "known" && !t.bytes.is_empty());
        let known = known.filter(|t| t.dtype == safetensors::Dtype::U8);
        let known = Known(known.ok_or_else(|| bad("has no known words".into()))?.bytes.to_vec());
        let Value::Object(list) = header("readings")? else {
            return Err(bad("has a list of pronunciations that is not an object".into()));
        };
        let mut readings = HashMap::with_capacity(list.len());
        for (word, options) in list {
            let options: Option<Vec<String>> = options
                .as_array()
                .and_then(|o| o.iter().map(|r| r.as_str().map(str::to_string)).collect());
            let options = options
                .filter(|o| !o.is_empty() && o.iter().all(|r| encode(&symbols, r).is_some()))
                .ok_or_else(|| bad(format!("has a bad pronunciation of {word:?}")))?;
            readings.insert(word, options);
        }
        let most = characters.iter().copied().map(slots).max().unwrap_or(1);
        let mut list: Vec<(String, Vec<usize>)> = Vec::new();
        let mut add = |name: String, shape: &[usize]| list.push((name, shape.to_vec()));
        add("characters.weight".into(), &[characters.len() + 1, CHANNELS]);
        add("slots.weight".into(), &[most, CHANNELS]);
        add("out.weight".into(), &[CHANNELS, symbols.len() + 1]);
        add("out.bias".into(), &[symbols.len() + 1]);
        shape.tensors("encoder", layers, &mut add);
        shape.tensors("decoder", slot_layers, &mut add);
        let mut tensors = Vec::with_capacity(list.len());
        for (name, shape) in list {
            let tensor = file.tensors.iter().find(|t| t.name == name);
            let tensor = tensor.ok_or_else(|| bad(format!("has no tensor {name:?}")))?;
            let table = name == "characters.weight" || name == "slots.weight";
            let (got, bytes) = if table {
                (tensor.shape.clone(), tensor.bytes.to_vec())
            } else {
                tensor.engine_layout()
            };
            if got != shape {
                return Err(bad(format!(
                    "has a tensor {name:?} of the shape {got:?}, not {shape:?}"
                )));
            }
            // A weight is int8, and the bias and the weight of a norm are fp16.
            let values = match (tensor.dtype, &shape[..]) {
                (safetensors::Dtype::F16, [_]) => decode_f16_le(&bytes),
                (safetensors::Dtype::I8, [_, channels]) => {
                    let scale = format!("{name}{}", SCALE);
                    let scales = file.tensors.iter().find(|t| t.name == scale);
                    let scales = scales
                        .filter(|t| t.dtype == safetensors::Dtype::F32 && t.shape == [*channels])
                        .ok_or_else(|| bad(format!("has no valid tensor {scale:?}")))?;
                    let scales = decode_f32_le(scales.bytes).map_err(|e| bad(e.into()))?;
                    decode_i8(&bytes, &scales)
                }
                (dtype, _) => {
                    return Err(bad(format!("has a tensor {name:?} of the type {dtype:?}")));
                }
            };
            let matrix = shape.len() == 2 && !table && !name.contains("depthwise");
            tensors.push(if matrix { pack(&values, shape[0], shape[1]) } else { values });
        }
        let work = Work::new(shape.feedforward, symbols.len() + 1);
        let model = Model {
            language,
            characters: characters.into_iter().zip(1..).collect(),
            symbols,
            readings,
            known,
            word_shape,
            layers,
            slot_layers,
            shape,
            tensors,
            kept: Mutex::default(),
        };
        Ok(NeuralG2p { model: Arc::new(model), work })
    }

    /// A G2P with the same model and the same readings in memory, and a work space of its own: for another thread.
    pub fn another(&self) -> NeuralG2p {
        let Model { shape, symbols, .. } = &*self.model;
        let work = Work::new(shape.feedforward, symbols.len() + 1);
        NeuralG2p { model: Arc::clone(&self.model), work }
    }

    /// The language of the model.
    pub(crate) fn language(&self) -> Language {
        self.model.language
    }

    /// The symbols that the G2P writes: a space, a mark, a consonant, a whole vowel with its
    /// stress, or, in English, the hyphen between two words that the text joins with one.
    pub fn symbols(&self) -> &[String] {
        &self.model.symbols
    }

    /// The phonemes of `text`, and its words whose phonemes can be wrong. A word of `given`, which is in the order of the
    /// text, has the phonemes of it. A text with no letter, no digit and no given word has only its marks.
    pub fn read(&mut self, text: &str, given: &[Given]) -> Result<TextReading, SentenceTooLarge> {
        if !has_words(text) && given.is_empty() {
            return Ok(marks(text, self.model.language));
        }
        let mut out = TextReading::default();
        for key in cut(text, given, self.model.language) {
            let kept = self.model.kept().get(&key).cloned();
            let reading = if let Some(kept) = kept {
                kept
            } else {
                let reading = self.sentence(&key.0, &key.1)?;
                self.model.kept().insert(key, reading.clone());
                reading
            };
            if !out.phonemes.is_empty() && !reading.phonemes.is_empty() {
                out.phonemes.push(' ');
                out.words.push(0);
            }
            out.phonemes.push_str(&reading.phonemes);
            let before = out.text.split_whitespace().count() as u32;
            out.words.extend(reading.words.iter().map(|&n| if n == 0 { 0 } else { before + n }));
            if !out.text.is_empty() {
                out.text.push(' ');
            }
            out.text.push_str(&reading.text);
            out.guesses.extend(reading.guesses);
        }
        Ok(out)
    }

    /// The reading of the characters of one sentence, with the given phonemes of some of its
    /// characters: `[first, last)` of each.
    fn sentence(
        &mut self,
        chars: &[char],
        given: &[Placed],
    ) -> Result<TextReading, SentenceTooLarge> {
        if chars.is_empty() {
            return Ok(TextReading::default());
        }
        self.infer(chars)?;
        let mut choices: Vec<Choice> = given
            .iter()
            .map(|(first, last, ipa)| Choice {
                first: *first,
                last: *last,
                readings: vec![ipa.clone()],
                given: true,
            })
            .collect();
        for (first, last) in words(chars) {
            if !choices.iter().any(|c| c.given && first < c.last && c.first < last) {
                let word: String = chars[first..last].iter().collect();
                choices.push(Choice {
                    first,
                    last,
                    readings: self.model.find(&word),
                    given: false,
                });
            }
        }
        choices.sort_by_key(|c| c.first);
        let slots = self.work.edges[chars.len()];
        let scores = &self.work.scores[..slots * (self.model.symbols.len() + 1)];
        Ok(self.model.choose(chars, &self.work.edges, scores, &choices))
    }

    /// One inference alone, for the test of its allocations.
    #[cfg(feature = "test-support")]
    pub fn inference(&mut self, chars: &[char]) -> Result<&[f32], SentenceTooLarge> {
        self.infer(chars)
    }

    /// One inference: the log chance of each symbol in each slot of the sentence `chars`, in the work
    /// space. It allocates nothing. A sentence with too many slots for the work space is an error.
    fn infer(&mut self, chars: &[char]) -> Result<&[f32], SentenceTooLarge> {
        let model = &*self.model;
        let Work { stack: work, ids, edges, x, hidden, scores, .. } = &mut self.work;
        let id = |c: &char| model.characters.get(c).copied().unwrap_or(BLANK);
        let width = |c: &char| if id(c) == BLANK { 1 } else { slots(*c) };
        let total: usize = chars.iter().map(width).sum();
        if total > MAX_SLOTS {
            return Err(SentenceTooLarge);
        }
        ids.clear();
        ids.extend(chars.iter().map(id));
        edges.clear();
        edges.push(0);
        let mut end = 0;
        edges.extend(chars.iter().map(|c| {
            end += width(c);
            end
        }));
        let t = &model.tensors;
        for (row, &id) in x.as_chunks_mut::<CHANNELS>().0.iter_mut().zip(ids.iter()) {
            row.copy_from_slice(&t[0][id * CHANNELS..][..CHANNELS]);
        }
        let encoder = 4..4 + model.layers * BLOCK_TENSORS + 2;
        let decoder = encoder.end..t.len();
        stack(model.shape, &t[encoder], model.layers, x, ids.len(), hidden, work);
        for (i, h) in hidden.as_chunks::<CHANNELS>().0[..ids.len()].iter().enumerate() {
            for slot in edges[i]..edges[i + 1] {
                let within = &t[1][(slot - edges[i]) * CHANNELS..][..CHANNELS];
                for c in 0..CHANNELS {
                    x[slot * CHANNELS + c] = h[c] + within[c];
                }
            }
        }
        stack(model.shape, &t[decoder], model.slot_layers, x, total, hidden, work);
        let n = model.symbols.len() + 1;
        let scores = &mut scores[..total * n];
        linear(hidden, total, CHANNELS, &t[2], Some(&t[3]), n, scores, false, &mut work.gemm);
        scores.chunks_exact_mut(n).for_each(log_softmax);
        Ok(scores)
    }
}

impl Model {
    fn kept(&self) -> MutexGuard<'_, HashMap<(Vec<char>, Vec<Placed>), TextReading>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// True when each word of `ipa` can be a word, and there is one or more: each has the shape of
    /// a word, and one main stress at most.
    fn right_shape(&self, ipa: &str) -> bool {
        let mut words = ipa.split(|c| !sound(c)).filter(|word| !word.is_empty()).peekable();
        words.peek().is_some()
            && words.all(|word| {
                self.word_shape.is_match(word).unwrap_or(false) && word.matches('ˈ').count() < 2
            })
    }

    /// The pronunciations of `word` in the list, or none. A word in capitals is another word ("US").
    fn find(&self, word: &str) -> Vec<String> {
        let small = if capitals(word) { word.to_string() } else { word.to_lowercase() };
        if let Some(found) = self.readings.get(word).or_else(|| self.readings.get(&small)) {
            return found.clone();
        }
        if self.language == Language::English
            && let Some(stem) = word.strip_suffix("'s")
        {
            return self.find(stem).iter().map(|ipa| add_s(ipa)).collect();
        }
        word.strip_suffix('\'').map(|stem| self.find(stem)).unwrap_or_default()
    }

    /// The phonemes of the best symbol of each of the slots `slots`.
    fn decode(&self, best: &[usize], slots: Range<usize>) -> Phonemes {
        let mut out = Phonemes::default();
        let mut start = slots.start;
        for run in best[slots].chunk_by(|a, b| a == b) {
            let end = start + run.len();
            if run[0] != BLANK {
                out.push(&self.symbols[run[0] - 1], start..end);
            }
            start = end;
        }
        out
    }

    /// The log chance that the slots `[start, end)` give `phonemes`.
    fn chance(&self, scores: &[f32], start: usize, end: usize, phonemes: &str) -> f64 {
        let n = self.symbols.len() + 1;
        let ids = encode(&self.symbols, phonemes).unwrap_or_default();
        chance(&scores[start * n..end * n], n, &ids)
    }

    /// The reading from the `scores` of the slots (the log chance of each symbol). The words of
    /// `choices`, in order, get one of their pronunciations.
    fn choose(
        &self,
        chars: &[char],
        edges: &[usize],
        scores: &[f32],
        choices: &[Choice],
    ) -> TextReading {
        let n = self.symbols.len() + 1;
        let best: Vec<usize> = scores
            .chunks_exact(n)
            .map(|row| (1..n).fold(0, |top, i| if row[i] > row[top] { i } else { top }))
            .collect();
        // A space or a hyphen is between two words of the output.
        let between = |b: usize| b != BLANK && matches!(self.symbols[b - 1].as_str(), " " | "-");
        let spaces: Vec<usize> = (0..best.len()).filter(|&i| between(best[i])).collect();
        let own = |c: &Choice| (edges[c.first], edges[c.last]);
        let (mut out, mut done, mut guesses) = (Phonemes::default(), 0, Vec::new());
        // Each given word, and the place of its phonemes in `out`.
        let mut given = Vec::new();
        for (k, choice) in choices.iter().enumerate() {
            let (first, last) = own(choice);
            let listed = !choice.readings.is_empty();
            let (mut start, mut end) = if choice.given {
                // The output between the spaces (or hyphens) that the gaps beside the word gave.
                let gap = |c: char| c == ' ' || c == '-';
                let left = chars[..choice.first].iter().rposition(|&c| gap(c));
                let right = chars[choice.last..].iter().position(|&c| gap(c));
                let far = |i: usize, s: usize| {
                    edges[i].saturating_sub(s).max((s + 1).saturating_sub(edges[i + 1]))
                };
                // A hyphen can give no space: then the nearest one is of another gap.
                let near = |i: usize| {
                    let s = spaces.iter().copied().min_by_key(|&s| far(i, s))?;
                    let nearer = |j: usize| gap(chars[j]) && far(j, s) < far(i, s);
                    (!(0..chars.len()).any(nearer)).then_some(s)
                };
                // Slots side by side with a space (or a hyphen) give one.
                let after = |s: usize| s + best[s..].iter().take_while(|&&b| between(b)).count();
                let before =
                    |s: usize| s + 1 - best[..=s].iter().rev().take_while(|&&b| between(b)).count();
                (
                    left.map_or(0, |i| near(i).map_or(first, after)),
                    right.map_or(best.len(), |i| near(choice.last + i).map_or(last, before)),
                )
            } else {
                // A sound can come out some slots early or late, so the word is the part between two
                // spaces (or hyphens) of the output that has most of its slots. The own slots of a word
                // of the list are the word when that part has another word too.
                let mut place = (0, best.len());
                let mut most = i64::MIN;
                for p in 0..=spaces.len() {
                    let a = if p == 0 { 0 } else { spaces[p - 1] + 1 };
                    let b = spaces.get(p).copied().unwrap_or(best.len());
                    let shared = last.min(b) as i64 - first.max(a) as i64;
                    if shared > most {
                        (most, place) = (shared, (a, b));
                    }
                }
                let other = listed
                    && choices.iter().enumerate().any(|(j, c)| {
                        let (a, b) = own(c);
                        j != k && (place.0..place.1).contains(&((a + b) / 2))
                    });
                if other { (first, last) } else { place }
            };
            if listed {
                if end <= start {
                    (start, end) = (first, last);
                }
                (start, end) = (start.max(done), end.max(done));
            }
            end = end.max(start);
            // The punctuation around the sounds stays.
            let decoded = self.decode(&best, start..end);
            let old = &decoded.text;
            let (left, right) = match (old.find(sound), old.rfind(sound)) {
                (Some(a), Some(b)) => (a, b + old[b..].chars().next().map_or(0, char::len_utf8)),
                _ => (old.len(), old.len()),
            };
            let around = |ipa: &str| format!("{}{ipa}{}", &old[..left], &old[right..]);
            let mut ipa = &old[left..right];
            if let [one] = &choice.readings[..] {
                ipa = one;
            } else if listed {
                let mut top = f64::NEG_INFINITY;
                for one in &choice.readings {
                    let score = self.chance(scores, start, end, &around(one));
                    if score > top || std::ptr::eq(one, &choice.readings[0]) {
                        (top, ipa) = (score, one);
                    }
                }
            }
            if listed {
                out.extend(self.decode(&best, done..start));
                let slots = |text: &str| text.chars().count();
                let (before, after) = (slots(&old[..left]), slots(&old[..right]));
                out.text.push_str(&around(ipa));
                out.slots.extend_from_slice(&decoded.slots[..before]);
                let place = out.slots.len();
                out.slots.extend(ipa.chars().map(|_| first..last));
                if choice.given {
                    given.push((choice, place..out.slots.len()));
                }
                out.slots.extend_from_slice(&decoded.slots[after..]);
                done = end;
            }
            if choice.given {
                continue;
            }
            let word: String = chars[choice.first..choice.last].iter().collect();
            let half = -std::f64::consts::LN_2;
            let doubt = if !self.known.has(&word) {
                Doubt::New
            } else if !self.right_shape(ipa)
                || self.chance(scores, start, end, &around(ipa)) <= half
            {
                Doubt::Unsure
            } else {
                continue;
            };
            guesses.push(Guess { word, phonemes: ipa.to_string(), doubt });
        }
        out.extend(self.decode(&best, done..best.len()));
        // The model can join a given word to its neighbour, as it joins the letters of a name ("A C B"). A space of the
        // text beside the word stays. From the last word, so a new space does not move the places before it.
        for (word, place) in given.into_iter().rev() {
            let space = |&i: &usize| chars[i] == ' ';
            let mark = |&i: &usize| BREAKS.contains(chars[i]);
            let right = (word.last..chars.len()).take_while(mark).find(space);
            let left = (0..word.first).rev().take_while(mark).find(space);
            for (space, at) in [(right, place.end), (left, place.start)] {
                if let Some(i) = space {
                    out.separate(at, edges[i]..edges[i + 1]);
                }
            }
        }
        let (text, words) = out.words(chars, edges);
        TextReading { phonemes: out.text, text, words, guesses }
    }
}

/// Phonemes, and the slots that gave each of their characters.
#[derive(Default)]
struct Phonemes {
    text: String,
    slots: Vec<Range<usize>>,
}

impl Phonemes {
    /// Adds `text`, which the slots `slots` gave.
    fn push(&mut self, text: &str, slots: Range<usize>) {
        self.text.push_str(text);
        self.slots.extend(text.chars().map(|_| slots.clone()));
    }

    fn extend(&mut self, more: Phonemes) {
        self.text.push_str(&more.text);
        self.slots.extend(more.slots);
    }

    /// Puts a space with the slots `slots` before the character `at`, when it is in the middle of a word.
    fn separate(&mut self, at: usize, slots: Range<usize>) {
        let sound = |i: usize| self.text.chars().nth(i).is_some_and(|c| !BREAKS.contains(c));
        if at > 0 && sound(at - 1) && sound(at) {
            let byte = self.text.chars().take(at).map(char::len_utf8).sum();
            self.text.insert(byte, ' ');
            self.slots.insert(at, slots);
        }
    }

    /// `TextReading::text` and `TextReading::words` of the sentence `chars`, whose character i has the slots from `edges[i]` to
    /// `edges[i + 1]`. A word of the phonemes has the word of the text that has most of its slots. A mark or a hyphen has
    /// the same one of the text, near its slots.
    fn words(&self, chars: &[char], edges: &[usize]) -> (String, Vec<u32>) {
        let mut text = String::new();
        let mut count = 0;
        let mut numbers = Vec::with_capacity(chars.len());
        for (i, &c) in chars.iter().enumerate() {
            if c == ' ' {
                numbers.push(0);
                continue;
            }
            if i == 0 || BREAKS.contains(c) || BREAKS.contains(chars[i - 1]) {
                if count > 0 {
                    text.push(' ');
                }
                count += 1;
            }
            text.push(c);
            numbers.push(count);
        }
        // The character of a slot.
        let letter = |slot: usize| edges.partition_point(|&edge| edge <= slot) - 1;
        let phonemes: Vec<char> = self.text.chars().collect();
        let mut words = Vec::with_capacity(phonemes.len());
        for run in phonemes.chunk_by(|a, b| !BREAKS.contains(*a) && !BREAKS.contains(*b)) {
            let slots = &self.slots[words.len()..][..run.len()];
            let word = if run[0] == ' ' {
                0
            } else if BREAKS.contains(run[0]) {
                let (first, last) = (letter(slots[0].start), letter(slots[0].end - 1));
                let near = first.saturating_sub(2)..(last + 3).min(chars.len());
                near.into_iter().find(|&i| chars[i] == run[0]).map_or(0, |i| numbers[i])
            } else {
                let mut votes: Vec<(u32, usize)> = Vec::new();
                for i in slots.iter().cloned().flatten().map(letter) {
                    if BREAKS.contains(chars[i]) {
                        continue;
                    }
                    match votes.iter_mut().find(|(word, _)| *word == numbers[i]) {
                        Some((_, votes)) => *votes += 1,
                        None => votes.push((numbers[i], 1)),
                    }
                }
                // The first one of two with the same votes.
                votes.iter().rev().max_by_key(|(_, votes)| *votes).map_or(0, |(word, _)| *word)
            };
            words.extend(run.iter().map(|_| word));
        }
        (text, words)
    }
}

/// The ids of the symbols of `phonemes`, the longest symbol first, or none when a part of it is no
/// symbol.
fn encode(symbols: &[String], phonemes: &str) -> Option<Vec<usize>> {
    let mut rest = phonemes;
    let mut ids = Vec::new();
    while !rest.is_empty() {
        let fits = symbols.iter().enumerate().filter(|(_, s)| rest.starts_with(s.as_str()));
        let (i, symbol) = fits.max_by_key(|(_, s)| s.len())?;
        ids.push(i + 1);
        rest = &rest[symbol.len()..];
    }
    Some(ids)
}

/// The scores of one slot as log chances.
fn log_softmax(row: &mut [f32]) {
    let high = f64::from(row.iter().copied().fold(f32::NEG_INFINITY, f32::max));
    let sum: f64 = row.iter().map(|&v| libm::exp(f64::from(v) - high)).sum();
    let total = high + libm::log(sum);
    row.iter_mut().for_each(|v| *v = (f64::from(*v) - total) as f32);
}

/// The words of `chars`: letters, with an apostrophe inside or at the end.
fn words(chars: &[char]) -> Vec<(usize, usize)> {
    let letter = |i: usize| {
        chars.get(i).is_some_and(|c| c.is_alphabetic() || c.is_numeric() && !c.is_ascii_digit())
    };
    let mut out = Vec::new();
    let mut at = 0;
    while at < chars.len() {
        let first = at;
        while letter(at) || (at > first && chars.get(at) == Some(&'\'') && letter(at + 1)) {
            at += 1;
        }
        if at == first {
            at += 1;
            continue;
        }
        if chars.get(at) == Some(&'\'') {
            at += 1;
        }
        out.push((first, at));
    }
    out
}

/// ln(e^a + e^b).
fn log_add(a: f64, b: f64) -> f64 {
    let (high, low) = if a > b { (a, b) } else { (b, a) };
    if low == f64::NEG_INFINITY { high } else { high + libm::log1p(libm::exp(low - high)) }
}

/// The log chance (CTC) that the slots with the log chances `scores` [slots, n] give `symbols`.
fn chance(scores: &[f32], n: usize, symbols: &[usize]) -> f64 {
    // "Nothing" is before, between and after the symbols.
    let states: Vec<usize> =
        [BLANK].into_iter().chain(symbols.iter().flat_map(|&s| [s, BLANK])).collect();
    let mut row = vec![f64::NEG_INFINITY; states.len()];
    for (slot, row_scores) in scores.chunks_exact(n).enumerate() {
        for s in (0..states.len()).rev() {
            let before = if slot == 0 {
                if s < 2 { 0.0 } else { f64::NEG_INFINITY }
            } else {
                let mut sum = row[s];
                if s > 0 {
                    sum = log_add(sum, row[s - 1]);
                }
                // From a symbol to the next one, when they differ.
                if s > 1 && states[s] != BLANK && states[s] != states[s - 2] {
                    sum = log_add(sum, row[s - 2]);
                }
                sum
            };
            row[s] = before + f64::from(row_scores[states[s]]);
        }
    }
    let last = states.len() - 1;
    if last == 0 { row[0] } else { log_add(row[last], row[last - 1]) }
}
