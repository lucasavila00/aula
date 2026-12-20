//! The files of the part-of-speech taggers: the weights and the labels of spaCy's
//! `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0), written by
//! `crates/aula-voice-g2p/tools/export_tagger.py`, and their license files, each on aula's host
//! (`aula-cdn`). The engine loads the files of a language on its first tags of it
//! (`getTaggerMemoized`); no package has them.

use crate::PinnedFile;
use crate::catalog::{NarrationLanguage, Pin};
use aula_cdn::hosted;

/// The pinned files of the tagger of a language: the weights and the labels that the engine reads,
/// and the license files that a site copies with them.
#[derive(Clone, Copy, Debug)]
pub struct Tagger {
    /// The weights of the model.
    pub weights: Pin,
    /// The labels of the model.
    pub labels: Pin,
    /// The license of the model.
    pub license: Pin,
    /// The sources of the license.
    pub sources: Pin,
    /// The notice of the model.
    pub notice: Pin,
}

impl Tagger {
    /// Every file of the tagger, in the order: weights, labels, license, sources, notice.
    pub fn files(&self) -> Vec<PinnedFile> {
        [self.weights, self.labels, self.license, self.sources, self.notice]
            .into_iter()
            .map(|pin| crate::catalog::pinned_file(&pin))
            .collect()
    }
}

/// The tagger of Brazilian Portuguese.
const PT_BR: Tagger = Tagger {
    weights: hosted("b98f34ac3628d66a9079f7c01032907b4b3f4690fa12bbb70d60f87f67299528"),
    labels: hosted("7dcbb1d034ec9782c9d8bbb387ed7cd43134cb8457e774410ba0cd6fbf45ed30"),
    license: hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    sources: hosted("82336ba25d09650b7eace42bf0da2ee7376f61f2e6470fc5a0abb9b41e14e801"),
    notice: hosted("7014b5fb5ed8111a0b09568e7c38e5f40706f282ffda0652bc0896b760437cf4"),
};

/// The tagger of Spanish.
const ES: Tagger = Tagger {
    weights: hosted("e43c710f344157bfff6da8c76a591e2c8c11547aceed4c4ffe3e6f1cc42f7e8d"),
    labels: hosted("23e67ee32899251fdc396115ce7395639f34277a8023fd5d251a94942522ecff"),
    license: hosted("3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986"),
    sources: hosted("76fa6447b65f26c23091a1a33090078107eac51c880638e1b924dc2af0c62d2b"),
    notice: hosted("f33820a1e60008b515225650b7d956159a05da71fc9124aed053ac916fa7720b"),
};

/// The tagger of `language`, if the language has one: Brazilian Portuguese and Spanish do, English
/// reads its tagger from the G2P data of the engine.
pub fn tagger(language: NarrationLanguage) -> Option<&'static Tagger> {
    match language {
        NarrationLanguage::En => None,
        NarrationLanguage::PtBr => Some(&PT_BR),
        NarrationLanguage::Es => Some(&ES),
    }
}

/// The taggers, in the order of the languages: pt-BR, then es.
pub fn taggers() -> Vec<(NarrationLanguage, &'static Tagger)> {
    vec![(NarrationLanguage::PtBr, &PT_BR), (NarrationLanguage::Es, &ES)]
}
