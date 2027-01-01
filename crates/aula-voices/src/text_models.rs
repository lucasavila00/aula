//! The file of the model that reads the text of a language, on aula's host (`aula-cdn`). No package has it, and the engine
//! loads it on its first text of the language. Each language has one: the neural G2P of aula-voice (CC BY-SA 4.0).

use aula_cdn::{Pin, hosted};
use aula_contract::NarrationLanguage;

const EN: Pin = hosted("9738dbbf5da911f95a27006ac19117456fcd00f8173d20240b958bd8df6a0aeb");
const PT: Pin = hosted("bbc39188429e8120ff17ae27880399ec151eb16e8aa6055b714615c259942bf3");
const ES: Pin = hosted("d31f132ecffd1454155e83efdf3f562a4f963afd9fef9db8f794db9c755daa93");

/// The file of the text model of `language`.
pub fn text_model(language: NarrationLanguage) -> Pin {
    match language {
        NarrationLanguage::En => EN,
        NarrationLanguage::PtBr => PT,
        NarrationLanguage::Es => ES,
    }
}
