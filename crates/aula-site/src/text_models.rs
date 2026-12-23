//! The files of the model that reads the text of a language, and its license files, each on aula's
//! host (`aula-cdn`). No package has them, and the engine loads them on its first text of the
//! language. Each language has one: the neural G2P of aula-voice (CC BY-SA 4.0).

use crate::PinnedFile;
use crate::catalog::{NarrationLanguage, Pin};
use aula_cdn::hosted;

/// English: the model, its license and its notice.
const EN: &[Pin] = &[
    hosted("1940c001cf269ae23975c0119678052ae1b4756df56234fa339fc6fc23a005f1"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("ac8e5bb5cf4b9a2636473fa22ec8cd07024aecb4010da0168289c77dbb4edef5"),
];

/// Portuguese: the model, its license and its notice.
const PT: &[Pin] = &[
    hosted("2fe56f65ca5aa9f6182c5598453eaa1ac9a0584eaabad3d6515c733de42d1c01"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("db834ef8527e59c3d5e92f6c7214832af372738f9f2e00946ed64b1910e26750"),
];

/// Spanish: the model, its license and its notice.
const ES: &[Pin] = &[
    hosted("ce375b1c424ab8ee14dae705b1edf5eca72fc2c0613f574f072f87466cd1376b"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("fad8cc8349ae8029723d93136acc55f1d24472e2f013fc8d2ccdc365c6350a1e"),
];

/// The files of the text model of `language`: those that the engine reads, then the license files.
pub fn text_model(language: NarrationLanguage) -> Vec<PinnedFile> {
    let pins = match language {
        NarrationLanguage::En => EN,
        NarrationLanguage::PtBr => PT,
        NarrationLanguage::Es => ES,
    };
    pins.iter().map(crate::catalog::pinned_file).collect()
}

/// The files of each text model.
pub fn text_models() -> Vec<(NarrationLanguage, Vec<PinnedFile>)> {
    let languages = [NarrationLanguage::En, NarrationLanguage::PtBr, NarrationLanguage::Es];
    languages.map(|language| (language, text_model(language))).into()
}
