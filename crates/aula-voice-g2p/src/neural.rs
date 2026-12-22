//! The neural English G2P of [aula-voice](https://github.com/lucasavila00/aula-voice) (its
//! `docs/g2p.md`): the characters of a sentence to its phonemes, in one pass of a small transformer.
//!
//! 1. [`clean`] writes each mark in one way, and `sentences` cuts the text.
//! 2. The transformer reads the characters. Each character gives some slots, and each slot gives one
//!    symbol or nothing. The phonemes are the symbols in order, with no repeats (CTC).
//! 3. A word with two or more pronunciations gets the most probable one of the list of the model
//!    file. A word in the inline form `[word](/phonemes/)` gets its phonemes: the model still reads
//!    the written word, so the words around it keep their context.
//!
//! The arithmetic is that of `aula-kernels`: the same output on every target.

use std::collections::HashMap;
use std::sync::OnceLock;

use aula_kernels::json::{self, Value};
use aula_kernels::transformer::{
    BLOCK_TENSORS, CHANNELS, HEADS, Shape, StackWork, linear, stack, take,
};
use aula_kernels::{Arena, decode_f16_le, decode_f32_le, pack, safetensors};
use fancy_regex::Regex;

use crate::spoken::inline_form;

/// The output "nothing"; the input "a character that the model does not know".
const BLANK: usize = 0;
/// The marks around a word with given phonemes, while the text is cleaned and cut.
const OPEN: char = '\u{e000}';
const CLOSE: char = '\u{e001}';
/// The most slots of one sentence: about 5,000 letters. The time grows with the square of the slots.
const MAX_SLOTS: usize = 16_384;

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
        ('\u{300}', "aeiou", "àèìòù"),
        ('\u{301}', "aeiouyAEIOU", "áéíóúýÁÉÍÓÚ"),
        ('\u{302}', "aeiou", "âêîôû"),
        ('\u{303}', "aon", "ãõñ"),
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
    static TITLE: OnceLock<Regex> = OnceLock::new();
    let mut text = composed(text).replace(['’', '‘', '´', '`'], "'").replace("...", "…");
    text.retain(|c| !matches!(c, '\u{ad}' | '\u{200b}'));
    // 'quoted' words, not the end of "boys'".
    let quoted = r#"(?<![\p{L}\p{N}_\x{e001}])'(?=[\p{L}\p{N}_\x{e000}])([^"]*?[\p{L}\p{N}_.,!?…\x{e001}])'(?![\p{L}\p{N}_\x{e000}])"#;
    let text = regex(&QUOTED, quoted).replace_all(&text, "\"$1\"");
    let text = regex(&DASH, r"\s+[-–—]+\s+|\s*(?:–|—|--)\s*").replace_all(&text, " — ");
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    regex(&TITLE, r"\b(Mr|Mrs|Ms)\.(?=\s)").replace_all(&text, "$1").into_owned()
}

/// The sentences of `clean` text. A mark with a small letter after it does not end a sentence
/// ("e.g. the").
fn sentences(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let (mut start, mut before) = (0, ' ');
    for (i, c) in text.char_indices() {
        let next = text[i + c.len_utf8()..].chars().find(|&n| n != OPEN);
        if c == ' ' && ".!?…".contains(before) && next.is_some_and(|n| !n.is_ascii_lowercase()) {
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

/// A word with a choice of phonemes: its characters, and the pronunciations that it can have.
struct Choice {
    first: usize,
    last: usize,
    readings: Vec<String>,
    /// True for a word with given phonemes: they are all of its output.
    given: bool,
}

/// The plural, the third person or the possessive of `sounds`.
fn add_s(sounds: &str) -> String {
    let end = match sounds.chars().last() {
        Some(c) if "szʃʒʧʤ".contains(c) => "ɪz",
        Some(c) if "ptkfθ".contains(c) => "s",
        _ => "z",
    };
    format!("{sounds}{end}")
}

/// The neural G2P: a model and its work space.
pub struct NeuralG2p {
    characters: HashMap<char, usize>,
    symbols: Vec<char>,
    readings: HashMap<String, Vec<String>>,
    layers: usize,
    slot_layers: usize,
    shape: Shape,
    tensors: Vec<Vec<f32>>,
    work: StackWork,
    /// The slots that `work` has space for.
    space: usize,
    /// The phonemes of each sentence of the run: the checks, the clock and the voice read the same
    /// texts.
    kept: HashMap<(Vec<char>, Vec<Given>), String>,
}

/// The phonemes that the text gives for a word: its characters `[first, last)`, and the phonemes.
type Given = (usize, usize, String);

impl NeuralG2p {
    /// The G2P of a model file (`g2p.safetensors` of aula-voice): its weights, and its sizes, its
    /// characters, its symbols and its list of pronunciations in the header.
    pub fn new(file: &[u8]) -> Result<NeuralG2p, String> {
        let bad = |message: String| format!("the G2P model {message}");
        let file = safetensors::read(file).map_err(bad)?;
        let header = |name: &str| {
            let text = file.metadata.iter().find(|(k, _)| k == name).and_then(|(_, v)| v.as_str());
            let text = text.ok_or_else(|| bad(format!("has no {name} in its header")))?;
            json::parse(text.as_bytes()).map_err(|e| bad(format!("has a bad {name}: {e}")))
        };
        let config = header("config")?;
        let count = |key: &str| {
            let value =
                config.get(key).and_then(Value::as_count).filter(|n| (1..=4096).contains(n));
            value.ok_or_else(|| bad(format!("has no valid {key}")))
        };
        let text = |key: &str| {
            let value = config.get(key).and_then(Value::as_str);
            value.ok_or_else(|| bad(format!("has no {key}")))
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
        let characters: Vec<char> = text("characters")?.chars().collect();
        let symbols: Vec<char> = text("symbols")?.chars().collect();
        if !symbols.contains(&' ') {
            return Err(bad("has no space in its symbols".into()));
        }
        let Value::Object(list) = header("readings")? else {
            return Err(bad("has a list of pronunciations that is not an object".into()));
        };
        let mut readings = HashMap::with_capacity(list.len());
        for (word, options) in list {
            let options: Option<Vec<String>> = options
                .as_array()
                .and_then(|o| o.iter().map(|r| r.as_str().map(str::to_string)).collect());
            let options = options
                .filter(|o| {
                    !o.is_empty() && o.iter().flat_map(|r| r.chars()).all(|c| symbols.contains(&c))
                })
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
            let values = match tensor.dtype {
                safetensors::Dtype::F32 => decode_f32_le(&bytes).map_err(|e| bad(e.into()))?,
                safetensors::Dtype::F16 => decode_f16_le(&bytes),
            };
            let matrix = shape.len() == 2 && !table && !name.contains("depthwise");
            tensors.push(if matrix { pack(&values, shape[0], shape[1]) } else { values });
        }
        Ok(NeuralG2p {
            characters: characters.into_iter().zip(1..).collect(),
            symbols,
            readings,
            layers,
            slot_layers,
            shape,
            tensors,
            work: StackWork::default(),
            space: 0,
            kept: HashMap::new(),
        })
    }

    /// The symbols that the G2P writes.
    pub fn symbols(&self) -> &[char] {
        &self.symbols
    }

    /// The phonemes of `text`. A word in the inline form `[word](/phonemes/)` has its phonemes.
    pub fn read(&mut self, text: &str) -> Result<String, String> {
        // The given words between marks, which stay on their word when the text changes around it.
        let mut marked = String::with_capacity(text.len());
        let mut given = Vec::new();
        let mut rest = text;
        while let Some(c) = rest.chars().next() {
            if let Some((word, phonemes, length)) = inline_form(rest) {
                marked.extend([OPEN].into_iter().chain(word.chars()).chain([CLOSE]));
                given.push(phonemes.to_string());
                rest = &rest[length..];
            } else {
                if c != OPEN && c != CLOSE {
                    marked.push(c);
                }
                rest = &rest[c.len_utf8()..];
            }
        }
        let mut given = given.into_iter();
        let mut out: Vec<String> = Vec::new();
        for sentence in sentences(&clean(&marked)) {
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
            let key = (chars, places);
            let phonemes = if let Some(kept) = self.kept.get(&key) {
                kept.clone()
            } else {
                let phonemes = self.sentence(&key.0, &key.1)?;
                self.kept.insert(key, phonemes.clone());
                phonemes
            };
            if !phonemes.is_empty() {
                out.push(phonemes);
            }
        }
        Ok(out.join(" "))
    }

    /// The phonemes of the characters of one sentence, with the given phonemes of some of its
    /// characters: `[first, last)` of each.
    fn sentence(&mut self, chars: &[char], given: &[Given]) -> Result<String, String> {
        if chars.is_empty() {
            return Ok(String::new());
        }
        let ids: Vec<usize> =
            chars.iter().map(|c| self.characters.get(c).copied().unwrap_or(BLANK)).collect();
        // The first slot of each character, and the end.
        let mut edges = Vec::with_capacity(chars.len() + 1);
        let mut total = 0;
        for (&c, &id) in chars.iter().zip(&ids) {
            edges.push(total);
            total += if id == BLANK { 1 } else { slots(c) };
        }
        edges.push(total);
        if total > MAX_SLOTS {
            return Err(format!(
                "a sentence of {} characters is too long for the G2P",
                chars.len()
            ));
        }
        let logits = self.logits(&ids, &edges);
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
                choices.push(Choice { first, last, readings: self.find(&word), given: false });
            }
        }
        choices.sort_by_key(|c| c.first);
        Ok(self.choose(chars, &edges, &logits, &choices))
    }

    /// The scores of each symbol in each slot: [slots, symbols + 1].
    fn logits(&mut self, ids: &[usize], edges: &[usize]) -> Vec<f32> {
        let total = edges[ids.len()];
        if total > self.space {
            let rows = total.next_power_of_two();
            let feedforward = self.shape.feedforward;
            let arena = Arena::with_bytes(StackWork::bytes_for(rows, rows, feedforward));
            self.work = StackWork::default();
            self.work.reserve(rows, rows, feedforward, &arena);
            self.space = rows;
        }
        let t = &self.tensors;
        let row = |table: &[f32], i: usize| table[i * CHANNELS..(i + 1) * CHANNELS].to_vec();
        let mut x: Vec<f32> = ids.iter().flat_map(|&id| row(&t[0], id)).collect();
        let mut hidden = vec![0.0; x.len()];
        let encoder = 4..4 + self.layers * BLOCK_TENSORS + 2;
        let decoder = encoder.end..t.len();
        stack(self.shape, &t[encoder], self.layers, &mut x, ids.len(), &mut hidden, &mut self.work);
        let x = take(&mut x, total * CHANNELS);
        for (i, h) in hidden.as_chunks::<CHANNELS>().0.iter().enumerate() {
            for slot in edges[i]..edges[i + 1] {
                let within = &t[1][(slot - edges[i]) * CHANNELS..][..CHANNELS];
                for c in 0..CHANNELS {
                    x[slot * CHANNELS + c] = h[c] + within[c];
                }
            }
        }
        let y = take(&mut hidden, total * CHANNELS);
        stack(self.shape, &t[decoder], self.slot_layers, x, total, y, &mut self.work);
        let n = self.symbols.len() + 1;
        let mut out = vec![0.0; total * n];
        linear(y, total, CHANNELS, &t[2], &t[3], n, &mut out, false, &mut self.work.gemm);
        out
    }

    /// The pronunciations of `word` in the list, or none. A word in capitals is another word ("US").
    fn find(&self, word: &str) -> Vec<String> {
        let capitals = word.chars().count() > 1
            && word.chars().any(char::is_uppercase)
            && !word.chars().any(char::is_lowercase);
        let small = if capitals { word.to_string() } else { word.to_lowercase() };
        if let Some(found) = self.readings.get(word).or_else(|| self.readings.get(&small)) {
            return found.clone();
        }
        if let Some(stem) = word.strip_suffix("'s") {
            return self.find(stem).iter().map(|ipa| add_s(ipa)).collect();
        }
        word.strip_suffix('\'').map(|stem| self.find(stem)).unwrap_or_default()
    }

    /// The phonemes of the best symbol of each slot.
    fn decode(&self, best: &[usize]) -> String {
        let mut before = BLANK;
        let mut out = String::new();
        for &n in best {
            if n != BLANK && n != before {
                out.push(self.symbols[n - 1]);
            }
            before = n;
        }
        out
    }

    /// The phonemes from the `logits` of the slots. The words of `choices`, in order, get one of
    /// their pronunciations.
    fn choose(
        &self,
        chars: &[char],
        edges: &[usize],
        logits: &[f32],
        choices: &[Choice],
    ) -> String {
        let n = self.symbols.len() + 1;
        let best: Vec<usize> = logits
            .chunks_exact(n)
            .map(|row| (1..n).fold(0, |top, i| if row[i] > row[top] { i } else { top }))
            .collect();
        let space = 1 + self.symbols.iter().position(|&s| s == ' ').unwrap_or(0);
        let spaces: Vec<usize> = (0..best.len()).filter(|&i| best[i] == space).collect();
        let own = |c: &Choice| (edges[c.first], edges[c.last]);
        let sound = |c: char| c.is_alphabetic() || matches!(c, 'ˈ' | 'ˌ' | '\u{303}');
        let (mut out, mut done) = (String::new(), 0);
        for (k, choice) in choices.iter().enumerate() {
            if choice.readings.is_empty() {
                continue;
            }
            let (first, last) = own(choice);
            let (mut start, mut end) = if choice.given {
                // The output between the spaces of the output that the spaces beside the word gave.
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
                // Slots side by side with a space give one space.
                let after = |s: usize| s + best[s..].iter().take_while(|&&b| b == space).count();
                let before =
                    |s: usize| s + 1 - best[..=s].iter().rev().take_while(|&&b| b == space).count();
                (
                    left.map_or(0, |i| near(i).map_or(first, after)),
                    right.map_or(best.len(), |i| near(choice.last + i).map_or(last, before)),
                )
            } else {
                // A sound can come out some slots early or late, so the word is the part between two
                // spaces of the output that has most of its slots. Its own slots are the word when
                // that part has another word too.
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
                let other = choices.iter().enumerate().any(|(j, c)| {
                    let (a, b) = own(c);
                    j != k && (place.0..place.1).contains(&((a + b) / 2))
                });
                if other { (first, last) } else { place }
            };
            if end <= start {
                (start, end) = (first, last);
            }
            (start, end) = (start.max(done), end.max(done));
            // The punctuation around the sounds stays.
            let old = self.decode(&best[start..end]);
            let (left, right) = match (old.find(sound), old.rfind(sound)) {
                (Some(a), Some(b)) => {
                    (&old[..a], &old[b + old[b..].chars().next().map_or(0, char::len_utf8)..])
                }
                _ => (old.as_str(), ""),
            };
            out.push_str(&self.decode(&best[done..start]));
            let mut top = (f64::NEG_INFINITY, String::new());
            for ipa in &choice.readings {
                let new = format!("{left}{ipa}{right}");
                if choice.readings.len() == 1 {
                    top.1 = new;
                    break;
                }
                let ids: Vec<usize> = new
                    .chars()
                    .filter_map(|c| self.symbols.iter().position(|&s| s == c).map(|i| i + 1))
                    .collect();
                let score = chance(&logits[start * n..end * n], n, &ids);
                if top.1.is_empty() || score > top.0 {
                    top = (score, new);
                }
            }
            out.push_str(&top.1);
            done = end;
        }
        out + &self.decode(&best[done..])
    }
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

/// The log chance (CTC) that the slots with the scores `logits` [slots, n] give `symbols`, plus a
/// constant that depends on the slots only.
fn chance(logits: &[f32], n: usize, symbols: &[usize]) -> f64 {
    // "Nothing" is before, between and after the symbols.
    let states: Vec<usize> =
        [BLANK].into_iter().chain(symbols.iter().flat_map(|&s| [s, BLANK])).collect();
    let mut row = vec![f64::NEG_INFINITY; states.len()];
    for (slot, scores) in logits.chunks_exact(n).enumerate() {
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
            row[s] = before + f64::from(scores[states[s]]);
        }
    }
    let last = states.len() - 1;
    if last == 0 { row[0] } else { log_add(row[last], row[last - 1]) }
}
