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
    /// The abbreviations that need a word after them: their point never ends a sentence.
    pub(crate) abbreviations: &'static [(&'static str, &'static str)],
    /// The abbreviations that can be the last word of a sentence: `Inc.`
    pub(crate) last_abbreviations: &'static [(&'static str, &'static str)],
    /// The titles that are read only before a name: `Gen. Grant`.
    pub(crate) titles: &'static [(&'static str, &'static str)],
    /// A short word that is read only before a number: `p. 5`.
    pub(crate) labels: &'static [(&'static str, &'static str)],
    /// The nouns after which each Roman number is a number: "Chapter V".
    pub(crate) numbered: &'static str,
    /// The nouns after which one letter can also be a letter: "Class C".
    pub(crate) lettered: &'static str,
    /// The signs between two terms, in the order of [`SIGNS`].
    pub(crate) between: [&'static str; 13],
    /// The signs before a number, in the order of [`SIGNS_BEFORE`].
    pub(crate) before: [&'static str; 10],
    /// The functions of mathematics.
    pub(crate) functions: &'static [(&'static str, &'static str)],
    pub(crate) prefixes_of_year: &'static str,
    pub(crate) and: &'static str,
    pub(crate) to: &'static str,
    pub(crate) per: &'static str,
    pub(crate) of: &'static str,
    pub(crate) over: &'static str,
    pub(crate) dot: &'static str,
    pub(crate) point: &'static str,
    pub(crate) version: &'static str,
    pub(crate) root: &'static str,
    /// "squared", "cubed" and "to the power of".
    pub(crate) powers: [&'static str; 3],
    /// "square" and "cubic", of an area and a volume.
    pub(crate) areas: [&'static str; 2],
    pub(crate) times: [&'static str; 2],
    /// The words that are no noun: articles, prepositions, pronouns, short verbs and adverbs.
    pub(crate) function_words: &'static str,
    /// The words that start a sentence, and that are no usual surname. A letter or a short word with its point ends the
    /// sentence before one of them. A word that is not here gives an error more, never a wrong cut.
    pub(crate) starters: &'static str,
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

/// The signs between two terms.
pub(crate) const SIGNS: [char; 13] =
    ['=', '≠', '<', '>', '≤', '≥', '≈', '+', '−', '×', '÷', '±', '·'];
/// The signs before a number.
pub(crate) const SIGNS_BEFORE: [char; 10] = ['<', '≤', '>', '≥', '≈', '~', '±', '+', '−', '-'];

/// The Greek letters and infinity, in the order of [`Language`].
pub(crate) const GREEK: [(&str, [&str; 3]); 25] = [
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
    ("ωΩΩ", ["omega", "ômega", "omega"]),
    ("∞", ["infinity", "infinito", "infinito"]),
    ("∅", ["the empty set", "conjunto vazio", "conjunto vacío"]),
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
        find(self.abbreviations, text).or_else(|| find(self.last_abbreviations, text))
    }

    /// The words of the sign `sign` between two terms.
    pub(crate) fn sign(&self, sign: char) -> &'static str {
        SIGNS.iter().position(|one| *one == sign).map_or(self.between[8], |at| self.between[at])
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
