//! The table of the voices of aula: the facts and the weight file of each one. The rules that read it are in `lib.rs`.

use aula_cdn::hosted;

use aula_contract::Gender;

use crate::Voice;

/// The voices of aula, by id `aula/<speaker>`: one for each language, with its weight file. George and Jorge learn from
/// one speaker. An id never changes. The license of each is the license of its model.
pub(crate) const VOICES: [Voice; 3] = [GEORGE, DORA, JORGE];

pub(crate) const GEORGE: Voice = Voice {
    id: "aula/george",
    locale: "en-GB",
    name: "George",
    gender: Gender::Male,
    description: "aula's own voice.",
    weights: hosted("685eabd233fdf0dd166b58a174370159b9d15504d9bb6e8be1b1ec806eab974e"),
    version: "0.0.26-george",
};

pub(crate) const DORA: Voice = Voice {
    id: "aula/dora-pt",
    locale: "pt-BR",
    name: "Dora",
    gender: Gender::Female,
    description: "aula's own voice.",
    weights: hosted("cc929f360f6b9c4bba035b898bec6872171b1817f4262655ac2576c14170b795"),
    version: "0.0.4-pt-br",
};

pub(crate) const JORGE: Voice = Voice {
    id: "aula/jorge",
    locale: "es-419",
    name: "Jorge",
    gender: Gender::Male,
    description: "aula's own voice.",
    weights: hosted("96bf06530c4201138264da0a416ed661f4ae760eb3aa36cd5f77cac25a3b2b13"),
    version: "0.0.4-jorge",
};
