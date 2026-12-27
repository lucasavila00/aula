//! The one registry of the narration languages and of the voices of aula: the default voice of each language, and
//! the facts and the files of each voice. The rules that read it are in [`crate::catalog`].

use aula_cdn::hosted;

use aula_contract::Gender;

use crate::catalog::{Language, NarrationLanguage, Voice};

/// The narration languages, in the order of [`NarrationLanguage`].
pub(crate) const LANGUAGES: [Language; 3] = [
    Language { language: NarrationLanguage::En, subtitle: "eng", default_voice: "aula/george" },
    Language { language: NarrationLanguage::PtBr, subtitle: "por", default_voice: "aula/dora-pt" },
    Language { language: NarrationLanguage::Es, subtitle: "spa", default_voice: "aula/dora-es" },
];

/// The voices of aula, by id `aula/<speaker>`: one for each language, named after the speaker it learns from, with its
/// weight file. An id never changes. The license of each is the license of its model.
pub(crate) const VOICES: [Voice; 3] = [
    Voice {
        id: "aula/george",
        locale: "en-GB",
        name: "George",
        gender: Gender::Male,
        description: "aula's own voice.",
        license: "Apache-2.0",
        files: &[hosted("473addc5bd1a0e558156e031e5a4daf22afc6c788ac5fd5f610400319703cf58")],
        version: "11",
    },
    Voice {
        id: "aula/dora-pt",
        locale: "pt-BR",
        name: "Dora",
        gender: Gender::Female,
        description: "aula's own voice.",
        license: "Apache-2.0",
        files: &[hosted("cc929f360f6b9c4bba035b898bec6872171b1817f4262655ac2576c14170b795")],
        version: "8",
    },
    Voice {
        id: "aula/dora-es",
        locale: "es-419",
        name: "Dora",
        gender: Gender::Female,
        description: "aula's own voice.",
        license: "Apache-2.0",
        files: &[hosted("476f560d664e09f99ed61e7922a90bb054a6f19a6362dbbb08458af7e5ce83c5")],
        version: "8",
    },
];
