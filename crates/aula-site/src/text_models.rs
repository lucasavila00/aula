//! The files of the model that reads the text of a language, and its license files, each on aula's
//! host (`aula-cdn`). No package has them, and the engine loads them on its first text of the
//! language. Each language has one: the neural G2P of aula-voice (CC BY-SA 4.0).

use crate::catalog::{NarrationLanguage, Pin};
use aula_cdn::hosted;
use aula_contract::PinnedFile;

/// English: the model, its license and its notice.
const EN: &[Pin] = &[
    hosted("c61bcbd4a57c0755b5ac417d077861b0b0783667a8513d4dda991e84f3d00274"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("e5d05fdf9fccd2272eac0b6cd973bb68e2de7544a9586db7c31707e106505e90"),
];

/// Portuguese: the model, its license and its notice.
const PT: &[Pin] = &[
    hosted("bbc39188429e8120ff17ae27880399ec151eb16e8aa6055b714615c259942bf3"),
    hosted("3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00"),
    hosted("db834ef8527e59c3d5e92f6c7214832af372738f9f2e00946ed64b1910e26750"),
];

/// Spanish: the model, its license and its notice.
const ES: &[Pin] = &[
    hosted("0f2823065690b5a4dc7780468cd2215154a4ce4dc1ef393a3bee88029aee7516"),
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
