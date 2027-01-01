//! What differs from one language to another. It has data only.

use crate::Language;
use crate::numbers::Gender;

/// The facts of one language. A list of words is one text with spaces.
pub(crate) struct Facts {
    pub(crate) language: Language,
    /// The patterns of a whole number and of a number, for the table of forms.
    pub(crate) whole: &'static str,
    pub(crate) number: &'static str,
    pub(crate) money: &'static [Money],
    /// `million`, `mi`, and what a person says.
    pub(crate) scales: &'static [(&'static str, &'static str)],
    pub(crate) months: [&'static str; 12],
    pub(crate) short_months: &'static str,
    /// The abbreviations with no point: `Mr`.
    pub(crate) abbreviations: &'static [(&'static str, &'static str)],
    /// The short words with a point, and what the author writes in their place: `Inc.`. Each one is refused. A short word that
    /// is also a word or a letter of the language is not here: `No.`, `art.` and `p.` at the end of a sentence are that word.
    pub(crate) short_words: &'static [(&'static str, &'static str)],
    /// A sign that is read only before a number: `§ 5`.
    pub(crate) labels: &'static [(&'static str, &'static str)],
    /// The nouns after which each Roman number is a number: "Chapter V".
    pub(crate) numbered: &'static str,
    /// The nouns after which one letter can also be a letter: "Class C".
    pub(crate) lettered: &'static str,
    /// The signs before a number, in the order of [`SIGNS_BEFORE`].
    pub(crate) before: [&'static str; 10],
    pub(crate) prefixes_of_year: &'static str,
    pub(crate) and: &'static str,
    pub(crate) to: &'static str,
    pub(crate) per: &'static str,
    pub(crate) of: &'static str,
    pub(crate) dot: &'static str,
    pub(crate) point: &'static str,
    pub(crate) version: &'static str,
    /// "squared" and "cubed", of a second.
    pub(crate) powers: [&'static str; 2],
    /// "square" and "cubic", of an area and a volume.
    pub(crate) areas: [&'static str; 2],
    pub(crate) times: [&'static str; 2],
    /// The words that are no noun: articles, prepositions, pronouns, short verbs and adverbs.
    pub(crate) function_words: &'static str,
    /// The plural nouns of English with no "-s".
    pub(crate) plurals: &'static str,
    pub(crate) gender: GenderFacts,
}

/// What decides the gender of a number. English has none.
#[derive(Default)]
pub(crate) struct GenderFacts {
    /// The nouns that a number names: "página 21".
    pub(crate) named: &'static str,
    /// The words before a noun that have its gender: "as", "outras".
    pub(crate) feminine: &'static str,
    pub(crate) masculine: &'static str,
    /// The adjectives that come before a noun.
    pub(crate) adjectives: &'static str,
    /// The words before a year.
    pub(crate) before_year: &'static str,
    /// The words before "de" that count: "um total de 1500" is no year.
    pub(crate) counts: &'static str,
    /// The feminine nouns with "un": "un aula".
    pub(crate) stressed: &'static str,
    /// The nouns that `tools/nouns.py` writes, and the genders of the endings.
    pub(crate) nouns: &'static str,
    pub(crate) endings: [(&'static str, Option<Gender>); 3],
}

/// A currency.
pub(crate) struct Money {
    pub(crate) sign: &'static str,
    pub(crate) one: &'static str,
    pub(crate) many: &'static str,
    pub(crate) cent: &'static str,
    pub(crate) cents: &'static str,
    pub(crate) gender: Gender,
}

/// The signs of mathematics. Between two words, each one is refused.
pub(crate) const SIGNS: [char; 13] =
    ['=', '≠', '<', '>', '≤', '≥', '≈', '+', '−', '×', '÷', '±', '·'];
/// The signs before a number.
pub(crate) const SIGNS_BEFORE: [char; 10] = ['<', '≤', '>', '≥', '≈', '~', '±', '+', '−', '-'];

/// The Greek letters, in the order of [`Language`]. `Ω` is not here: it is also the ohm.
pub(crate) const GREEK: [(&str, [&str; 3]); 23] = [
    ("αΑ", ["alpha", "alfa", "alfa"]),
    ("βΒ", ["beta", "beta", "beta"]),
    ("γΓ", ["gamma", "gama", "gamma"]),
    ("δΔ", ["delta", "delta", "delta"]),
    ("εΕ", ["epsilon", "épsilon", "épsilon"]),
    ("ζΖ", ["zeta", "zeta", "zeta"]),
    ("ηΗ", ["eta", "eta", "eta"]),
    ("θΘ", ["theta", "teta", "theta"]),
    ("ιΙ", ["iota", "iota", "iota"]),
    ("κΚ", ["kappa", "capa", "kappa"]),
    ("λΛ", ["lambda", "lambda", "lambda"]),
    ("μµΜ", ["mu", "mi", "mi"]),
    ("νΝ", ["nu", "ni", "ni"]),
    ("ξΞ", ["xi", "csi", "xi"]),
    ("πΠ", ["pi", "pi", "pi"]),
    ("ρΡ", ["rho", "rô", "ro"]),
    ("σΣ", ["sigma", "sigma", "sigma"]),
    ("τΤ", ["tau", "tau", "tau"]),
    ("υΥ", ["upsilon", "ípsilon", "ípsilon"]),
    ("φΦ", ["phi", "fi", "fi"]),
    ("χΧ", ["chi", "qui", "ji"]),
    ("ψΨ", ["psi", "psi", "psi"]),
    ("ω", ["omega", "ômega", "omega"]),
];

/// The fraction signs, the same fraction with a slash, and its words.
pub(crate) const FRACTIONS: [(char, &str, [&str; 3]); 10] = [
    ('½', "1/2", ["half", "meio", "medio"]),
    ('⅓', "1/3", ["one third", "um terço", "un tercio"]),
    ('⅔', "2/3", ["two thirds", "dois terços", "dos tercios"]),
    ('¼', "1/4", ["one quarter", "um quarto", "un cuarto"]),
    ('¾', "3/4", ["three quarters", "três quartos", "tres cuartos"]),
    ('⅕', "1/5", ["one fifth", "um quinto", "un quinto"]),
    ('⅛', "1/8", ["one eighth", "um oitavo", "un octavo"]),
    ('⅜', "3/8", ["three eighths", "três oitavos", "tres octavos"]),
    ('⅝', "5/8", ["five eighths", "cinco oitavos", "cinco octavos"]),
    ('⅞', "7/8", ["seven eighths", "sete oitavos", "siete octavos"]),
];

/// True when `word` is one of the words of `list`.
pub(crate) fn has(list: &str, word: &str) -> bool {
    !word.is_empty() && list.split_whitespace().any(|one| one == word)
}

/// What `list` gives for `word`.
pub(crate) fn find(list: &[(&'static str, &'static str)], word: &str) -> Option<&'static str> {
    list.iter().find(|(one, _)| *one == word).map(|(_, said)| *said)
}

impl Facts {
    pub(crate) fn of(language: Language) -> &'static Facts {
        match language {
            Language::English => &crate::en::FACTS,
            Language::Portuguese => &crate::pt::FACTS,
            Language::Spanish => &crate::es::FACTS,
        }
    }

    /// The words of the abbreviation `text`.
    pub(crate) fn abbreviation(&self, text: &str) -> Option<&'static str> {
        find(self.abbreviations, text)
    }

    /// The words of the sign `sign` before a number, with a space. Empty with no sign.
    pub(crate) fn sign_before(&self, sign: &str) -> String {
        let at = SIGNS_BEFORE.iter().position(|one| sign.starts_with(*one));
        at.map_or_else(String::new, |at| format!("{} ", self.before[at]))
    }

    pub(crate) fn greek(&self, letter: char) -> Option<&'static str> {
        let row = GREEK.iter().find(|(letters, _)| letters.contains(letter));
        row.map(|(_, names)| names[self.language as usize])
    }

    pub(crate) fn fraction(&self, sign: &str) -> Option<&'static str> {
        let row = FRACTIONS.iter().find(|(one, slash, _)| sign == *slash || sign.starts_with(*one));
        row.map(|(_, _, words)| words[self.language as usize])
    }
}
