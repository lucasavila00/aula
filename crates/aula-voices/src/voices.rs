//! The table of the narration languages and of the voices of aula: the default voice of each language, and
//! the facts and the files of each voice. The rules that read it are in `lib.rs`.

use aula_cdn::hosted;

use aula_contract::{Gender, NarrationLanguage};

use crate::{Language, Voice};

/// The narration languages, in the order of [`NarrationLanguage`].
pub(crate) const LANGUAGES: [Language; 3] = [
    Language { language: NarrationLanguage::En, subtitle: "eng", default_voice: "aula/george" },
    Language { language: NarrationLanguage::PtBr, subtitle: "por", default_voice: "aula/dora-pt" },
    Language { language: NarrationLanguage::Es, subtitle: "spa", default_voice: "aula/jorge" },
];

/// The voices of aula, by id `aula/<speaker>`: one for each language, with its weight file. George and Jorge learn from
/// one speaker. An id never changes. The license of each is the license of its model.
pub(crate) const VOICES: [Voice; 3] = [
    Voice {
        id: "aula/george",
        locale: "en-GB",
        name: "George",
        gender: Gender::Male,
        description: "aula's own voice.",
        files: &[hosted("dba57529541491dcc4cf4f4a1d143d651084ddd575671821f0a59dcd1fa920c3")],
        version: "0.0.22-george",
    },
    Voice {
        id: "aula/dora-pt",
        locale: "pt-BR",
        name: "Dora",
        gender: Gender::Female,
        description: "aula's own voice.",
        files: &[hosted("cc929f360f6b9c4bba035b898bec6872171b1817f4262655ac2576c14170b795")],
        version: "0.0.4-pt-br",
    },
    Voice {
        id: "aula/jorge",
        locale: "es-419",
        name: "Jorge",
        gender: Gender::Male,
        description: "aula's own voice.",
        files: &[hosted("269a4f430fe5b84420c2c61828bc2443229ef196ed6727d2e369d4595627360a")],
        version: "0.0.1-jorge",
    },
];
