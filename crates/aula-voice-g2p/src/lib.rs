//! The front ends of the narrator: text to phonemes.
//!
//! - `neural`: the neural G2P of aula-voice for English. One pass of a small transformer gives the
//!   phonemes, with no dictionary, no tagger and no eSpeak NG. The model is a file of the asset host.
//! - `espeak`: misaki's `EspeakG2P` for Brazilian Portuguese and Spanish, over eSpeak NG.
//! - `spoken`: numbers, amounts, dates and symbols as words, for each language.
//! - `PosTagger`: spaCy's tokenizer and tagger of Brazilian Portuguese (`pt_core_news_sm`) and of
//!   Spanish (`es_core_news_sm`), for the line breaks of the captions.
//!
//! It is a separate crate because the front end of the narrator is a different job from the
//! model: it has its own references (aula-voice, misaki and spaCy) and its own parity tests. eSpeak
//! NG is not in this crate. The caller gives it, so this crate stays plain Rust, and eSpeak NG stays
//! a separate component.

pub mod espeak;
pub mod neural;
pub mod numbers;
pub mod pyunicode;
pub mod spoken;
pub mod tagger;
pub mod tokenizer;

pub use espeak::Espeak;

/// A text that the tagger cannot read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub String);

/// The most tagger tokens in one text: the work space of the tagger, sized once at load. A
/// longer text is an error.
const MAX_TOKENS: usize = tagger::SCRATCH_TOKENS;

/// A language of [`PosTagger`]: one spaCy model each.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PosLanguage {
    /// Brazilian Portuguese (`pt-BR`): `pt_core_news_sm` 3.8.0.
    Portuguese,
    /// Spanish (`es`): `es_core_news_sm` 3.8.0.
    Spanish,
}

impl PosLanguage {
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
    #[cfg(all(not(target_arch = "wasm32"), any(test, feature = "test-support")))]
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
