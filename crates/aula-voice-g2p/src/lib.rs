//! English text to the phonemes of the narrator. It is a port of misaki's British path, the G2P of
//! Kokoro, with the tokenizer and the part-of-speech tagger of spaCy. With it, aula gets the
//! phonemes that Kokoro gets, with no Python. `PosTagger` is spaCy's tokenizer and tagger of
//! Brazilian Portuguese (`pt_core_news_sm`) and of Spanish (`es_core_news_sm`), with no G2P.
//!
//! It is a separate crate because the front end of the narrator is a different job from the
//! model: it has its own reference (misaki and spaCy) and its own parity tests. eSpeak NG is not in
//! this crate. The caller gives it, so this crate stays plain Rust, and eSpeak NG stays a separate
//! component.

pub mod en;
pub mod espeak;
pub mod numbers;
pub mod pyunicode;
pub mod spoken;
pub mod tagger;
pub mod tokenizer;

pub use en::Error;
pub use espeak::Espeak;

/// The labels of the English tagger (`tools/export_tagger.py`): 180 bytes, compiled in.
const LABELS_EN: &str = include_str!("../data/labels_en.txt");

/// The most tagger tokens in one text: the work space of the tagger, sized once at load. A
/// longer text is an error.
pub const MAX_TOKENS: usize = tagger::SCRATCH_TOKENS;

/// misaki's fallback. It keeps each text that it reads.
struct Fallback<'a> {
    espeak: &'a mut dyn Espeak,
    read: Vec<String>,
}

impl en::Fallback for Fallback<'_> {
    fn phonemes(&mut self, text: &str) -> Option<String> {
        self.read.push(text.to_string());
        espeak::fallback(text, self.espeak)
    }
}

/// misaki's British G2P with its data.
pub struct G2p {
    inner: en::G2p,
}

impl G2p {
    /// The G2P from its data: misaki's gold and silver dictionaries (JSON), spaCy's tokenizer
    /// rules (`tools/export_spacy.py`), the tagger weights (`tools/export_tagger.py`) and spaCy's
    /// symbol table.
    pub fn from_parts(
        gold: &str,
        silver: &str,
        spacy: &str,
        tagger: &[u8],
        symbols: &str,
    ) -> Result<G2p, String> {
        let lexicon = en::Lexicon::new(gold, silver)?;
        let tokenizer = tokenizer::Tokenizer::from_json(spacy)?;
        let tagger = tagger::Tagger::new(tagger, symbols, LABELS_EN)?;
        Ok(G2p { inner: en::G2p::new(lexicon, tokenizer, tagger) })
    }

    /// The G2P from the prebuilt binary tables of [`en::Lexicon::from_bin`] and the tagger weights of the
    /// static data: each slice borrows the caller's memory for the life of the G2P.
    pub fn from_static_parts(
        gold: &'static [u8],
        silver: &'static [u8],
        spacy: &'static [u8],
        tagger: &'static [u8],
        symbols: &'static [u8],
    ) -> Result<G2p, String> {
        let lexicon = en::Lexicon::from_bin(gold, silver)?;
        let tokenizer = tokenizer::Tokenizer::from_bin(spacy)?;
        let tagger = tagger::Tagger::from_static_symbols(tagger, symbols, LABELS_EN)?;
        Ok(G2p { inner: en::G2p::new(lexicon, tokenizer, tagger) })
    }

    /// The G2P with the data of this crate (`data/`), prebuilding dictionaries and spaCy tables
    /// into zero-copy binary tables and decoding `tagger.bin` weights once at load.
    ///
    /// The data is compiled into the program: in the engine (wasm32), the host gives it at
    /// runtime with [`G2p::from_static_parts`], so this constructor is not linked there.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new() -> Result<G2p, String> {
        Self::from_static_parts(
            include_bytes!(concat!(env!("OUT_DIR"), "/gb_gold.bin")),
            include_bytes!(concat!(env!("OUT_DIR"), "/gb_silver.bin")),
            include_bytes!(concat!(env!("OUT_DIR"), "/spacy_en.bin")),
            include_bytes!("../data/tagger.bin"),
            include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        )
    }

    /// The phonemes of `text`, as misaki gives them, and the words that the dictionaries cannot
    /// read (each text that goes to `espeak`), in the order of the text. One G2P pass. The caller
    /// keeps the result and passes it on; this crate stores no process-wide map.
    pub fn phonemize_with_unknowns(
        &self,
        text: &str,
        espeak: &mut dyn Espeak,
    ) -> Result<(String, Vec<String>), Error> {
        let mut fallback = Fallback { espeak, read: Vec::new() };
        let phonemes = self.inner.call(text, &mut fallback)?;
        // misaki reads the words from the last to the first.
        fallback.read.reverse();
        Ok((phonemes, fallback.read))
    }

    /// The phonemes of `text`, as misaki gives them. The words that the dictionaries cannot read
    /// go to `espeak`.
    pub fn phonemize(&self, text: &str, espeak: &mut dyn Espeak) -> Result<String, Error> {
        Ok(self.phonemize_with_unknowns(text, espeak)?.0)
    }

    /// The phonemes of many independent texts. The tagger batches its matrix products across
    /// the documents. Each string equals [`Self::phonemize`] of that text alone.
    pub fn phonemize_many(
        &self,
        texts: &[&str],
        espeak: &mut dyn Espeak,
    ) -> Result<Vec<String>, Error> {
        let mut fallback = Fallback { espeak, read: Vec::new() };
        self.inner.call_many(texts, &mut fallback)
    }

    /// The number of tagger tokens of `text` (words and marks, as spaCy splits them). A text of
    /// more than [`MAX_TOKENS`] is an error from [`Self::phonemize`].
    pub fn token_count(&self, text: &str) -> Result<usize, Error> {
        self.inner.token_count(text)
    }

    /// The tagger's tokens of each word of `words`, tagged as one text: the text and the tag of
    /// each token (spaCy's fine-grained tag, as `PRP` or `VBZ`).
    pub fn word_tags(&self, words: &[&str]) -> Result<Vec<Vec<(String, &'static str)>>, Error> {
        self.inner.word_tags(words)
    }
}

/// A language of [`PosTagger`]: one spaCy model each.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PosLanguage {
    /// Brazilian Portuguese (`pt-BR`): `pt_core_news_sm` 3.8.0.
    Portuguese,
    /// Spanish (`es`): `es_core_news_sm` 3.8.0.
    Spanish,
}

impl PosLanguage {
    /// The language of the narration tag `tag` (`"pt-BR"` or `"es"`), if it has a tagger.
    pub fn from_tag(tag: &str) -> Option<PosLanguage> {
        match tag {
            "pt-BR" => Some(PosLanguage::Portuguese),
            "es" => Some(PosLanguage::Spanish),
            _ => None,
        }
    }

    /// The short name of the language in the names of its files: `pt` (`tagger_pt.bin`) or `es`.
    pub fn code(self) -> &'static str {
        match self {
            PosLanguage::Portuguese => "pt",
            PosLanguage::Spanish => "es",
        }
    }
}

/// spaCy's tokenizer and part-of-speech tagger of one language, with no G2P: the tagger of
/// `pt_core_news_sm` 3.8.0 for Brazilian Portuguese or of `es_core_news_sm` 3.8.0 for Spanish.
/// Its tags are the 17 UD UPOS tags and `SPACE`.
pub struct PosTagger {
    tokenizer: tokenizer::Tokenizer,
    tagger: tagger::Tagger,
    scratch: std::cell::RefCell<tagger::TaggerScratch>,
}

/// One token of [`PosTagger::tag`]: spaCy's token and its tag.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tagged {
    /// The token, as spaCy's tokenizer gives it.
    pub token: tokenizer::Token,
    /// The tag of the token: its UD part of speech (`VERB`).
    pub tag: &'static str,
    /// The label of the token, with its features (`Mood=Ind|...|POS=VERB|...|VerbForm=Fin`).
    pub label: &'static str,
}

impl PosTagger {
    /// The tagger from its prebuilt tokenizer table (`spacy_<code>.bin` of `build.rs`), its
    /// weights (`tagger_<code>.bin`), its labels file (`labels_<code>.txt`) and the prebuilt
    /// `symbols.bin`. Each slice borrows the caller's memory for the life of the tagger.
    pub fn from_static_parts(
        spacy: &'static [u8],
        weights: &'static [u8],
        labels: &'static str,
        symbols: &'static [u8],
    ) -> Result<PosTagger, String> {
        let tagger = tagger::Tagger::from_static_symbols(weights, symbols, labels)?;
        let scratch = tagger::TaggerScratch::with_limits(&tagger, 1, MAX_TOKENS);
        Ok(PosTagger {
            tokenizer: tokenizer::Tokenizer::from_bin(spacy)?,
            tagger,
            scratch: std::cell::RefCell::new(scratch),
        })
    }

    /// The tagger of `language` with the data of this crate (`data/`). The engine (wasm32) gets
    /// the data from the host with [`PosTagger::from_static_parts`].
    #[cfg(not(target_arch = "wasm32"))]
    pub fn of(language: PosLanguage) -> Result<PosTagger, String> {
        let symbols = include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin"));
        match language {
            PosLanguage::Portuguese => Self::from_static_parts(
                include_bytes!(concat!(env!("OUT_DIR"), "/spacy_pt.bin")),
                include_bytes!("../data/tagger_pt.bin"),
                include_str!("../data/labels_pt.txt"),
                symbols,
            ),
            PosLanguage::Spanish => Self::from_static_parts(
                include_bytes!(concat!(env!("OUT_DIR"), "/spacy_es.bin")),
                include_bytes!("../data/tagger_es.bin"),
                include_str!("../data/labels_es.txt"),
                symbols,
            ),
        }
    }

    /// The tokens of `text` and the tag of each. A text of more than [`MAX_TOKENS`] tokens is an
    /// error.
    pub fn tag(&self, text: &str) -> Result<Vec<Tagged>, Error> {
        let tokens = self.tokenizer.tokenize(text);
        if tokens.len() > MAX_TOKENS {
            let n = tokens.len();
            return Err(Error(format!("the text has {n} tokens; the limit is {MAX_TOKENS}")));
        }
        let inputs: Vec<tagger::TagInput> = tokens
            .iter()
            .map(|t| tagger::TagInput { text: &t.text, norm: &t.norm, whitespace: t.whitespace })
            .collect();
        let tags = {
            let mut scratch = self.scratch.borrow_mut();
            self.tagger.tag(&inputs, &mut scratch).to_vec()
        };
        Ok(tokens
            .into_iter()
            .zip(tags)
            .map(|(token, label)| Tagged { token, tag: tagger::tag_of(label), label })
            .collect())
    }
}
