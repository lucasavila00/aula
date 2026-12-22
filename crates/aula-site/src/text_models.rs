//! The files of the model that reads the text of each language, and its license files, each on
//! aula's host (`aula-cdn`). No package has them, and the engine loads those of a language on its
//! first text of it.
//!
//! - English: the neural G2P of aula-voice (CC BY-SA 4.0).
//! - Brazilian Portuguese and Spanish: the part-of-speech tagger of spaCy's `pt_core_news_sm` 3.8.0
//!   (CC BY-SA 4.0) and `es_core_news_sm` 3.8.0 (GPL-3.0), its weights and its labels, written by
//!   `crates/aula-voice-g2p/tools/export_tagger.py`.

use crate::PinnedFile;
use crate::catalog::{NarrationLanguage, Pin};
use aula_cdn::hosted;

/// The license text of CC BY-SA 4.0. The host has it one time, for each model with this license.
const CC_BY_SA_4: Pin = hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00");

/// English: the model, its license and its notice.
const EN: &[Pin] = &[
    hosted("3cb79481c488f1ad839a5f495d3f429fa3fbb8bd9dd5867fe413fdb4112ffe3e"),
    CC_BY_SA_4,
    hosted("ac8e5bb5cf4b9a2636473fa22ec8cd07024aecb4010da0168289c77dbb4edef5"),
];

/// Brazilian Portuguese: the weights, the labels, the license, its sources and the notice.
const PT_BR: &[Pin] = &[
    hosted("b98f34ac3628d66a9079f7c01032907b4b3f4690fa12bbb70d60f87f67299528"),
    hosted("7dcbb1d034ec9782c9d8bbb387ed7cd43134cb8457e774410ba0cd6fbf45ed30"),
    CC_BY_SA_4,
    hosted("82336ba25d09650b7eace42bf0da2ee7376f61f2e6470fc5a0abb9b41e14e801"),
    hosted("7014b5fb5ed8111a0b09568e7c38e5f40706f282ffda0652bc0896b760437cf4"),
];

/// Spanish: the weights, the labels, the license, its sources and the notice.
const ES: &[Pin] = &[
    hosted("e43c710f344157bfff6da8c76a591e2c8c11547aceed4c4ffe3e6f1cc42f7e8d"),
    hosted("23e67ee32899251fdc396115ce7395639f34277a8023fd5d251a94942522ecff"),
    hosted("3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986"),
    hosted("76fa6447b65f26c23091a1a33090078107eac51c880638e1b924dc2af0c62d2b"),
    hosted("f33820a1e60008b515225650b7d956159a05da71fc9124aed053ac916fa7720b"),
];

/// The files of the text model of `language`: those that the engine reads, then the license files.
pub fn text_model(language: NarrationLanguage) -> Vec<PinnedFile> {
    let pins = match language {
        NarrationLanguage::En => EN,
        NarrationLanguage::PtBr => PT_BR,
        NarrationLanguage::Es => ES,
    };
    pins.iter().map(crate::catalog::pinned_file).collect()
}

/// The files of the text model of each language, in the order of the catalog.
pub fn text_models() -> Vec<(NarrationLanguage, Vec<PinnedFile>)> {
    crate::catalog::languages().iter().map(|one| (one.language, text_model(one.language))).collect()
}
