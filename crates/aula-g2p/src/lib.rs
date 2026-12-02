//! English text to Kokoro phonemes: misaki's British path, as Kokoro's `KPipeline(lang_code="b")`
//! calls it (misaki 0.9.4, `en.G2P(trf=False, british=True)`), with the tokenizer and the
//! part-of-speech tagger of spaCy's `en_core_web_sm` 3.8.0.
//!
//! eSpeak NG is not in this crate. misaki reads the words that its dictionaries do not have with
//! eSpeak NG; here [`G2p::phonemize`] gives those words back, the caller reads them with eSpeak
//! NG (see [`espeak`]) and calls again with their phonemes.

use std::collections::HashMap;

pub mod en;
pub mod espeak;
pub mod numbers;
pub mod pyunicode;
pub mod tagger;
pub mod tokenizer;

pub use en::Error;

/// The answer of [`G2p::phonemize`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Phonemes {
    /// The phonemes of the text.
    Done(String),
    /// The texts that need eSpeak NG first, each once, in the order misaki asks for them.
    Missing(Vec<String>),
}

struct Known<'a> {
    known: &'a HashMap<String, String>,
    missing: Vec<String>,
}

impl en::Fallback for Known<'_> {
    fn phonemes(&mut self, text: &str) -> Option<String> {
        let found = self.known.get(text).cloned();
        if found.is_none() && !self.missing.iter().any(|m| m == text) {
            self.missing.push(text.to_string());
        }
        found
    }
}

/// misaki's British G2P with its data.
pub struct G2p {
    inner: en::G2p,
}

impl G2p {
    /// The G2P with the data of this crate (`data/`).
    pub fn new() -> Result<G2p, String> {
        let lexicon = en::Lexicon::new(include_str!("../data/gb_gold.json"), include_str!("../data/gb_silver.json"))?;
        let tokenizer = tokenizer::Tokenizer::from_json(include_str!("../data/spacy_en.json"))?;
        let tagger = tagger::Tagger::new(include_bytes!("../data/tagger.bin"), include_str!("../data/symbols.txt"))?;
        Ok(G2p { inner: en::G2p::new(lexicon, tokenizer, tagger) })
    }

    /// The phonemes of `text`. `fallback` has misaki's eSpeak phonemes of the texts that the
    /// dictionaries cannot read ([`espeak::fallback`]). When one is missing, the answer is the
    /// list of missing texts: read them and call again with them added.
    pub fn phonemize(&self, text: &str, fallback: &HashMap<String, String>) -> Result<Phonemes, Error> {
        let mut known = Known { known: fallback, missing: Vec::new() };
        let ps = self.inner.call(text, &mut known)?;
        Ok(if known.missing.is_empty() { Phonemes::Done(ps) } else { Phonemes::Missing(known.missing) })
    }
}
