//! What the step refuses, and what the error says.
//!
//! The list [`REFUSED`] reads nothing: with no row of it, the same texts are refused with a general message.

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{Facts, has};

/// Why a text is not read, and what to write in its place.
#[derive(Clone, Debug)]
pub(crate) struct Why {
    pub(crate) reason: String,
    pub(crate) fix: String,
}

/// The answer of a row of the table that does not read the text.
pub(crate) enum No {
    /// The text is not the form of this row.
    OtherForm,
    Unclear(Why),
}

impl From<Why> for No {
    fn from(why: Why) -> No {
        No::Unclear(why)
    }
}

/// A reason, and what to write in each language. Each text between quotation marks is a form that the step reads.
#[derive(Clone, Copy)]
pub(crate) struct Refusal {
    pub(crate) reason: &'static str,
    pub(crate) fix: [&'static str; 3],
}

impl Refusal {
    pub(crate) fn why(&self, language: Language) -> Why {
        Why { reason: self.reason.to_string(), fix: self.fix[language as usize].to_string() }
    }

    pub(crate) fn refuse<T>(&self, language: Language) -> Result<T, No> {
        Err(No::Unclear(self.why(language)))
    }
}

macro_rules! refusals {
    ($($name:ident: $reason:literal, [$en:literal, $pt:literal, $es:literal];)*) => {
        $(pub(crate) const $name: Refusal = Refusal { reason: $reason, fix: [$en, $pt, $es] };)*
        /// Each reason, for the test of the forms that the messages propose.
        #[cfg(test)]
        pub(crate) const REFUSALS: &[Refusal] = &[$($name),*];
    };
}

refusals! {
    NO_FORM: "it is not a form that aula reads aloud",
        ["write the words that a person says", "write the words that a person says", "write the words that a person says"];
    SLASH: "`/` has more than one meaning: a fraction, a date or a choice",
        [r#"write the words, for example "twenty four hours a day" or "he or she", or a fraction sign such as "½""#,
         r#"write the words, for example "vinte e quatro horas por dia" or "ele ou ela", or a fraction sign such as "½""#,
         r#"write the words, for example "veinticuatro horas al día" or "él o ella", or a fraction sign such as "½""#];
    FRACTION: "`/` between two numbers is a fraction or a date",
        [r#"write "⅓" or "one third" for a fraction, or "5 March" for a date"#,
         r#"write "½ xícara", "meia xícara" or "um terço" for a fraction, or "5 de março" for a date"#,
         r#"write "½ taza", "media taza" or "un tercio" for a fraction, or "5 de marzo" for a date"#];
    HYPHEN: "a hyphen between numbers has more than one meaning: a range, a score, a difference or a code",
        [r#"write "10–20" (an en dash) or "ten to twenty" for a range, or "ten minus twenty" for a difference"#,
         r#"write "10–20" (an en dash) or "dez a vinte" for a range, or "dez menos vinte" for a difference"#,
         r#"write "10–20" (an en dash) or "diez a veinte" for a range, or "diez menos veinte" for a difference"#];
    SPACED_DASH: "a dash or a hyphen between two numbers or letters is a range, a minus or a pause",
        [r#"write "10 − 3" (a minus sign), "3–10" (a range), or a comma for a pause"#,
         r#"write "10 − 3" (a minus sign), "3–10" (a range), or a comma for a pause"#,
         r#"write "10 − 3" (a minus sign), "3–10" (a range), or a comma for a pause"#];
    DOWN: "the second number of a range must be larger than the first one: this can be a score or a vote",
        [r#"write the words, for example "four to nil""#, r#"write the words, for example "quatro a zero""#, r#"write the words, for example "cuatro a cero""#];
    TOUCHING: "letters that touch a number have more than one meaning: a unit, a name or a short word",
        [r#"write a space before a unit ("5 m"), "3×" for times, or the words, for example "five minutes""#,
         r#"write a space before a unit ("5 m"), "3×" for times, or the words, for example "cinco minutos""#,
         r#"write a space before a unit ("5 m"), "3×" for times, or the words, for example "cinco minutos""#];
    CODE: "the number of a name or a code is read as one number or digit by digit",
        [r#"write the words, for example "seven four seven" or "F sixteen""#,
         r#"write the words, for example "sete quatro sete" or "F dezesseis""#,
         r#"write the words, for example "siete cuatro siete" or "F dieciséis""#];
    LONG: "a number of five digits or more with no groups is a number or a code",
        [r#"write its groups ("50,000"), or each digit as a word"#,
         r#"write its groups ("50.000"), or each digit as a word"#,
         r#"write its groups with a space ("50 000"), or each digit as a word"#];
    TOO_LARGE: "a number of more than fifteen digits has no usual words",
        [r#"write "3 million", or a power such as "10²³""#, r#"write "3 milhões", or a power such as "10²³""#, r#"write "3 millones", or a power such as "10²³""#];
    SPACED_NUMBER: "a space can be inside one number or between two",
        [r#"write "10,000", or a comma or a word between two numbers"#, r#"write "10.000", or a comma or a word between two numbers"#,
         r#"write "10 000", or a comma or a word between two numbers"#];
    // Only Spanish refuses it.
    GROUPS: "three digits after a point or a comma are a thousand or a decimal",
        ["", "", r#"write "3000" for a thousand, or "3,14" for a decimal"#];
    ONE_THOUSAND: "a person says only the word of the thousand",
        [r#"write "one thousand""#, r#"write "mil""#, r#"write "mil""#];
    SAINT: "`St` is Saint or Street", [r#"write "Saint" or "Street""#, r#"write "São" or the words of the name"#, r#"write "San" or the words of the name"#];
    DOCTOR: "`Dr` is Doctor or Drive", [r#"write "Doctor" or "Drive""#, r#"write "doutor""#, r#"write "doctor""#];
    NO: "it is the word \"no\" or \"number\"", [r#"write "No. 5" or "number five""#, r#"write "nº 5""#, r#"write "n.º 5""#];
    BY: "a cross between two numbers is \"times\" or \"by\"",
        [r#"write "3 × 4 = 12" for a product, or "three by four" for a size"#,
         r#"write "3 × 4 = 12" for a product, or "três por quatro" for a size"#,
         r#"write "3 × 4 = 12" for a product, or "tres por cuatro" for a size"#];
    LETTER_X: "the letter `x` between two numbers is \"times\" or \"by\"",
        [r#"write "3 × 4 = 12" for a product, or "three by four" for a size"#,
         r#"write "3 × 4 = 12" for a product, or "três por quatro" for a size"#,
         r#"write "3 × 4 = 12" for a product, or "tres por cuatro" for a size"#];
    MIDDLE_SIGN: "the sign can belong to each of the two numbers",
        [r#"write a comma or a word between them, for example "in 2020 it was $20""#,
         r#"write a comma or a word between them, for example "em 2020 custou US$ 20""#,
         r#"write a comma or a word between them, for example "en 2020 costó US$ 20""#];
    COLON: "a colon between numbers is a ratio, a score, a verse or a time",
        [r#"write a time as "9:30 am" or "nine thirty", and another meaning in words, for example "three to two""#,
         r#"write a time as "9h30" or "nove e meia", and another meaning in words, for example "três para dois""#,
         r#"write a time as "9h30", "9:30 a.m." or "nueve y media", and another meaning in words, for example "tres a dos""#];
    UNIT_LETTER: "it is a unit, or a letter or a word",
        [r#"write the word of the unit, for example "5 amps", "16 kelvin" or "5 bars""#,
         r#"write the word of the unit, for example "5 amperes", "16 kelvins" or "5 bars""#,
         r#"write the word of the unit, for example "5 amperios", "16 kelvins" or "5 bares""#];
    DOLLAR: "`$` is the sign of more than one currency",
        [r#"write "US$ 20""#, r#"write "US$ 20", "R$ 20" or "20 pesos""#, r#"write "US$ 20" or "20 pesos""#];
    TWICE: "the money is written twice, as a sign and as a word",
        [r#"write "$5 million""#, r#"write "R$ 500 mil""#, r#"write "US$ 500 mil""#];
    TIME_DECIMAL: "it is a time or a decimal", [r#"write "2:30 pm""#, r#"write "14h30" or "14,5 h""#, r#"write "14h30" or "14,5 h""#];
    SIDE: "numbers side by side are a telephone number, a list or one number",
        [r#"write each digit as a word, or a comma between two numbers"#, r#"write each digit as a word, or a comma between two numbers"#,
         r#"write each digit as a word, or a comma between two numbers"#];
    SHORT_MONTH: "the short form of a month is read in more than one way",
        [r#"write the full word, for example "5 November""#, r#"write the full word, for example "5 de novembro""#, r#"write the full word, for example "5 de noviembre""#];
    SHORT_DAY: "the short form of a day is also a word",
        [r#"write the full word, for example "Friday""#, r#"write "sexta-feira""#, r#"write "viernes""#];
    FACTORIAL: "`!` is a factorial or a loud end",
        [r#"write "five factorial", or a full stop"#, r#"write "fatorial de cinco", or a full stop"#, r#"write "factorial de cinco", or a full stop"#];
    INCHES: "the mark after the number is inches, minutes or a quotation mark",
        [r#"write the word, for example "twelve inches""#, r#"write the word, for example "doze polegadas""#, r#"write the word, for example "doce pulgadas""#];
    ROMAN: "a Roman number after a name is \"the third\" or \"three\"",
        [r#"write the words, for example "Napoleon the Third" or "Rocky two""#,
         r#"write the words, for example "Napoleão terceiro" or "Pio doze""#,
         r#"write the words, for example "Napoleón tercero" or "Alfonso trece""#];
    ROMAN_LETTER: "it is a Roman number or a letter",
        [r#"write the number, for example "Class 10", or the word "letter" before a letter"#,
         r#"write the number, for example "Classe 10", or the word "letra" before a letter"#,
         r#"write the number, for example "Clase 10", or the word "letra" before a letter"#];
    EN_DASH: "an en dash between words is \"to\", \"and\" or \"against\"",
        [r#"write the word, for example "Monday to Friday""#, r#"write the word, for example "de segunda a sexta""#, r#"write the word, for example "de lunes a viernes""#];
    IMPOSSIBLE: "this date or time does not exist",
        [r#"write a correct one, for example "2 May 2020""#, r#"write a correct one, for example "2 de maio de 2020""#, r#"write a correct one, for example "2 de mayo de 2020""#];
    ENDING: "the ending is not the one of this number",
        [r#"write "21st", "22nd", "23rd" or "24th""#, r#"write "1º" or "1ª""#, r#"write "1.º" or "1.ª""#];
    US_DATE: "it is the day or the month first",
        [r#"write the month as a word, for example "2 May 2020""#, r#"write the month as a word, for example "2 de maio de 2020""#, r#"write the month as a word, for example "2 de mayo de 2020""#];
    VERSION_DATE: "it is a date or a version",
        [r#"write the month as a word, for example "19 December 1986", or "v19.12.86""#,
         r#"write the month as a word, for example "19 de dezembro de 1986", or "v19.12.86""#,
         r#"write the month as a word, for example "19 de diciembre de 1986", or "v19.12.86""#];
    SHORT_YEAR: "a year of two digits has more than one century",
        [r#"write the four digits, for example "2009""#, r#"write the four digits, for example "Lei nº 57/2009""#, r#"write the four digits, for example "Ley 57/2009""#];
    HALF_NOUN: "the noun goes between the number and the fraction",
        [r#"write the words"#, r#"write the words, for example "uma xícara e meia""#, r#"write the words, for example "una taza y media""#];
    HALF: "the fraction needs the gender of its noun, and aula does not know it",
        [r#"write the words"#, r#"write the words, for example "meia xícara" or "meio quilo""#, r#"write the words, for example "media taza" or "medio kilo""#];
    HALF_UNIT: "a fraction before the sign of a unit is said in more than one way",
        [r#"write the words, for example "half a kilometre", or "0.5 km""#, r#"write the words, for example "meio quilômetro", or "0,5 km""#, r#"write the words, for example "medio kilómetro", or "0,5 km""#];
    NOT_MATHS: "a sign of mathematics joins parts that are no terms",
        [r#"write the words, or spaces around the sign, for example "x = 5""#, r#"write the words, or spaces around the sign, for example "x = 5""#, r#"write the words, or spaces around the sign, for example "x = 5""#];
    BOND: "the sign between chemical symbols is a bond or a minus", [r#"write the words"#, r#"write the words"#, r#"write the words"#];
    SIGN_WORDS: "a sign between words is a comparison, a step or a tag",
        [r#"write the words, for example "less than""#, r#"write the words, for example "menor que""#, r#"write the words, for example "menor que""#];
    UNSPOKEN_HYPHEN: "a hyphen between spaces is a pause or a minus", [r#"write "—" for a pause"#, r#"write "—" for a pause"#, r#"write "—" for a pause"#];
    YEAR_QUANTITY: "it is a year or a quantity",
        [r#"write "1,024" for a quantity, or a comma after a year ("By 1990, prices")"#, r#"write a comma after a year, or the group of a quantity ("1.015")"#, r#"write a comma after a year, or the quantity in words"#];
}

/// The word that the messages give to start a sentence.
fn starter(facts: &Facts) -> &'static str {
    facts.starters.split(' ').next().unwrap_or_default()
}

/// A label of English before `I`, which is a number or the word "I": `vol. I`.
pub(crate) fn label_before_i(noun: &str) -> Why {
    Why {
        reason: "`I` is the Roman number, or the word \"I\" of a new sentence".to_string(),
        fix: format!(r#"write "{noun} 1", or "{noun}." when the sentence ends there"#),
    }
}

/// The point of an abbreviation whose words are `said`.
pub(crate) fn point_of_word(said: &str, facts: &Facts) -> Why {
    let starter = starter(facts);
    Why {
        reason: "its point belongs to the short word, or it also ends the sentence".to_string(),
        fix: format!(
            r#"write "{said}" ("{said}." when the sentence ends there), or start the next sentence with a word such as "{starter}""#
        ),
    }
}

/// Letters beside a sign or with a power, such as `mc²`: a product, a name or a word. `form` has a space between two of
/// them.
pub(crate) fn letters_or_name(form: &str, facts: &Facts) -> Why {
    let (name, word) = match facts.language {
        English => ("speed", "tax"),
        Portuguese => ("velocidade", "sol"),
        Spanish => ("velocidad", "sol"),
    };
    let equals = facts.sign('=');
    Why {
        reason: "letters side by side in a formula are a product, a name or a word".to_string(),
        fix: format!(
            r#"write "{form}" to say each letter, or the full name, for example "x = {name}"; beside a word of two or three letters, write the sign as a word, for example "{word} {equals}""#
        ),
    }
}

/// The points of initials: `U.S.`
pub(crate) fn point_of_initials(letters: &[&str]) -> Why {
    let (one, each) = (letters.concat(), letters.join(" "));
    Why {
        reason: "its last point belongs to the initials, or it also ends the sentence".to_string(),
        fix: format!(
            r#"write "{one}" ("{one}." when the sentence ends there), or "{each}" when the voice must say each letter"#
        ),
    }
}

/// The point of one letter, or of the letters of a name, before the word `name`.
pub(crate) fn point_of_letters(letters: &[&str], name: Option<&str>, facts: &Facts) -> Why {
    // With no point, these are read as a word: "A Smith".
    let word = match facts.language {
        English => "A",
        Portuguese => "E O",
        Spanish => "Y",
    };
    let starter = starter(facts);
    let plain = [letters, name.as_slice()].concat().join(" ");
    let last = letters.last().copied().unwrap_or_default();
    let end = format!(
        r#"when the sentence ends at "{last}", put a word after the letter, or start the next sentence with a word such as "{starter}""#
    );
    let fix = if name.is_none() && letters.len() == 1 {
        end
    } else if has(word, letters[0]) {
        format!("for a name, write the full name; {end}")
    } else {
        format!(r#"for a name, write "{plain}" or the full name; {end}"#)
    };
    Why {
        reason: "the point after one letter belongs to a name, or it ends the sentence".to_string(),
        fix,
    }
}

/// A form that is not clear.
pub(crate) struct Refused {
    pub(crate) pattern: &'static str,
    pub(crate) languages: &'static [Language],
    pub(crate) refusal: Refusal,
    /// Some written examples, with spaces between them when they are one word.
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) example: &'static str,
}

const ALL: &[Language] = &[English, Portuguese, Spanish];

const fn refused(
    pattern: &'static str,
    languages: &'static [Language],
    refusal: Refusal,
    example: &'static str,
) -> Refused {
    Refused { pattern, languages, refusal, example }
}

/// The forms with a message of their own.
pub(crate) const REFUSED: &[Refused] = &[
    refused(r"{N}-(?:{N}|0[0-9]+)(?:-[0-9]+)*", ALL, HYPHEN, "10-20"),
    refused(r"[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}", &[English], US_DATE, "2/5/2020"),
    refused(r"[1-9]/[1-9][0-9]?", ALL, FRACTION, "1/3"),
    refused(r"[{A}0-9.,ªº%°'’-]+(?:/[{A}0-9.,'’-]+)*/[{A}0-9.,'’-]*[{A}0-9²³]", ALL, SLASH, "24/7"),
    refused(r"{N}[{A}]+", ALL, TOUCHING, "5m"),
    refused(r"[{A}]+-?[0-9]{3,}[{A}]*", ALL, CODE, "MC-1000"),
    refused(r"[{A}]-[0-9]+", ALL, CODE, "F-16"),
    refused(r"[0-9]{5,}", ALL, LONG, "50000"),
    refused(r"(?:{N}[-–])?(?:1[0-9]|20)[0-9]{2}(?:-{W})*", &[English], YEAR_QUANTITY, "1024 bytes"),
    refused(r"[1-9][0-9]{0,2}(?: [0-9]{3})+", &[English, Portuguese], SPACED_NUMBER, "10 000"),
    refused(r"St\.?", ALL, SAINT, "St."),
    refused(r"Dr\.?", &[English], DOCTOR, "Dr."),
    refused(r"(?:No|no\.) {N}", &[English], NO, "No 5"),
    refused(r"{N} ?[xX] ?{N}(?: ?[xX] ?{N})*", ALL, LETTER_X, "3 x 4"),
    refused(r"{N} ?(?:{MONEY}|\$) ?{N}", ALL, MIDDLE_SIGN, "2020 $20"),
    refused(r"[0-9]{1,2}:[0-9]{1,3}(?:(?::|[-–][0-9]{1,2}:)[0-9]{2})?", ALL, COLON, "3:16"),
    refused(r"\$ ?{N}", &[Portuguese, Spanish], DOLLAR, "$ 20"),
    refused(r"[0-9](?:[0-9.,:]*[0-9])?(?: [0-9](?:[0-9.,:]*[0-9])?)+", ALL, SIDE, "11 98765"),
    refused(r"(?:{SHORT_MONTH}) [0-9]{1,4}", ALL, SHORT_MONTH, ""),
    refused(r"(?:Mon|Tues?|Wed|Thurs?|Thu|Fri)\.", &[English], SHORT_DAY, "Fri."),
];
