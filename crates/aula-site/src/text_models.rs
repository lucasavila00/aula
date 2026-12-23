//! The files of the model that reads the text of a language, and its license files, each on aula's
//! host (`aula-cdn`). No package has them, and the engine loads them on its first text of the
//! language. Only English has one: the neural G2P of aula-voice (CC BY-SA 4.0).

use crate::PinnedFile;
use crate::catalog::{NarrationLanguage, Pin};
use aula_cdn::hosted;

/// English: the model, its license and its notice.
const EN: &[Pin] = &[
    hosted("ddd998afd50b5bcf6df88e2e5560472033f1d0590009e1fff990a22809e1c2b6"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("ac8e5bb5cf4b9a2636473fa22ec8cd07024aecb4010da0168289c77dbb4edef5"),
];

/// The files of the text model of `language`: those that the engine reads, then the license files.
pub fn text_model(language: NarrationLanguage) -> Vec<PinnedFile> {
    let pins = match language {
        NarrationLanguage::En => EN,
        NarrationLanguage::PtBr | NarrationLanguage::Es => &[],
    };
    pins.iter().map(crate::catalog::pinned_file).collect()
}

/// The files of each text model.
pub fn text_models() -> Vec<(NarrationLanguage, Vec<PinnedFile>)> {
    vec![(NarrationLanguage::En, text_model(NarrationLanguage::En))]
}
