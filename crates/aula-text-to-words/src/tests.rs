//! The tests run on the table: each row, each value of a row, and each form that an error proposes.

use std::ops::Range;

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{FRACTIONS, Facts, GREEK, SIGNS_BEFORE, find};
use crate::forms::{FORMS, Table};
use crate::marks::{CLOSING, OPENING, without_closing};
use crate::unclear::{REFUSALS, REFUSED};
use crate::{Said, Unclear, Why, text_to_words, units};

const LANGUAGES: [Language; 3] = [English, Portuguese, Spanish];

/// The words of `text`, with one space between two of them.
fn read(text: &str, language: Language) -> Result<String, Vec<Unclear>> {
    let words = text_to_words(text, language, &[])?;
    let words: Vec<_> = words.iter().flat_map(|one| one.words.split_whitespace()).collect();
    Ok(words.join(" "))
}

/// The readings of `one`, or its reason and its fix with a line between them.
fn told(one: &Unclear) -> String {
    match &one.why {
        Why::Readings(readings) => readings.join(" | "),
        Why::Unread { reason, fix } => format!("{reason}\n{fix}"),
        Why::Short { full, word, .. } => {
            format!("short: {}", full.iter().chain(word).cloned().collect::<Vec<_>>().join(" | "))
        }
        Why::InnerEnd => "a mark inside the sentence".to_string(),
    }
}

#[track_caller]
fn says(text: &str, language: Language) -> String {
    let said = read(text, language).unwrap_or_else(|errors| panic!("{text}: {errors:?}"));
    let word = |c: char| c.is_alphabetic() || " .,;:!?…'‘’-—\"“”()«»¿¡".contains(c);
    assert!(said.chars().all(word) && !said.is_empty(), "{text}: {said}");
    said
}

/// `word` with no marks around it.
fn plain(word: &str) -> &str {
    word.trim_matches(|c| crate::marks::OPENING.contains(c) || crate::marks::is_end_mark(c))
}

/// The examples of the documentation are true.
#[test]
fn the_example_of_each_row() {
    for form in FORMS {
        let (language, written, words) = form.example;
        assert!(form.languages.contains(&language), "{}", form.name);
        let said = read(written, language).unwrap_or_else(|errors| told(&errors[0]));
        assert_eq!(said, words, "{}", form.name);
    }
}

/// In Portuguese, a point only separates groups of three digits.
#[test]
fn a_portuguese_decimal_has_a_comma() {
    for text in ["3.5", "3.14", "0.125", "1000.5", "09.5", "-3.5", "3.5%", "3.5 km", "R$ 3.50"] {
        let unclear = read(&format!("É {text}."), Portuguese).unwrap_err();
        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
        assert!(
            told(one).ends_with("write \"3,14\" for the number, or \"3h14\" for a time"),
            "{one:?}"
        );
        assert_eq!(one.text, text);
    }
    assert_eq!(
        says("São 1.024 e 3,14.", Portuguese),
        "São mil e vinte e quatro e três vírgula catorze."
    );
    let time = told(&read("It is 0.05 now.", English).unwrap_err()[0]);
    assert_eq!(time, "zero point zero five | zero oh five");
}

/// All the numbers to 9,999 have words, and two numbers never have the same ones.
#[test]
fn each_number() {
    for language in LANGUAGES {
        let numbers = (0..10_000u64).chain([
            10_000,
            21_021,
            100_000,
            101_000,
            999_999,
            1_000_000,
            1_000_001,
            2_100_000,
            1_000_000_000,
            999_999_999_999_999,
        ]);
        let mut all = std::collections::HashSet::new();
        for number in numbers {
            let words = crate::numbers::cardinal(number, language, crate::numbers::Gender::Itself);
            assert!(
                words.chars().all(|c| c.is_alphabetic() || c == ' ') && !words.contains("  "),
                "{number}: {words}"
            );
            assert!(all.insert(words), "{number}");
        }
    }
}

/// Each value of the rows with a list: a unit, a currency, a month, an hour, the full word of a short form, a letter, a sign.
#[test]
fn each_value_of_each_row() {
    for language in LANGUAGES {
        let facts = Facts::of(language);
        for symbol in units::symbols(language) {
            known(&format!("3 {symbol}"), language);
        }
        let mut texts = vec![];
        for money in facts.money {
            texts.extend([format!("{}1", money.sign), format!("{}3", money.sign)]);
            texts.extend(
                facts
                    .scales
                    .iter()
                    .filter(|(scale, _)| *scale != "mil")
                    .map(|(scale, _)| format!("{} 3 {scale}", money.sign)),
            );
        }
        for month in facts.months {
            texts.push(if language == English {
                format!("{month} 28, 1999")
            } else {
                format!("28 de {month} de 1999")
            });
        }
        let clock = if language == English { 1..13 } else { 0..24 };
        for (hour, minute) in clock.flat_map(|hour| (0..60).map(move |minute| (hour, minute))) {
            texts.extend(if language == English {
                [format!("{hour}:{minute:02} am"), format!("{hour}:{minute:02}pm")]
            } else {
                [format!("{hour}:{minute:02} h"), format!("{hour}h{minute:02}")]
            });
        }
        texts.push(facts.joined.0.to_string());
        // What the error of a short form proposes.
        let short = facts.short.iter().chain(facts.pointed).flat_map(|(_, full)| full.split('|'));
        texts.extend(short.filter(|full| facts.full(full).is_none()).map(str::to_owned));
        texts.extend(facts.labels.iter().map(|(label, _)| format!("{label} 105")));
        texts.extend(GREEK.iter().flat_map(|(letters, _)| letters.chars()).map(String::from));
        texts.extend(FRACTIONS.iter().flat_map(|(sign, slash, _)| {
            [sign.to_string(), format!("2 {slash}")]
                .into_iter()
                .filter(|text| language == English || !text.starts_with('2'))
        }));
        let money = facts.money[0].sign;
        texts.extend(SIGNS_BEFORE.iter().flat_map(|sign| {
            [
                format!("{sign}5"),
                format!("{sign}{money}5"),
                format!("{sign}5¢"),
                format!("{sign}5 km"),
            ]
        }));
        for text in texts {
            known(&text, language);
        }
    }
}

/// `text` has one reading, or the words of each of its readings.
#[track_caller]
fn known(text: &str, language: Language) {
    for one in read(text, language).err().unwrap_or_default() {
        assert!(matches!(one.why, Why::Readings(_)), "{text}: {one:?}");
    }
}

/// The names of the units that are not the prefix and the unit side by side.
#[test]
fn a_prefix_joins_its_unit() {
    for (text, language, words) in [
        ("1 kΩ", English, "one kilohm"),
        ("1 MΩ", English, "one megohm"),
        ("5 kΩ", Portuguese, "cinco quiloohms"),
        ("5 ms", Portuguese, "cinco milissegundos"),
        ("5 km", Spanish, "cinco kilómetros"),
    ] {
        assert_eq!(read(text, language).unwrap_or_default(), words, "{text}");
    }
}

/// One change of each example gives an error, or the words of a form that matches all of the text. No part is lost.
#[test]
fn near_each_example() {
    for form in FORMS {
        let (_, written, _) = form.example;
        let places: Vec<usize> =
            written.char_indices().map(|(at, _)| at).chain([written.len()]).collect();
        for &language in form.languages {
            for &at in &places {
                let after = written[at..].chars().next().map_or(at, |c| at + c.len_utf8());
                for new in ["", " ", "7", "-", "/", "$", "_", "@", "x"] {
                    for end in [at, after] {
                        let text = format!("{}{new}{}", &written[..at], &written[end..]);
                        whole(&text, language);
                    }
                }
            }
        }
    }
}

/// Each written word of `text` is in one answer or in one error, and an answer has only words.
fn whole(text: &str, language: Language) {
    let places: Vec<Range<usize>> = match text_to_words(text, language, &[]) {
        Ok(spoken) => {
            if !spoken.is_empty() {
                says(text, language);
            }
            spoken.into_iter().map(|one| one.written).collect()
        }
        Err(unclear) => {
            return assert!(
                unclear.iter().all(|one| text[one.written.clone()].contains(&one.text))
            );
        }
    };
    let covered: String = places.into_iter().map(|place| text[place].to_string() + " ").collect();
    assert!(covered.split_whitespace().eq(text.split_whitespace()), "{text}: {covered}");
}

/// No two rules read one text in two ways, and no rule refuses what another one reads.
#[test]
fn two_rules_agree_on_a_text() {
    let mut wrong = vec![];
    for form in FORMS {
        for language in form.languages {
            let (_, written, _) = form.example;
            let table = Table::of(*language);
            for text in [
                written.to_string(),
                written.replace(' ', ""),
                written.replace('–', "-"),
                format!("{written}."),
            ] {
                let written: Vec<_> = text.split(' ').collect();
                let found = crate::matches(table, &text, &written, 0);
                let longest = found.iter().map(crate::Match::length).max();
                let of_rules = found.iter().filter(|one| Some(one.length()) == longest);
                let mut said: Vec<_> = of_rules
                    .filter_map(|one| match &one.said {
                        Said::Readings(all) => {
                            let words = all.iter().map(|one| one.as_ref().ok());
                            Some((one.text, words.collect::<Vec<_>>()))
                        }
                        Said::Message(_) | Said::Short(_) => None,
                    })
                    .collect();
                said.dedup_by(|a, b| a.1 == b.1);
                if said.len() > 1 {
                    wrong.push(format!("{text}: {said:?}"));
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn an_impossible_value_is_an_error() {
    for text in ["32 May", "30 February", "2026-13-45", "21th", "22st", "25:00", "9:75", "10–5"] {
        assert!(read(text, English).is_err(), "{text}");
    }
    assert!(read("Empieza a las 14.30 h.", Spanish).is_err());
    for text in ["32 de maio", "31/04/2020", "02/13/2020", "24h10"] {
        assert!(read(text, Portuguese).is_err(), "{text}");
    }
}

/// Each refused form is refused with its own message, and each form that a message proposes is read.
#[test]
fn each_error_proposes_a_form_that_is_read() {
    for refused in REFUSED.iter().filter(|refused| !refused.example.is_empty()) {
        for language in refused.languages {
            let unclear = read(refused.example, *language).unwrap_err();
            if let Why::Unread { reason, .. } = &unclear[0].why {
                assert_eq!(reason, refused.refusal.reason, "{}", refused.example);
            }
        }
    }
    for refusal in REFUSALS {
        for (language, fix) in LANGUAGES.into_iter().zip(refusal.fix) {
            for (at, form) in fix.split('"').enumerate() {
                if at % 2 == 1 {
                    says(form, language);
                }
            }
        }
    }
}

/// `9:30` is a time, a score, a ratio or a verse. The form itself must show that it is a time.
#[test]
fn a_colon_between_numbers_is_no_time_alone() {
    for language in LANGUAGES {
        for text in ["9:30", "3:16", "14:30", "9:30–10:00", "9:30-10:00", "25:00"] {
            let unclear = read(text, language).unwrap_err();
            assert_eq!((unclear.len(), &*unclear[0].text), (1, text));
            assert!(told(&unclear[0]).contains("a time"), "{text}: {unclear:?}");
        }
    }
    for (text, language, words) in [
        ("9:30 am", English, "nine thirty AM"),
        ("9:00 am on Monday", English, "nine AM on Monday"),
        ("9:05pm", English, "nine oh five PM"),
        ("às 14h30", Portuguese, "às catorze horas e trinta minutos"),
        ("a las 14h30", Spanish, "a las catorce horas y treinta minutos"),
        ("de 9:30–10:00 h", Spanish, "de nueve y treinta a diez horas"),
        ("a las 9:30 am.", Spanish, "a las nueve y treinta a eme."),
        ("de 1:15 PM a 2 PM", Spanish, "de una y quince pe eme a dos PM"),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// `!` directly after one letter or a number is a factorial or a loud end.
#[test]
fn a_loud_end_after_a_letter_or_a_number_is_an_error() {
    for language in LANGUAGES {
        for part in ["5", "n", "y", "a", "N", "Z", "π"] {
            for text in [format!("x {part}!"), format!("x ¡{part}!")] {
                let unclear = read(&text, language).unwrap_err();
                let one = unclear.iter().find(|one| one.text == part);
                let why = told(one.unwrap_or_else(|| panic!("{text}: {unclear:?}")));
                assert!(why.starts_with("`!` is a factorial"), "{text}: {why}");
            }
        }
    }
    assert!(
        told(&read("It has 1,000!", English).unwrap_err()[0]).starts_with("`!` is a factorial")
    );
    for (text, language) in
        [("It is so!", English), ("Claro que é!", Portuguese), ("¡Ven!", Spanish)]
    {
        assert_eq!(says(text, language), text);
    }
}

/// A quotation mark or an apostrophe directly after a digit is a measure or the end of a quotation. No other mark of the text
/// decides.
#[test]
fn a_quotation_mark_after_a_digit_is_an_error() {
    for language in LANGUAGES {
        for (text, part) in [
            ("x \"y 12\" z.\"", "12"),
            ("x \"12\" z", "12"),
            ("x “y 12” z", "12"),
            ("x ‘12’ z", "12"),
            ("x '12' z", "12"),
            ("x 5' z", "5"),
            ("x ½\" z", "½"),
            ("x 5'10\" z", "5'10"),
            ("x 5′ z", "5′"),
            ("x 5′10″ z", "5′10″"),
            ("x “COVID-19”, z", "COVID-19"),
        ] {
            let unclear = read(text, language).unwrap_err();
            let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
            assert_eq!(one.text, part, "{text}");
            assert!(
                told(one).starts_with("the mark after the number is inches or feet"),
                "{text}: {}",
                told(one)
            );
        }
        for text in ["x “y 12.”", "x “12%” z", "x “12 xyz” z"] {
            says(text, language);
        }
    }
}

/// aula reads numbers, and not mathematics or chemistry. The error has all of the formula.
#[test]
fn a_formula_is_an_error() {
    for (text, part) in [
        ("The line is y = 3x + 2.", "y = 3x + 2"),
        ("Then 2+2=4, or not.", "2+2=4"),
        ("Now 3 × 4 = 12.", "3 × 4 = 12"),
        ("E = mc²", "E = mc²"),
        ("It grows with x², always.", "x²"),
        ("There are 10²³ of them.", "10²³"),
        ("We get (2πr) here.", "2πr"),
        ("The root √2 is here.", "√2"),
        ("Take f(x).", "f(x)"),
        ("It is O(n log n) here.", "O(n log n)"),
        ("Drink H₂O.", "H₂O"),
        ("The bond C=C is double.", "C=C"),
        ("Press Ctrl+C here.", "Ctrl+C"),
    ] {
        for language in LANGUAGES {
            let unclear = read(text, language).unwrap_err();
            let unclear: Vec<_> = unclear.iter().filter(|one| one.text == part).collect();
            let [one] = unclear[..] else { panic!("{text}: {unclear:?}") };
            assert!(told(one).contains("it is a formula"), "{text}: {}", told(one));
        }
    }
    for (text, words) in [
        ("It is −5 or ~40.", "It is minus five or about forty."),
        ("(±2%), 12× and ½.", "(plus or minus two percent), twelve times and half."),
        ("On 5% it is 1 m/s².", "On five percent it is one metre per second squared."),
        ("The number π, and β-lactam.", "The number pi, and beta lactam."),
    ] {
        assert_eq!(says(text, English), words);
    }
}

/// A pause is `—`.
#[test]
fn a_dash_between_spaces_is_an_error() {
    for (text, part) in [
        ("A dog - not a cat.", "-"),
        ("A dog – not a cat.", "–"),
        ("A dog -- not a cat.", "--"),
        ("It is 10 – 20 here.", "10 – 20"),
    ] {
        for language in LANGUAGES {
            let unclear = read(text, language).unwrap_err();
            let one = unclear.iter().find(|one| one.text == part).unwrap();
            assert!(told(one).contains("\"—\" for a pause"), "{text}: {}", told(one));
        }
    }
    assert_eq!(says("A dog — not a cat — ran.", English), "A dog — not a cat — ran.");
}

/// A dash with no spaces is a pause too, with each mark that can close or open a part beside it.
#[test]
fn a_dash_can_have_marks_beside_it() {
    for language in LANGUAGES {
        for dash in ["—", "--"] {
            for end in CLOSING.chars().chain("!?…,;:".chars()) {
                let text = format!("xyz{end}{dash}xyz.");
                assert_eq!(says(&text, language), format!("xyz{end} — xyz."));
            }
            for start in OPENING.chars() {
                let text = format!("xyz{dash}{start}xyz.");
                assert_eq!(says(&text, language), format!("xyz — {start}xyz."));
            }
        }
    }
    for (text, language, words) in [
        ("Her rage was gone—\"never shall.\"", English, "Her rage was gone — \"never shall.\""),
        ("\"I left.\"—he said.", English, "\"I left.\" — he said."),
        ("Dijo—\"nunca\".", Spanish, "Dijo — \"nunca\"."),
    ] {
        assert_eq!(says(text, language), words);
    }
    // A short word or a unit beside the dash is no word.
    for text in [
        "It is 5 km—and far.",
        "He left (etc)—and ran.",
        "He left (etc.)—and ran.",
        "It is Louis—XIV.",
    ] {
        assert!(read(text, English).is_err(), "{text}");
    }
}

/// A word of small letters has the same words alone and in each sentence. The sign of a unit, a scale
/// or an hour is no word, and is not in this test: it belongs to its number (`5 km`, `$5 bn`, `9 am`).
#[test]
fn a_word_is_the_same_in_each_sentence() {
    let sentences = |language| match language {
        English => {
            "She got a tan a week later. The sin I hide. I log a bug, and he logs e too. The cost is n log n. \
                    So tan x is sin x over cos x. An exp a day. We ln a file. It is 2 May 2020, or the 5 km log a team has."
        }
        Portuguese => {
            "O log e o erro. Calcule o sen e o cos e a tan a seguir. O tg e o ln o chamam. Em 2 de maio de 2020 o log a \
                    abrir é de 5 km. Custa R$ 5 milhões e o log o diz."
        }
        Spanish => {
            "El log y el error. No es tan a menudo. Es tan o más alto. Sen y cos e ln o log a mano. El 2 de mayo de 2020 \
                    el log a leer es de 5 km. Cuesta US$ 5 millones y es tan y tan caro."
        }
    };
    let short = "a an and as at by de do e el en for in is la na o on or os por que so the to un us y I n x log tan sin sen cos \
                 tg ln exp lg pi";
    for language in LANGUAGES {
        let facts = Facts::of(language);
        let mut texts: Vec<_> = sentences(language).split(". ").map(str::to_string).collect();
        texts.extend(
            FORMS
                .iter()
                .filter(|form| form.example.0 == language)
                .map(|form| form.example.1.to_string()),
        );
        for word in short.split_whitespace() {
            let beside = ["a", "e", "o", "y", "I", "n", "x", "5", "β"];
            texts.extend(beside.map(|one| format!("{one} {word} {one}")));
        }
        for text in texts {
            // A number with no noun can be an error.
            let Ok(spoken) = text_to_words(&text, language, &[]) else { continue };
            for form in spoken {
                let written = &text[form.written.clone()];
                let number = written.contains(|c: char| c.is_ascii_digit());
                let said: Vec<_> = form.words.split_whitespace().map(plain).collect();
                for raw in written.split(' ') {
                    let word = plain(raw);
                    let label = find(facts.labels, raw).is_some();
                    let sign = facts.scales.iter().any(|(scale, _)| *scale == word)
                        || units::unit(word, language).is_some()
                        || matches!(word, "am" | "pm");
                    if !word.chars().all(char::is_lowercase)
                        || word.is_empty()
                        || label
                        || number && sign
                    {
                        continue;
                    }
                    let alone = read(word, language).unwrap();
                    assert!(
                        alone.split(' ').all(|one| said.contains(&one)),
                        "{text}: {word} is {said:?}"
                    );
                }
            }
        }
    }
}

/// Each word of the tables, and each short form with no point: with no digit, it is said as it is written, or it is an error. The
/// sign of a unit is said with the words of the unit.
#[test]
fn a_word_is_said_as_it_is_written() {
    for language in LANGUAGES {
        let facts = Facts::of(language);
        let lists = [facts.short_months, "am pm AM PM St ie eg Mrs Ms"];
        let mut words: Vec<_> =
            lists.iter().flat_map(|list| list.split_whitespace()).map(str::to_owned).collect();
        let short = facts.short.iter().chain(facts.pointed).flat_map(|(ways, _)| ways.split(','));
        words.extend(short.map(str::to_owned));
        words.extend(facts.scales.iter().map(|(scale, _)| (*scale).to_owned()));
        words.extend(facts.months.map(str::to_owned));
        let money = facts.money.iter().flat_map(|money| [money.sign, money.one, money.many]);
        words.extend(money.map(str::to_owned));
        words.extend(units::symbols(language));
        for word in words.iter().filter(|word| word.chars().all(|c| c.is_alphabetic() || c == ' '))
        {
            let unit = units::unit(word, language).map(|unit| unit.one);
            for (before, after) in [("", ""), ("x ", " x"), ("", ", x"), ("x ", ".")] {
                let text = format!("{before}{word}{after}");
                let Ok(said) = read(&text, language) else { continue };
                let of_unit = unit.as_ref().map(|unit| format!("{before}{unit}{after}"));
                assert!(said == text || Some(&said) == of_unit.as_ref(), "{text}: {said}");
            }
        }
    }
}

/// The sign of a unit that is also the sign of a scale: `5 m`, `5 K`.
#[test]
fn a_sign_of_two_tables_is_an_error() {
    for language in LANGUAGES {
        let facts = Facts::of(language);
        for symbol in units::symbols(language) {
            if find(facts.scales, &symbol).is_some() {
                for text in [format!("5 {symbol}"), format!("x 5 {symbol} x")] {
                    assert!(read(&text, language).is_err(), "{language:?} {text}");
                }
            }
        }
    }
}

/// The word of a scale is said as it is written. Its sign has the word of its number.
#[test]
fn a_scale_is_said_as_it_is_written() {
    for (text, language, words) in [
        ("R$ 1,5 milhões", Portuguese, "um vírgula cinco milhões de reais"),
        ("R$ 1,5 milhão", Portuguese, "um vírgula cinco milhão de reais"),
        ("R$ 1 mi", Portuguese, "um milhão de reais"),
        ("R$ 2 mi", Portuguese, "dois milhões de reais"),
        ("US$ 1,5 millones", Spanish, "uno coma cinco millones de dólares"),
    ] {
        assert_eq!(says(text, language), words);
    }
    let unclear = read("R$ 1,5 mi", Portuguese).unwrap_err();
    let both = "um vírgula cinco milhão de reais | um vírgula cinco milhões de reais";
    assert_eq!(told(&unclear[0]), both);
}

/// An English number of three or four digits is also said in pairs: a year, a room, a code. No word beside it says which one.
#[test]
fn a_plain_number_has_pairs_or_is_a_quantity() {
    let both = "ten twenty four | one thousand and twenty four";
    for (text, doubt) in [
        ("A page holds 1024 bytes of memory.", both),
        ("It fits in 1024.", both),
        ("It counts until 1024.", both),
        ("Pages have between 1024 and 4096 bytes.", both),
        (
            "In 1945 the soldiers returned.",
            "nineteen forty five | one thousand nine hundred and forty five",
        ),
        ("The war (1914) began.", "nineteen fourteen | one thousand nine hundred and fourteen"),
        ("It has 1500 people.", "fifteen hundred | one thousand five hundred"),
        ("It began in 2005.", "twenty oh five | two thousand and five"),
        ("The room is 110.", "one ten | one hundred and ten"),
        ("The 404 errors.", "four oh four | four hundred and four"),
        ("A 1024-byte page.", "ten twenty four byte | one thousand and twenty four byte"),
        ("It is 007.", "zero zero seven | oh oh seven"),
        ("It is 9.30 now.", "nine point three zero | nine point thirty | nine thirty"),
        ("It is 3.125.", "three point one two five | three point one hundred and twenty five"),
        ("It is 30.14.", "thirty point one four | thirty point fourteen"),
        ("It ended 1–2.", "one to two | one two"),
        ("It is 2–5 of them.", "two to five | two five"),
    ] {
        assert_eq!(told(&read(text, English).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, words) in [
        ("It has 1,024 bytes.", "It has one thousand and twenty four bytes."),
        ("It has 200 pages.", "It has two hundred pages."),
        ("It has 42 pages.", "It has forty two pages."),
        ("It is 3.1 or 0.001.", "It is three point one or zero point zero zero one."),
        ("In May 1968 the students marched.", "In May nineteen sixty eight the students marched."),
        ("On May 2, 2020 it ended.", "On May the second, twenty twenty it ended."),
        ("On May 2nd it ended.", "On May the second it ended."),
        ("It is from mid-1990.", "It is from mid nineteen ninety."),
        ("In the 1990s it ended.", "In the nineteen nineties it ended."),
    ] {
        assert_eq!(says(text, English), words);
    }
}

#[test]
fn a_sign_is_before_each_form_of_a_price() {
    for (text, language, words) in [
        ("≤50¢", Spanish, "como máximo cincuenta centavos"),
        ("~20 €", Spanish, "cerca de veinte euros"),
        ("≤US$ 20", Portuguese, "no máximo vinte dólares"),
    ] {
        assert_eq!(read(text, language).as_deref(), Ok(words));
    }
}

/// `404` is a quantity or a code.
#[test]
fn a_number_with_a_zero_inside_is_a_code_or_a_quantity() {
    for (text, language, doubt) in [
        (
            "O erro 404 apareceu.",
            Portuguese,
            "quatrocentos e quatro | quatrocentas e quatro | quatro zero quatro",
        ),
        ("Tem 101 vírus.", Portuguese, "cento e um | cento e uma | um zero um"),
        ("Hay 105 temas.", Spanish, "ciento cinco | uno cero cinco"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
}

/// An English measure is singular before a noun: "a sixteen gigabyte stick", and "I bought the sixteen gigabyte".
#[test]
fn a_measure_is_singular_or_plural() {
    for (text, doubt) in [
        ("This 16 GB stick is full.", "sixteen gigabyte | sixteen gigabytes"),
        ("It is a 16 GB stick.", "sixteen gigabyte | sixteen gigabytes"),
        ("I bought the 16 GB.", "sixteen gigabyte | sixteen gigabytes"),
        ("Place point a 5 cm from point b.", "five centimetre | five centimetres"),
        ("It costs $5.", "five dollar | five dollars"),
        ("It costs ≤$5.", "at most five dollar | at most five dollars"),
        ("It is a 50¢ stamp.", "fifty cent | fifty cents"),
        ("It costs $3.50.", "three dollar fifty | three dollars and fifty cents"),
        ("The $5 million deal.", "five million dollar | five million dollars"),
        ("Write the kg.", "kilogram | kilograms"),
        ("It is 5 m.", "five metre | five metres | five million | five m"),
        (
            "It is 2½ m.",
            "two and a half metre | two and a half metres | two and a half million | two and a half m",
        ),
        ("It has 5–10 k.", "five to ten thousand | five to ten k"),
        (
            "Go to room 1945 d.",
            "one thousand nine hundred and forty five day | one thousand nine hundred and forty five days | nineteen forty five d | one thousand nine hundred and forty five d",
        ),
        (
            "It rose 25 bps.",
            "twenty five bit per second | twenty five bits per second | twenty five basis point | twenty five basis points",
        ),
    ] {
        assert_eq!(told(&read(text, English).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, words) in [
        ("It is 1 km away.", "It is one kilometre away."),
        ("It costs 5 bn.", "It costs five billion."),
        ("It is 20% salt.", "It is twenty percent salt."),
        ("It has 16 gigabytes.", "It has sixteen gigabytes."),
    ] {
        assert_eq!(says(text, English), words);
    }
    for text in ["Fica no km 5.", "Conte os km."] {
        assert_eq!(
            told(&read(text, Portuguese).unwrap_err()[0]),
            "quilômetro | quilômetros",
            "{text}"
        );
    }
}

/// A sign of one letter after a number is also that letter, in each language: "a turma 5 V". It has the reading of each table
/// that has the sign.
#[test]
fn a_sign_of_one_letter_is_also_the_letter() {
    for (text, language, doubt) in [
        (
            "I live in flat 1 L.",
            English,
            "one litre | one fifty | one the fiftieth | one ell | one l",
        ),
        ("It is 1 m.", English, "one metre | one million | one m"),
        ("It has 5 k.", English, "five thousand | five k"),
        ("Veja o item 5 g do texto.", Portuguese, "cinco gramas | cinco g"),
        ("Tem 200 k.", Portuguese, "duzentos mil | duzentas mil | duzentos k"),
        ("Tem ~1 k.", Portuguese, "cerca de mil | cerca de um k"),
        ("Dura 3 h.", Spanish, "tres horas | tres h"),
        ("A turma 5 A venceu.", Portuguese, "cinco amperes | cinco A"),
        (
            "It has 16 K.",
            English,
            "sixteen kelvin | sixteen kelvins | sixteen thousand | sixteen K",
        ),
        // A sign that is also a word of the language.
        ("En 2020 ha llovido.", Spanish, "dos mil veinte hectáreas | dos mil veinte ha"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, words) in [
        ("Tem 5 mi.", "Tem cinco milhões."),
        ("Tem 1 mi.", "Tem um milhão."),
        ("Tem 5 tri.", "Tem cinco trilhões."),
        ("Mede 5 kΩ e 5 Ω.", "Mede cinco quiloohms e cinco ohms."),
    ] {
        assert_eq!(says(text, Portuguese), words);
    }
}

/// A letter that touches a number is a unit, a name or a short word. `%`, `‰`, `°` and `Ω` are no letters of the alphabet.
#[test]
fn a_letter_that_touches_a_number_is_an_error() {
    for language in LANGUAGES {
        for symbol in units::symbols(language) {
            let text = format!("3{symbol}");
            if units::is_letter(&symbol) {
                let why = told(&read(&text, language).unwrap_err()[0]);
                assert!(why.starts_with("letters that touch a number"), "{text}: {why}");
            } else {
                known(&text, language);
            }
        }
    }
    assert_eq!(
        says("Tem 5kg, 20% e 5Ω às 9h00.", Portuguese),
        "Tem cinco quilogramas, vinte por cento e cinco ohms às nove horas."
    );
}

/// Three numbers with points are a version, and also a date when this date exists.
#[test]
fn a_version_can_be_a_date() {
    for language in LANGUAGES {
        for text in ["19.12.86", "12.19.86", "1.2.10", "29.02.24"] {
            let why = told(&read(text, language).unwrap_err()[0]);
            assert!(why.starts_with("it is a date or a version"), "{text}: {why}");
        }
        for text in ["1.2.3", "31.2.86", "13.13.86", "0.48.10", "1.2.3.10", "v19.12.86"] {
            says(text, language);
        }
    }
}

/// `2:30` is also a ratio or a score, after "às" too.
#[test]
fn an_hour_has_its_mark() {
    for (text, language) in [("Começa às 2:30.", Portuguese), ("Empieza a las 2:30.", Spanish)] {
        let why = told(&read(text, language).unwrap_err()[0]);
        assert!(why.contains("write a time as \"9h30\""), "{text}: {why}");
    }
    assert_eq!(says("Começa às 2h30.", Portuguese), "Começa às duas horas e trinta minutos.");
}

/// A number whose form has a gender is an error, with its forms. No word beside it decides.
#[test]
fn a_number_with_a_gender_is_an_error() {
    for (text, doubt) in [
        ("Há 200 pessoas.", "duzentos | duzentas"),
        ("As 200 casas.", "duzentos | duzentas"),
        ("Temos 4.000.000 de livros.", "quatro milhões de | quatro milhões"),
        ("São 2 as causas.", "dois | duas"),
        ("Comprei 1, 4 ou 5.", "um | uma"),
        ("Na página 200 pessoas assinam.", "duzentos | duzentas"),
        (
            "Em 1938 mulheres votaram.",
            "mil novecentos e trinta e oito | mil novecentas e trinta e oito",
        ),
        ("São 2 da tarde.", "dois | duas"),
        ("Vá à 21.", "vinte e um | vinte e uma"),
        ("São ½ caixa.", "meio | meia"),
        ("São ~200 caixas.", "cerca de duzentos | cerca de duzentas"),
        ("São 200–300 caixas.", "duzentos a trezentos | duzentas a trezentas"),
        ("São 200–1000 caixas.", "duzentos a mil | duzentas a mil"),
        ("São 200 mil caixas.", "duzentos mil | duzentas mil"),
        ("Temos 4.000.000 livros.", "quatro milhões de | quatro milhões"),
    ] {
        assert_eq!(told(&read(text, Portuguese).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, doubt) in [
        ("Hay 200 personas.", "doscientos | doscientas"),
        ("Con 200 compras dos casas.", "doscientos | doscientas"),
        ("Tengo 1 casa.", "un | uno | una"),
        ("Ponen La 1.", "un | uno | una"),
        ("Los 21 guardias.", "veintiún | veintiuno | veintiuna"),
        ("El 1.º capítulo.", "primer | primero"),
        ("Vendió 2 000 000 libros.", "dos millones de | dos millones"),
    ] {
        assert_eq!(told(&read(text, Spanish).unwrap_err()[0]), doubt, "{text}");
    }
    for (language, text) in [(Portuguese, "São 2½."), (Spanish, "Son 2½.")] {
        assert!(matches!(read(text, language).unwrap_err()[0].why, Why::Unread { .. }), "{text}");
    }
}

/// A form of which aula knows all the readings is an error with the words of each one.
#[test]
fn a_form_with_known_readings_has_their_words() {
    for (text, language, doubt) in [
        (
            "On 2/5/2020.",
            English,
            "May the second, twenty twenty | February the fifth, twenty twenty",
        ),
        ("Dr. Lee.", English, "short: Doctor | Drive"),
        ("St. Mary.", English, "short: Saint | Street"),
        ("It is 3 x 4.", English, "three times four | three by four"),
        // Two rules read it.
        ("Use v2 now.", English, "v two | version two"),
        ("São 3x4x5.", Portuguese, "três vezes quatro vezes cinco | três por quatro por cinco"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
    // Only one of the two dates exists, or the two are the same.
    for (text, language, words) in [
        ("On 2/13/2020.", English, "On February the thirteenth, twenty twenty."),
        ("On 5/5/2020.", English, "On May the fifth, twenty twenty."),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// The name of a law is a part of its number. With another word between them, the number is a fraction or a date too.
#[test]
fn a_law_has_its_name_beside_its_number() {
    for (text, language, words) in [
        (
            "Lei Complementar nº 101/2000",
            Portuguese,
            "Lei Complementar número cento e um de dois mil",
        ),
        (
            "Decreto-Lei 200/1967",
            Portuguese,
            "Decreto-Lei duzentos de mil novecentos e sessenta e sete",
        ),
        ("Ley Orgánica 3/2018", Spanish, "Ley Orgánica tres de dos mil dieciocho"),
    ] {
        assert_eq!(says(text, language), words);
    }
    for (text, language) in
        [("O decreto de ontem 200/1967.", Portuguese), ("La ley de ayer 200/1967.", Spanish)]
    {
        assert_eq!(read(text, language).unwrap_err()[0].text, "200/1967", "{text}");
    }
    for year in ["00", "29", "30", "67", "99"] {
        for (law, language) in [("Decreto-Lei", Portuguese), ("Ley", Spanish)] {
            let why = told(&read(&format!("{law} 200/{year}"), language).unwrap_err()[0]);
            assert!(why.starts_with("a year of two digits"), "{law} {year}: {why}");
        }
    }
}

/// The caller has the sound of a word: the step does not read it, and it reads the other words.
#[test]
fn a_given_word_has_no_answer() {
    let text = "As 43 tags usam C++ e 24/7";
    let place = |word: &str| text.find(word).map(|at| at..at + word.len()).unwrap();
    let given = [place("C++"), place("24/7")];
    let words = text_to_words(text, Portuguese, &given).unwrap();
    let words: Vec<_> = words.iter().map(|one| (&text[one.written.clone()], &*one.words)).collect();
    assert_eq!(
        words,
        [("As", "As"), ("43", "quarenta e três"), ("tags", "tags"), ("usam", "usam"), ("e", "e")]
    );
}

/// A text is one sentence. A final mark with more text after it ends the sentence or belongs to a short word.
#[test]
fn a_final_mark_inside_a_text_is_an_error() {
    for (text, part) in [
        ("It ends. Then it starts.", "ends."),
        ("It ends. aula starts.", "ends."),
        ("He said \"Why?\" and left.", "Why?\""),
        ("(It ends.) Then it starts.", "ends.)"),
        ("Wait… now.", "Wait…"),
        ("It is 95. Then 3.", "95."),
        ("Vitamin B. Then go.", "B."),
        ("She said no. 5 came.", "no."),
        ("9. open the file", "9."),
        ("Fica a 43%. a pé.", "43%."),
    ] {
        for language in LANGUAGES {
            let Err(unclear) = read(text, language) else { panic!("{text}") };
            let found = unclear.iter().find(|one| text[one.written.clone()].contains(part));
            let one = found.unwrap_or_else(|| panic!("{text}: {unclear:?}"));
            // "no. 5" has its own message in English.
            if !(text.contains("no. 5") && language == English) {
                assert_eq!((&one.why, &*one.text), (&Why::InnerEnd, without_closing(part)));
            }
        }
    }
    for text in ["Is it 3.14, example.com (why?), or “so!”, xyz?!”", "It ends…", "xyz.”)"]
    {
        for language in LANGUAGES {
            let inner = |one: &Unclear| one.why == Why::InnerEnd;
            assert!(!read(text, language).err().iter().flatten().any(inner), "{text}");
        }
    }
}

/// The mark of a word whose sounds the caller has is a part of the word. A mark after the word is not.
#[test]
fn the_point_of_a_given_word_ends_nothing() {
    let text = "He met Dr. Lee.";
    assert!(text_to_words(text, English, std::slice::from_ref(&(7..10))).is_ok());
    let unclear = text_to_words(text, English, std::slice::from_ref(&(7..9))).unwrap_err();
    assert_eq!((&*unclear[0].text, &unclear[0].why), ("Dr.", &Why::InnerEnd));
}

/// The two ways to write the first letter of `form`.
fn two_cases(form: &str) -> [String; 2] {
    let (first, rest) = form.split_at(form.chars().next().unwrap().len_utf8());
    [first.to_lowercase() + rest, first.to_uppercase() + rest]
}

/// Each form of the two lists, in each place. The error has each full word, and the step reads that word.
#[test]
fn a_short_form_is_an_error_with_each_full_word() {
    for language in LANGUAGES {
        let facts = Facts::of(language);
        let lists = [(facts.short, false), (facts.pointed, true)];
        for (list, is_pointed) in lists {
            let forms =
                list.iter().flat_map(|(ways, full)| ways.split(',').map(move |w| (w, full)));
            for (form, full) in
                forms.flat_map(|(way, full)| two_cases(way).map(|form| (form, full)))
            {
                let check = |written: &str, end: &str| {
                    for (before, after) in [("", " xyz"), ("xyz (", "), xyz"), ("xyz ", "")] {
                        let text = format!("{before}{written}{after}");
                        let unclear = read(&text, language).expect_err(&text);
                        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
                        assert_eq!(one.text, format!("{form}{end}"), "{text}");
                        let Why::Short { full: words, word, has_rest } = &one.why else {
                            panic!("{text}: {one:?}")
                        };
                        assert_eq!(*has_rest, after.contains("xyz"), "{text}");
                        let said = words.iter().chain(word).map(|word| word.to_lowercase());
                        let mut said: Vec<_> = said.collect();
                        said.dedup();
                        let mut want: Vec<_> = full.split('|').map(str::to_lowercase).collect();
                        if is_pointed && !want.contains(&form.to_lowercase()) {
                            want.push(form.to_lowercase());
                        }
                        assert_eq!(said, want, "{text}");
                        for word in words {
                            assert_eq!(says(word, language), *word, "{text}");
                        }
                    }
                };
                check(&format!("{form}."), ".");
                if is_pointed {
                    // `ms` is also the sign of a unit.
                    let text = format!("xyz {form} xyz");
                    if units::unit(&form, language).is_none() {
                        assert_eq!(says(&text, language), text);
                    }
                } else {
                    check(&form, "");
                }
            }
        }
    }
    for (text, language, why) in [
        ("Mr Lee came.", English, "short: Mister"),
        ("Ask Dr. Lee.", English, "short: Doctor | Drive"),
        ("Gen. Lee came.", English, "short: General | Gen"),
        ("This is modern art.", English, "short: article | art"),
        ("chess-club dot ie", English, "short: that is | ie"),
        ("O mar.", Portuguese, "short: março | mar"),
        ("Son las 9 a. m. en punto.", Spanish, "short: AM"),
        ("Vive en EE. UU. ahora.", Spanish, "short: Estados Unidos"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), why);
    }
    for (text, language, part, form) in [
        ("He joined the U.S. Army.", English, "U.S.", "US"),
        ("He lives in the U.S.", English, "U.S.", "US"),
        ("J.K. Rowling wrote it.", English, "J.K.", "JK"),
        ("Fica nos E.U.A. hoje.", Portuguese, "E.U.A.", "EUA"),
    ] {
        let unclear = read(text, language).unwrap_err();
        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
        assert_eq!(one.text, part, "{text}");
        assert!(told(one).ends_with(&format!("write {form:?}")), "{text}: {}", told(one));
    }
    // A word or a letter of the language, at the end of its sentence.
    for (text, language) in [
        ("Eat vitamin B.", English),
        ("Ella dijo que no.", Spanish),
        ("Tome vitamina B.", Portuguese),
    ] {
        assert_eq!(says(text, language), text);
    }
}

#[test]
fn an_error_has_the_place_of_its_text() {
    let unclear = text_to_words("Open (24/7), or cafe\u{301} 10-20.", English, &[]).unwrap_err();
    let places: Vec<_> = unclear.iter().map(|one| (one.written.clone(), &*one.text)).collect();
    assert_eq!(places, [(5..12, "24/7"), (23..29, "10-20")]);
}

/// The tables of the README are those of the code.
#[test]
fn the_documentation_has_the_tables() {
    let names = |languages: &[Language]| match languages {
        [English, Portuguese, Spanish] => "all".to_string(),
        some => some
            .iter()
            .map(|language| ["en", "pt", "es"][*language as usize])
            .collect::<Vec<_>>()
            .join(" "),
    };
    let mut table =
        String::from("| Form | Languages | Written | Words |\n| --- | --- | --- | --- |\n");
    for form in FORMS {
        let (_, written, words) = form.example;
        let words = words.replace(" | ", "; or ");
        table +=
            &format!("| {} | {} | `{written}` | {words} |\n", form.name, names(form.languages));
    }
    let mut refused =
        String::from("| Written | Languages | Why it is refused |\n| --- | --- | --- |\n");
    for one in REFUSED.iter().filter(|one| !one.example.is_empty()) {
        refused +=
            &format!("| `{}` | {} | {} |\n", one.example, names(one.languages), one.refusal.reason);
    }
    let documentation: String = include_str!("lib.rs")
        .lines()
        .filter_map(|line| line.strip_prefix("//!"))
        .map(|line| line.strip_prefix(' ').unwrap_or(line).to_string() + "\n")
        .collect();
    for table in [table, refused] {
        assert!(documentation.contains(&table), "The crate doc needs this table:\n{table}");
    }
}

/// A symbol that is the name of its unit is a word of the author: "16 bit" is no "16 bits". A sign gets its word: "16 GB".
#[test]
fn a_unit_that_is_a_word_stays_itself() {
    let mut words = vec![];
    for language in LANGUAGES {
        for symbol in units::symbols(language) {
            let unit = units::unit(&symbol, language).unwrap();
            if symbol != unit.one && symbol != unit.many {
                continue;
            }
            for number in ["1", "2", "16", "2,000,000", "1–2"] {
                let text = format!("{number} {symbol}");
                let Ok(said) = read(&text, language) else { continue };
                assert_eq!(said.rsplit(' ').next(), Some(&*symbol), "{text}");
            }
            words.push((language, symbol));
        }
    }
    let want = [(English, "bar"), (English, "bit"), (Portuguese, "mol"), (Portuguese, "bar")];
    let want = want.into_iter().chain([(Portuguese, "bit"), (Spanish, "mol")]);
    let want = want.chain([(Spanish, "bar"), (Spanish, "bit")]);
    assert_eq!(words, want.map(|(language, one)| (language, one.to_string())).collect::<Vec<_>>());
    for (text, language, words) in [
        ("bf16 is another 16 bit format.", English, "bf sixteen is another sixteen bit format."),
        ("8 bit integers, 64 bit floats", English, "eight bit integers, sixty four bit floats"),
        ("2½ bit", English, "two and a half bit"),
        ("16 bits", English, "sixteen bits"),
        ("Um formato de 16 bit a 5 bar.", Portuguese, "Um formato de dezesseis bit a cinco bar."),
        ("Un formato de 16 bit a 5 bar.", Spanish, "Un formato de dieciséis bit a cinco bar."),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// A word has its hyphens and its apostrophes in any place, in each form that has a word.
#[test]
fn an_apostrophe_beside_a_hyphen_is_in_the_word() {
    for language in LANGUAGES {
        for text in
            ["a man-o'-war comes", "Will-o’-the-wisp", "rock-'n'-roll", "(cat-o'-nine-tails)"]
        {
            assert_eq!(says(text, language), text);
        }
    }
    for (text, words) in [
        ("man-o'-war-12", "man o' war twelve"),
        ("a 3-man-o'-war fleet", "a three man o' war fleet"),
        ("a 19th-man-o'-war", "a nineteenth man o' war"),
        ("Friday-the-13th", "Friday the thirteenth"),
        ("β-man-o'-war", "beta man-o'-war"),
        ("rock-'n'-roll&jazz", "rock-'n'-roll and jazz"),
    ] {
        assert_eq!(says(text, English), words);
    }
}

/// Only a form of a price has a `$` with words.
#[test]
fn a_dollar_sign_is_in_a_price_or_it_is_an_error() {
    for text in ["$.50", "$P_t$", "$x$", "$HOME", "$", "5$", "CA$", "$5/$6"] {
        for language in LANGUAGES {
            let unclear = read(&format!("({text}),"), language).unwrap_err();
            let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
            assert_eq!(one.text, text);
            assert!(told(one).starts_with("`$` is not in a price"), "{text}: {}", told(one));
        }
    }
    // The words beside a `$` decide nothing: each one is an error of its own.
    let unclear = read("It was $.50, and now it is $.75.", English).unwrap_err();
    assert_eq!(unclear.iter().map(|one| &*one.text).collect::<Vec<_>>(), ["$.50", "$.75"]);
}

/// A correct Roman number in capital letters asks, and the English `I` only after a word with a capital letter.
#[test]
fn a_roman_number_is_the_choice_of_the_author() {
    for (text, language, readings) in [
        ("Napoleon III ruled.", English, "three | the third | eye eye eye | iii"),
        ("George V's crown.", English, "five's | the fifth's | vee's | v's"),
        ("George V'll come.", English, "five'll | the fifth'll | vee'll | v'll"),
        (
            "It was George V--the king.",
            English,
            "five — the | the fifth — the | vee — the | v — the",
        ),
        ("An X-ray is here.", English, "ten-ray | the tenth-ray | ex-ray | x-ray"),
        (
            "A MIX is here.",
            English,
            "one thousand and nine | the one thousand and ninth | em eye ex | mix",
        ),
        (
            "The DIV element.",
            English,
            "five hundred and four | the five hundred and fourth | dee eye vee | div",
        ),
        (
            "D'Angelo sang.",
            English,
            "five hundred'Angelo | the five hundredth'Angelo | dee'Angelo | d'Angelo",
        ),
        (
            "The DC-10 flew.",
            English,
            "six hundred ten | the six hundredth ten | dee see ten | dc ten",
        ),
        (
            "The β-D form.",
            English,
            "beta five hundred | beta the five hundredth | beta dee | beta d",
        ),
        (
            "A 3-CD set.",
            English,
            "three four hundred | three the four hundredth | three see dee | three cd",
        ),
        (
            "Read V&VI now.",
            English,
            "five and six | the fifth and the sixth | vee and vee eye | v and vi",
        ),
        (
            "A V-V-V-V-V-V-V.",
            English,
            "five-five-five-five-five-five-five | the fifth-the fifth-the fifth-the fifth-the fifth-the fifth-the fifth | vee-vee-vee-vee-vee-vee-vee | v-v-v-v-v-v-v",
        ),
        (
            "Open V8-V.json now.",
            English,
            "V eight five dot json | V eight the fifth dot json | V eight vee dot json | V eight v dot json",
        ),
        ("O século XIX.", Portuguese, "dezenove | décimo nono | décima nona | xis i xis | xix"),
        ("Carlos I reinou.", Portuguese, "um | primeiro | primeira | i"),
        ("Es MM.", Spanish, "dos mil | dosmilésimo | dosmilésima | eme eme | mm"),
        ("King George I ruled.", English, "one | the first | I"),
        ("King \"George\" I ruled.", English, "one | the first | I"),
        ("King Łukasz I ruled.", English, "one | the first | I"),
        ("World War I's end.", English, "one's | the first's | I's"),
        ("World War I-era songs.", English, "one-era | the first-era | I-era"),
        ("The World-War-I songs.", English, "World-War-one | World-War-the first | World-War-I"),
        ("At 9:30 PM I left.", English, "one | the first | I"),
        ("Then I left.", English, "one | the first | I"),
    ] {
        let unclear = read(text, language).unwrap_err();
        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
        assert_eq!(told(one), readings, "{text}");
    }
    let unclear = text_to_words("King Louis I ruled.", English, std::slice::from_ref(&(5..10)));
    assert_eq!(told(&unclear.unwrap_err()[0]), "one | the first | I");
    for (text, words) in [
        ("The V8 has it.", "The V eight has it."),
        ("The X11 has it.", "The X eleven has it."),
        ("In COVID-19 times.", "In COVID nineteen times."),
        ("In Paris, I saw x and v.", "In Paris, I saw x and v."),
        ("He saw “Paris,” I know.", "He saw “Paris,” I know."),
    ] {
        assert_eq!(says(text, English), words);
    }
    // No row reads it.
    assert!(read("The V8-V is here.", English).is_err());
    let unclear = read("A turma 5 V venceu.", Portuguese).unwrap_err();
    let readings = "cinco volts | cinco cinco | cinco quinto | cinco quinta | cinco vê | cinco v";
    assert_eq!(told(&unclear[0]), readings);
}
