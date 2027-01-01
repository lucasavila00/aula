//! What differs from one language to another. It has data only.

use crate::Language;
use crate::numbers::Gender;
use crate::short::Short;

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
    /// `and/or`, and its words.
    pub(crate) joined: (&'static str, &'static str),
    /// The short forms that are an error with and without their point, and those that are an error only with it (`short.rs`).
    pub(crate) short: &'static [Short],
    pub(crate) pointed: &'static [Short],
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
    /// `bps` of an interest rate.
    pub(crate) basis_points: [&'static str; 2],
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

/// The full words of a short form, and the word that has the same letters.
pub(crate) struct Full {
    pub(crate) words: Vec<String>,
    pub(crate) word: Option<String>,
}

impl Facts {
    /// The full words of `text`, when it is a short form: each word that the author can mean.
    pub(crate) fn full(&self, text: &str) -> Option<Full> {
        let letters = text.strip_suffix('.').unwrap_or(text);
        // The two cases of the first letter are one form.
        let is_same = |one: &str, other: &str| {
            let (mut one, mut other) = (one.chars(), other.chars());
            one.next().map(|c| c.to_lowercase().to_string())
                == other.next().map(|c| c.to_lowercase().to_string())
                && one.as_str() == other.as_str()
        };
        let find = |list: &[Short]| {
            let of = |(ways, _): &&Short| ways.split(',').any(|way| is_same(way, letters));
            list.iter().find(of).map(|(_, full)| *full)
        };
        let pointed = || find(self.pointed).filter(|_| text.ends_with('.'));
        let (full, is_word) = find(self.short)
            .map(|full| (full, false))
            .or_else(|| pointed().map(|full| (full, true)))?;
        let (same, words): (Vec<_>, Vec<_>) =
            full.split('|').partition(|word| is_same(word, letters));
        // "Mrs" is the full word of `Mrs.`.
        if words.is_empty() {
            return Some(Full { words: same.into_iter().map(str::to_owned).collect(), word: None });
        }
        let word = (is_word || !same.is_empty()).then(|| letters.to_owned());
        Some(Full { words: words.into_iter().map(str::to_owned).collect(), word })
    }
}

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
