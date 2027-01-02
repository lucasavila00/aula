//! What the step refuses, and what the error says.
//!
//! The list [`REFUSED`] reads nothing: with no row of it, the same texts are refused with a general message.

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::Facts;
use crate::forms;
use crate::numbers::{Gender, cardinal, english_ordinal, ordinal};

/// Why a text has no words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Why {
    /// It has these readings, each with the words of the whole text. They are all that it can be.
    Readings(Vec<String>),
    /// It has no reading that the step can write.
    Unread {
        /// Why.
        reason: String,
        /// What to write in its place.
        fix: String,
    },
    /// It is a short form: `Mr`, `Gen.`.
    Short {
        /// Each full word that it can have.
        full: Vec<String>,
        /// Its letters, when they can also be a word or a name: "Gen". A point after them is then the end of the sentence.
        word: Option<String>,
        /// More text comes after it.
        has_rest: bool,
    },
    /// It is a Roman number of one letter, or that letter: `V`, `X`, `I`.
    Letter {
        /// The words of the number.
        number: Vec<String>,
        /// The letter.
        letter: String,
        /// The word before it, for the English `I`: the letter is then the word "I".
        after: Option<String>,
    },
    /// Its last mark can end a sentence, and more text comes after it. A text is one sentence.
    InnerEnd,
}

/// The answer of a row of the table with no reading.
pub(crate) enum No {
    /// The text is not the form of this row.
    OtherForm,
    /// It is the form of this row, and its one reading is not written.
    Refused(Refusal),
}

/// A reason, and what to write in each language. Each text between quotation marks is a form that the step reads.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Refusal {
    pub(crate) reason: &'static str,
    pub(crate) fix: [&'static str; 3],
}

impl Refusal {
    pub(crate) fn why(&self, language: Language) -> Why {
        Why::Unread {
            reason: self.reason.to_string(),
            fix: self.fix[language as usize].to_string(),
        }
    }

    pub(crate) fn refuse<T>(self) -> Result<T, No> {
        Err(No::Refused(self))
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
         r#"write the words, for example "vinte e quatro horas por dia" or "ele ou ela", or the words of a fraction, such as "meia xícara""#,
         r#"write the words, for example "veinticuatro horas al día" or "él o ella", or the words of a fraction, such as "media taza""#];
    FRACTION: "`/` between two numbers is a fraction or a date",
        [r#"write "⅓" or "one third" for a fraction, or "March 5th" for a date"#,
         r#"write "meia xícara" or "um terço" for a fraction, or "5 de março" for a date"#,
         r#"write "media taza" or "un tercio" for a fraction, or "5 de marzo" for a date"#];
    DAY_FIRST: "the day before the month has \"the\" or not, or it counts what is after the month",
        [r#"write "May 2, 2020" or "May 2nd", or the words, for example "the second of May""#, "write the words", "write the words"];
    HYPHEN: "a hyphen between numbers has more than one meaning: a range, a score, a difference or a code",
        [r#"write "10 to 20" or "ten to twenty" for a range, or the words, for example "ten minus twenty""#,
         r#"write "10–20" (an en dash) or "dez a vinte" for a range, or the words, for example "dez menos vinte""#,
         r#"write "10–20" (an en dash) or "diez a veinte" for a range, or the words, for example "diez menos veinte""#];
    DOWN: "the second number of a range must be larger than the first one: this can be a score or a vote",
        [r#"write the words, for example "four to nil""#, r#"write the words, for example "quatro a zero""#, r#"write the words, for example "cuatro a cero""#];
    TOUCHING: "letters that touch a number have more than one meaning: a unit, a name or a short word",
        [r#"write the words, for example "five metres", "five million" or "five minutes""#,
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
        [r#"write "3 million", or the words"#, r#"write "3 milhões", or the words"#, r#"write "3 millones", or the words"#];
    SPACED_NUMBER: "a space can be inside one number or between two",
        [r#"write "10,000", or a comma or a word between two numbers"#, r#"write "10.000", or a comma or a word between two numbers"#,
         r#"write "10 000", or a comma or a word between two numbers"#];
    // Only Spanish refuses it.
    GROUPS: "three digits after a point or a comma are a thousand or a decimal",
        ["", "", r#"write "3000" for a thousand, or "3,14" for a decimal"#];
    ONE_THOUSAND: "a person says only the word of the thousand",
        [r#"write "one thousand""#, r#"write "mil""#, r#"write "mil""#];
    NO: "it is the word \"no\" or \"number\"", [r#"write "number five""#, r#"write "nº 5""#, r#"write "n.º 5""#];
    // Only Spanish refuses it. The other languages have the two readings.
    CROSS: "a cross between two numbers is \"times\" or \"by\"", ["", "", r#"write "tres por cuatro""#];
    MIDDLE_SIGN: "the sign can belong to each of the two numbers",
        [r#"write a comma or a word between them, for example "in May 2020 it was 20 dollars""#,
         r#"write a comma or a word between them, for example "em maio de 2020 custou US$ 20""#,
         r#"write a comma or a word between them, for example "en mayo de 2020 costó US$ 20""#];
    COLON: "a colon between numbers is a ratio, a score, a verse or a time",
        [r#"write a time as "9:30 am" or "nine thirty", and another meaning in words, for example "three to two""#,
         r#"write a time as "9h30" or "nove e meia", and another meaning in words, for example "três para dois""#,
         r#"write a time as "9h30", "9:30 am" or "nueve y media", and another meaning in words, for example "tres a dos""#];
    UNIT_LETTER: "it is a unit, or a letter or a word",
        [r#"write the word of the unit, for example "5 amps", "16 kelvin" or "5 bytes""#,
         r#"write the word of the unit, for example "5 amperes", "16 kelvins" or "5 bytes""#,
         r#"write the word of the unit, for example "5 amperios", "16 kelvins" or "5 bytes""#];
    DOLLAR: "`$` is the sign of more than one currency",
        ["", r#"write "US$ 20", "R$ 20" or "20 pesos""#, r#"write "US$ 20" or "20 pesos""#];
    DOLLAR_SIGN: "`$` is not in a price that aula reads",
        [r#"write a price as words, for example "50 cents", and a formula as the words that the voice says, and draw the formula with m.MathTex"#,
         r#"write a price as words, for example "50 centavos", and a formula as the words that the voice says, and draw the formula with m.MathTex"#,
         r#"write a price as words, for example "50 centavos", and a formula as the words that the voice says, and draw the formula with m.MathTex"#];
    TWICE: "the money is written twice, as a sign and as a word",
        [r#"write "5 million dollars""#, r#"write "R$ 500 mil""#, r#"write "US$ 500 mil""#];
    TIME_DECIMAL: "it is a time or a decimal", [r#"write "2:30 pm""#, r#"write "14h30" or "14,5 h""#, r#"write "14h30" or "14,5 h""#];
    SIDE: "numbers side by side are a telephone number, a list or one number",
        [r#"write each digit as a word, or a comma between two numbers"#, r#"write each digit as a word, or a comma between two numbers"#,
         r#"write each digit as a word, or a comma between two numbers"#];
    SHORT_MONTH: "the short form of a month is read in more than one way",
        [r#"write the full word, for example "November 5th""#, r#"write the full word, for example "5 de novembro""#, r#"write the full word, for example "5 de noviembre""#];
    FACTORIAL: "`!` is a factorial or a loud end",
        [r#"write "five factorial", or a full stop"#, r#"write "fatorial de cinco", or a full stop"#, r#"write "factorial de cinco", or a full stop"#];
    INCHES: "the mark after the number is inches, minutes or a quotation mark",
        [r#"write the word, for example "twelve inches""#, r#"write the word, for example "doze polegadas""#, r#"write the word, for example "doce pulgadas""#];
    ROMAN: "a Roman number is \"the third\" or \"three\"",
        [r#"write the words, for example "Napoleon the Third" or "Rocky two""#,
         r#"write the words, for example "Napoleão terceiro" or "Pio doze""#,
         r#"write the words, for example "Napoleón tercero" or "Alfonso trece""#];
    ROMAN_LETTER: "it is a Roman number or a letter",
        [r#"write the number, for example "Class 10", or the word "letter" before a letter"#,
         r#"write the number, for example "Classe 10", or the word "letra" before a letter"#,
         r#"write the number, for example "Clase 10", or the word "letra" before a letter"#];
    LETTER_AT_DASH: "a letter beside a dash is a Roman number or a letter",
        [r#"write a space on each side of the dash"#, r#"write a space on each side of the dash"#, r#"write a space on each side of the dash"#];
    WORLD_WAR: "`I` is the number of the war or the word \"I\"",
        [r#"write "World War One""#, "write the words", "write the words"];
    EN_DASH: "an en dash between words is \"to\", \"and\" or \"against\"",
        [r#"write the word, for example "Monday to Friday""#, r#"write the word, for example "de segunda a sexta""#, r#"write the word, for example "de lunes a viernes""#];
    IMPOSSIBLE: "this date or time does not exist",
        [r#"write a correct one, for example "May 2, 2020""#, r#"write a correct one, for example "2 de maio de 2020""#, r#"write a correct one, for example "2 de mayo de 2020""#];
    ENDING: "the ending is not the one of this number",
        [r#"write "21st", "22nd", "23rd" or "24th""#, r#"write "1º" or "1ª""#, r#"write "1er", "2.º" or "1.ª""#];
    VERSION_DATE: "it is a date or a version",
        [r#"write the month as a word, for example "December 19, 1986", or "v19.12.86""#,
         r#"write the month as a word, for example "19 de dezembro de 1986", or "v19.12.86""#,
         r#"write the month as a word, for example "19 de diciembre de 1986", or "v19.12.86""#];
    SHORT_YEAR: "a year of two digits has more than one century",
        [r#"write the four digits, for example "May 5, 2009""#, r#"write the four digits, for example "Lei nº 57/2009""#, r#"write the four digits, for example "Ley 57/2009""#];
    HALF_NOUN: "the noun goes between the number and the fraction",
        [r#"write the words"#, r#"write the words, for example "uma xícara e meia""#, r#"write the words, for example "una taza y media""#];
    HALF_UNIT: "a fraction before the sign of a unit is said in more than one way",
        [r#"write the words, for example "half a kilometre", or "0.5 kilometres""#, r#"write the words, for example "meio quilômetro", or "0,5 km""#, r#"write the words, for example "medio kilómetro", or "0,5 km""#];
    FORMULA: "it is a formula, or it has a sign of one, and aula does not read it",
        [r#"write the words, for example "x squared" or "Control C", and draw a formula with m.MathTex"#,
         r#"write the words, for example "x ao quadrado" or "Control C", and draw a formula with m.MathTex"#,
         r#"write the words, for example "x al cuadrado" or "Control C", and draw a formula with m.MathTex"#];
    DASH: "a hyphen or an en dash between spaces is a pause, a range or a minus",
        [r#"write "—" for a pause, "10 to 20" for a range, or the words"#,
         r#"write "—" for a pause, "10–20" for a range, or the words"#,
         r#"write "—" for a pause, "10–20" for a range, or the words"#];
    PAIR: "a comma between two digits in brackets is a decimal or a pair",
        [r#"write the words"#, r#"write "dois e dois" for a pair, or the words of the decimal"#, r#"write "dos y dos" for a pair, or the words of the decimal"#];
    SHORT_WORD: "its point belongs to the short word, or it also ends the sentence",
        ["write the full word", "write the full word", "write the full word"];
}

/// A form that is not clear.
pub(crate) struct Refused {
    pub(crate) pattern: &'static str,
    pub(crate) languages: &'static [Language],
    pub(crate) refusal: Refusal,
    /// What to write for this text, in place of the fix of `refusal`.
    pub(crate) write: fn(&str, &Facts) -> Option<String>,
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
    Refused { pattern, languages, refusal, write: |_, _| None, example }
}

impl Refused {
    const fn write(self, write: fn(&str, &Facts) -> Option<String>) -> Refused {
        Refused { write, ..self }
    }
}

/// The forms with a message of their own. A row has no reading: when a rule reads the same text, its message is not used.
pub(crate) const REFUSED: &[Refused] = &[
    refused(
        r"[1-9][0-9]?(?:–[1-9][0-9]?)? {MONTH}(?:,? {Y})?",
        &[English],
        DAY_FIRST,
        "2 May 2020",
    ),
    refused(r"{N}-(?:{N}|0[0-9]+)(?:-[0-9]+)*", ALL, HYPHEN, "10-20"),
    refused(r"[1-9]/[1-9][0-9]?", ALL, FRACTION, "1/3"),
    refused(r"[{A}0-9.,ªº%°'’-]+(?:/[{A}0-9.,'’-]+)*/[{A}0-9.,'’-]*[{A}0-9²³]", ALL, SLASH, "24/7"),
    refused(r"[<>≤≥≈~±+−-]?{N}(?:[-–]{N})?[{A}Ωµμ]+", ALL, TOUCHING, "5m"),
    refused(r"[{A}]+-?[0-9]{3,}[{A}]*", ALL, CODE, "MC-1000"),
    refused(r"[{A}]-[0-9]+", ALL, CODE, "F-16"),
    refused(r"[0-9]{5,}", ALL, LONG, "50000"),
    refused(r"[1-9][0-9]{0,2}(?: [0-9]{3})+", &[English, Portuguese], SPACED_NUMBER, "10 000"),
    refused(r"(?:No|no)\.? {N}", &[English], NO, "No 5"),
    refused(r"{N} ?(?:{MONEY}|\$) ?{N}", ALL, MIDDLE_SIGN, "2020 $20"),
    refused(r"[0-9]{1,2}:[0-9]{1,3}(?:(?::|[-–][0-9]{1,2}:)[0-9]{2})?", ALL, COLON, "3:16"),
    refused(r"{MONEY} ?{N}(?: ?{SCALE})?(?: de)? {MONEY_NAME}", ALL, TWICE, "€20 euro"),
    refused(r"\$ ?{N}", &[Portuguese, Spanish], DOLLAR, "$ 20"),
    refused(r"[0-9](?:[0-9.,:]*[0-9])?(?: [0-9](?:[0-9.,:]*[0-9])?)+", ALL, SIDE, "11 98765"),
    refused(r"(?:{SHORT_MONTH}) [0-9]{1,4}", ALL, SHORT_MONTH, ""),
    refused(r"{W}(?:–{W})+", ALL, EN_DASH, "Monday–Friday"),
    refused(r"--?|–|{N} (?:--?|–) {N}", ALL, DASH, "10 – 20"),
    refused(r"[{SIGN}]|[^ ]+(?: [{SIGN}] {PART})+", ALL, FORMULA, "x = 5"),
    refused(r"[^ ]+[{SIGN}]{PART}|[^ ]*[⁰¹²³⁴-⁹⁻ⁿˣ₀-₉√∞∅{GREEK}](?:{PART})?", ALL, FORMULA, "x²"),
    refused(r"[f-hA-Z]\([^()]*\)", ALL, FORMULA, "f(x)"),
    // After the other rows: the message of a row that reads the same text is used.
    refused(r"[^ ]*\$(?:{PART})?", ALL, DOLLAR_SIGN, "$P_t$"),
    refused(r"(?:[A-Z]\.)+[A-Z]\.", ALL, SHORT_WORD, "U.S.").write(forms::initials),
];

/// The meanings of the Roman number of one letter `text`, when it can be one: `George V`, `Malcolm X`. `before` has the written words
/// before it. `L`, `C`, `D` and `M` are letters: nobody has the number 50.
///
/// The English `I` is the word "I", and it can be a number only directly after a word with a capital letter: `King George I`. The
/// first word of a sentence has one in each case, so it says nothing.
pub(crate) fn of_letter(text: &str, before: &[&str], language: Language) -> Option<Why> {
    let value = match text {
        "I" => 1,
        "V" => 5,
        "X" => 10,
        _ => return None,
    };
    let after = match before {
        _ if text != "I" || language != English => None,
        [_, .., last] if *last != "I" && is_capital(last) => Some((*last).to_owned()),
        _ => return None,
    };
    let mut number = vec![cardinal(value, language, Gender::Itself)];
    if language == English {
        number.push(format!("the {}", english_ordinal(value)));
    } else {
        number.extend([false, true].map(|feminine| ordinal(value, language, feminine)));
    }
    Some(Why::Letter { number, letter: text.to_owned(), after })
}

/// True for a word that starts with a capital letter, with no mark around it.
fn is_capital(word: &str) -> bool {
    word.starts_with(char::is_uppercase)
        && word.ends_with(char::is_alphabetic)
        && word.chars().all(|c| c.is_alphabetic() || "'’-".contains(c))
}

/// The meaning that the marks around the form `text` can add: `5!`, `12"` and `(2,2)`. `before` has the written words before it.
pub(crate) fn of_marks(before: &[&str], lead: &str, text: &str, trail: &str) -> Option<Refusal> {
    let is_digit = |c: char| c.is_ascii_digit();
    let is_pair =
        matches!(text.as_bytes(), [a, b',', b] if a.is_ascii_digit() && b.is_ascii_digit());
    if is_pair && lead.contains('(') && trail.contains(')') {
        return Some(PAIR);
    }
    let mark = trail.chars().next()?;
    let mut letters = text.chars();
    // "Press Z!" has the name of a key. A factorial has a small letter.
    let letter = letters
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() && !"aeoy".contains(c) && letters.next().is_none());
    if mark == '!' && !lead.contains('¡') && (letter || text.chars().all(is_digit)) {
        return Some(FACTORIAL);
    }
    (text.ends_with(is_digit) && is_open_quote(before, lead, mark)).then_some(INCHES)
}

/// True for `12"`: the quotation mark `quote` closes nothing.
fn is_open_quote(before: &[&str], lead: &str, quote: char) -> bool {
    let count = |marks: &str| {
        let words = before.iter().flat_map(|word| word.chars()).chain(lead.chars());
        words.filter(|c| marks.contains(*c)).count()
    };
    match quote {
        '"' => count("\"").is_multiple_of(2),
        '”' => count("“") <= count("”"),
        '\'' | '’' => count("‘") == 0 && !lead.contains('\''),
        _ => false,
    }
}
