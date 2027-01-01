//! The tests run on the table: each row, each value of a row, and each form that an error proposes.

use std::ops::Range;

use crate::Language::{self, English, Portuguese, Spanish};
use crate::around::{REMOVALS, Removal};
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

/// Each value of the rows with a list: a unit, a currency, a month, an hour, a short word, a letter, a sign.
#[test]
fn each_value_of_each_row() {
    for language in LANGUAGES {
        let facts = Facts::of(language);
        for symbol in units::symbols(language) {
            let text = format!("3 {symbol}");
            if units::is_letter_or_word(&symbol, language) {
                assert!(read(&text, language).is_err(), "{text}");
            } else {
                says(&text, language);
            }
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
                format!("28 {month} 1999")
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
        texts.extend(facts.abbreviations.iter().map(|(short, _)| (*short).to_string()));
        // What the error of a short word proposes.
        texts.extend(facts.short_words.iter().map(|(_, said)| (*said).to_string()));
        texts.extend(facts.labels.iter().map(|(label, _)| format!("{label} 105")));
        texts.extend(GREEK.iter().flat_map(|(letters, _)| letters.chars()).map(String::from));
        texts.extend(
            FRACTIONS.iter().flat_map(|(sign, slash, _)| [sign.to_string(), format!("2 {slash}")]),
        );
        texts.extend(SIGNS_BEFORE.iter().map(|sign| format!("{sign}5")));
        for text in texts {
            says(&text, language);
        }
    }
}

/// The names of the units that are not the prefix and the unit side by side.
#[test]
fn a_prefix_joins_its_unit() {
    for (text, language, words) in [
        ("5 kΩ", English, "five kilohms"),
        ("5 MΩ", English, "five megohms"),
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
                            let words = all.iter().map(|one| one.words.as_ref().ok());
                            Some((one.around.text, words.collect::<Vec<_>>()))
                        }
                        Said::Message(_) => None,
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

/// A factorial has a number or a small letter. After a capital, `!` ends the sentence.
#[test]
fn a_loud_end_after_a_capital_is_no_factorial() {
    for (text, language) in [
        ("Press Z!", English),
        ("Look at plan B!", English),
        ("Aperte Z!", Portuguese),
        ("Pulsa Z!", Spanish),
    ] {
        assert_eq!(says(text, language), text);
    }
    for (text, part) in [("It is 5!", "5"), ("It is n!", "n")] {
        let unclear = read(text, English).unwrap_err();
        assert_eq!((unclear.len(), &*unclear[0].text), (1, part));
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
        ("(±2 °C), 12× and ½.", "(plus or minus two degrees Celsius), twelve times and half."),
        (
            "(9.81 m/s²) on 5 km².",
            "(nine point eight one metres per second squared) on five square kilometres.",
        ),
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

/// A word of small letters has the same words alone and in each sentence. Two things are no words, and are not in this test:
/// an abbreviation, and the sign of a unit, a scale or an hour, which belongs to its number (`5 km`, `$5 bn`,
/// `9 am`).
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
    let short = "a e o y I n x log tan sin sen cos tg ln exp lg pi";
    for language in LANGUAGES {
        let facts = Facts::of(language);
        let mut texts: Vec<_> = sentences(language).split(". ").map(str::to_string).collect();
        texts.extend(
            FORMS
                .iter()
                .filter(|form| form.example.0 == language)
                .map(|form| form.example.1.to_string()),
        );
        for word in facts.function_words.split_whitespace().chain(short.split(' ')) {
            let beside = ["a", "e", "o", "y", "I", "n", "x", "5", "β"];
            texts.extend(beside.map(|one| format!("{one} {word} {one}")));
        }
        for text in texts {
            // A number with no noun can be an error.
            let Ok(spoken) = text_to_words(&text, language, &[]) else { continue };
            for form in spoken {
                let written = &text[form.written.clone()];
                let number = written.contains(|c: char| c.is_ascii_digit());
                let said: Vec<_> = form.words.split_whitespace().map(crate::marks::plain).collect();
                for raw in written.split(' ') {
                    let word = crate::marks::plain(raw);
                    let short =
                        facts.abbreviation(raw).or_else(|| find(facts.labels, raw)).is_some();
                    let sign = facts.scales.iter().any(|(scale, _)| *scale == word)
                        || units::unit(word, language).is_some()
                        || matches!(word, "am" | "pm");
                    if !word.chars().all(char::is_lowercase)
                        || word.is_empty()
                        || short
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

/// An English number of four digits is a year or a quantity. A word such as "in" makes it a year, when it counts no noun.
#[test]
fn a_plain_number_is_a_year_or_a_quantity() {
    let both = "ten twenty four | one thousand and twenty four";
    for (text, doubt) in [
        ("A page holds 1024 bytes of memory.", both),
        ("In 1024 bytes there is a header.", both),
        ("The limit is 1024.", both),
        ("The limit is 1024 percent.", both),
        ("1024 was a good year.", both),
        ("The 1024 elections.", both),
        ("A 1024-byte page.", "ten twenty four byte | one thousand and twenty four byte"),
        (
            "Pages of 1024–1026 bytes.",
            "ten twenty four to ten twenty six | one thousand and twenty four to one thousand and twenty six",
        ),
    ] {
        assert_eq!(told(&read(text, English).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, words) in [
        ("In 1945 the soldiers returned.", "In nineteen forty five the soldiers returned."),
        ("After 1990, prices had doubled.", "After nineteen ninety, prices had doubled."),
        ("In May 1968 the students marched.", "In May nineteen sixty eight the students marched."),
        ("Between 1914 and 1918.", "Between nineteen fourteen and nineteen eighteen."),
        ("The war (1914) began.", "The war (nineteen fourteen) began."),
        ("It has 1500 people.", "It has fifteen hundred people."),
        ("It has 1,024 bytes.", "It has one thousand and twenty four bytes."),
    ] {
        assert_eq!(says(text, English), words);
    }
}

/// `404` is a quantity or a code. A quantity counts a noun.
#[test]
fn a_number_with_a_zero_inside_is_a_code_or_a_quantity() {
    for (text, language, doubt) in [
        ("404 means the page is gone.", English, "four hundred and four | four oh four"),
        ("The error is 404.", English, "four hundred and four | four oh four"),
        ("O erro 404 apareceu.", Portuguese, "quatrocentos e quatro | quatro zero quatro"),
        ("El error 404 apareció.", Spanish, "cuatrocientos cuatro | cuatro cero cuatro"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, language, words) in [
        ("It has 404 pages.", English, "It has four hundred and four pages."),
        ("Tem 404 vírus.", Portuguese, "Tem quatrocentos e quatro vírus."),
        ("Lê 404 páginas.", Portuguese, "Lê quatrocentas e quatro páginas."),
        ("The error is 400.", English, "The error is four hundred."),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// An English measure is singular before a noun and plural in each other place. No grammar says if the next word is a noun.
#[test]
fn a_measure_before_a_noun_is_singular_or_plural() {
    for (text, doubt) in [
        ("This 16 GB stick is full.", "sixteen gigabyte | sixteen gigabytes"),
        ("The $5 bill is old.", "five dollar | five dollars"),
        ("The $5 million deal.", "five million dollar | five million dollars"),
        ("It is 5 km long walk.", "five kilometre | five kilometres"),
        ("Write the kg.", "kilogram | kilograms"),
    ] {
        assert_eq!(told(&read(text, English).unwrap_err()[0]), doubt, "{text}");
    }
    for (text, words) in [
        ("It is a 16 GB stick.", "It is a sixteen gigabyte stick."),
        ("It is a $5 bill.", "It is a five dollar bill."),
        ("It is a 2½ km walk.", "It is a two and a half kilometre walk."),
        ("It costs $5.", "It costs five dollars."),
        ("It is $2 per $100 of debt.", "It is two dollars per one hundred dollars of debt."),
        ("It holds forty kWh of energy.", "It holds forty kilowatt hours of energy."),
        ("It is 5 km long.", "It is five kilometres long."),
        ("It is 5 km from here.", "It is five kilometres from here."),
        ("It is 1 km walk.", "It is one kilometre walk."),
        ("It is 20% salt.", "It is twenty percent salt."),
    ] {
        assert_eq!(says(text, English), words);
    }
}

/// An hour has a feminine article. With no article, `2:30` is also a ratio.
#[test]
fn an_hour_has_its_article() {
    for (text, language, words) in [
        ("Começa às 2:30.", Portuguese, "Começa às duas e trinta."),
        ("Das 9:30 às 10:00.", Portuguese, "Das nove e trinta às dez horas."),
        ("Empieza a las 8:30.", Spanish, "Empieza a las ocho y treinta."),
        ("Empieza a la 1:15.", Spanish, "Empieza a la una y quince."),
    ] {
        assert_eq!(says(text, language), words);
    }
    for (text, language) in [("É de 2:30.", Portuguese), ("Es de 3:16.", Spanish)] {
        assert!(told(&read(text, language).unwrap_err()[0]).contains("a ratio"), "{text}");
    }
}

/// Each grammar reason makes its own example clear: without the reason, the example has a second reading.
#[test]
fn each_removal_makes_its_example_clear() {
    for (at, removal) in REMOVALS.iter().enumerate() {
        let (language, text, words) = removal.example;
        assert_eq!(says(text, language), words, "{}", removal.reason);
        let written: Vec<_> = text.split(' ').collect();
        let removed = (0..written.len()).any(|first| {
            let line = written[first..].join(" ");
            let table = Table::of(language);
            table.rows.iter().any(|row| {
                let Some(readings) = crate::readings(row, &line, &written, first) else {
                    return false;
                };
                let (around, readings) = readings;
                readings.iter().any(|one| {
                    REMOVALS
                        .iter()
                        .enumerate()
                        .all(|(other, removal)| (other == at) == (removal.impossible)(&around, one))
                })
            })
        });
        assert!(removed, "{}", removal.reason);
    }
}

/// A number whose form depends on a gender that the text does not give is an error, with the two forms.
#[test]
fn a_number_with_no_known_noun_is_an_error() {
    let unclear = |text, language| {
        let unclear = read(text, language).unwrap_err();
        unclear.into_iter().map(|one| (one.text.clone(), told(&one))).collect::<Vec<_>>()
    };
    for (text, number, masculine, feminine) in [
        ("Entre as pessoas, 200 votaram.", "200", "duzentos", "duzentas"),
        ("São 2 as causas.", "2", "dois", "duas"),
        ("Foram 1.500 as vítimas.", "1.500", "mil e quinhentos", "mil e quinhentas"),
        ("A célula se divide em 2.", "2", "dois", "duas"),
        // A noun with two genders: "o caixa" and "a caixa".
        ("Há 200 caixas eletrônicos.", "200", "duzentos", "duzentas"),
        ("São ½ caixa.", "½", "meio", "meia"),
        // One noun for men and women, and an adjective that aula does not know before the noun.
        ("Temos 2 pacientes grávidas.", "2", "dois", "duas"),
        ("Há 200 estudantes.", "200", "duzentos", "duzentas"),
        ("São 200 atuais vagas.", "200", "duzentos", "duzentas"),
        // All the words of the form, and not only those of the number.
        ("São ~200 caixas.", "~200", "cerca de duzentos", "cerca de duzentas"),
        ("São 100–200 caixas.", "100–200", "cem a duzentos", "cem a duzentas"),
        ("São 200 mil caixas.", "200 mil", "duzentos mil", "duzentas mil"),
    ] {
        assert_eq!(
            unclear(text, Portuguese),
            [(number.to_string(), format!("{masculine} | {feminine}"))]
        );
    }
    for (text, number, masculine, feminine) in [
        ("Entre las personas, 200 votaron.", "200", "doscientos", "doscientas"),
        ("Fueron 1500 las víctimas.", "1500", "mil quinientos", "mil quinientas"),
        ("El equipo 1 marca.", "1", "uno", "una"),
        ("Hay 200 guardias.", "200", "doscientos", "doscientas"),
        ("Los 21 guardias.", "21", "veintiún", "veintiuno"),
        ("El 1.º llegó tarde.", "1.º", "primer", "primero"),
    ] {
        assert_eq!(
            unclear(text, Spanish),
            [(number.to_string(), format!("{masculine} | {feminine}"))]
        );
    }
}

/// A form of which aula knows all the readings is an error with the words of each one.
#[test]
fn a_form_with_known_readings_has_their_words() {
    for (text, language, doubt) in [
        (
            "On 2/5/2020.",
            English,
            "the second of May twenty twenty | the fifth of February twenty twenty",
        ),
        ("Dr. Lee.", English, "Doctor | Drive"),
        ("St. Mary.", English, "Saint | Street"),
        ("It is 3 x 4.", English, "three times four | three by four"),
        // Two rules read it.
        ("Use v2 now.", English, "v two | version two"),
        ("São 3x4x5.", Portuguese, "três vezes quatro vezes cinco | três por quatro por cinco"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
    // Only one of the two dates exists, or the two are the same.
    for (text, language, words) in [
        ("On 2/13/2020.", English, "On the thirteenth of February twenty twenty."),
        ("On 5/5/2020.", English, "On the fifth of May twenty twenty."),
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
        ("Decreto-Lei 200/67", Portuguese, "Decreto-Lei duzentos de sessenta e sete"),
        ("Ley Orgánica 3/2018", Spanish, "Ley Orgánica tres de dos mil dieciocho"),
    ] {
        assert_eq!(says(text, language), words);
    }
    for (text, language) in
        [("O decreto de ontem 200/1967.", Portuguese), ("La ley de ayer 200/1967.", Spanish)]
    {
        assert_eq!(read(text, language).unwrap_err()[0].text, "200/1967", "{text}");
    }
}

/// The noun, an article or the form of the text gives the gender.
#[test]
fn the_text_gives_the_gender() {
    for (text, language, words) in [
        ("200 mulheres e 21 livros", Portuguese, "duzentas mulheres e vinte e um livros"),
        ("1 em cada 3 pessoas", Portuguese, "uma em cada três pessoas"),
        ("as outras 200 chegaram às 2", Portuguese, "as outras duzentas chegaram às duas"),
        (
            "página 21, de 1 a 22, e 1, 2, 3.",
            Portuguese,
            "página vinte e um, de um a vinte e dois, e um, dois, três.",
        ),
        ("Em 1822, o livro.", Portuguese, "Em mil oitocentos e vinte e dois, o livro."),
        ("½ xícara e ½ quilo", Portuguese, "meia xícara e meio quilo"),
        ("½ taza y ½ kilo", Spanish, "media taza y medio kilo"),
        (
            "1 aula, 21 personas y 1001 noches",
            Spanish,
            "un aula, veintiuna personas y mil una noches",
        ),
        ("21 o 22 años, a la 1", Spanish, "veintiuno o veintidós años, a la una"),
        ("200 mil personas", Spanish, "doscientas mil personas"),
        ("os 200 caixas eletrônicos", Portuguese, "os duzentos caixas eletrônicos"),
        ("as 200 caixas de leite", Portuguese, "as duzentas caixas de leite"),
        ("os 200 atletas", Portuguese, "os duzentos atletas"),
        ("as 200 atletas", Portuguese, "as duzentas atletas"),
        ("Tengo 1 casa.", Spanish, "Tengo una casa."),
        ("Ella compró 1 casa.", Spanish, "Ella compró una casa."),
        ("Tenho 1 marca.", Portuguese, "Tenho uma marca."),
        // "de" after a round number of millions.
        ("Temos 4.000.000 containers.", Portuguese, "Temos quatro milhões de containers."),
        (
            "São 2.000.000–3.000.000 novos livros.",
            Portuguese,
            "São dois milhões a três milhões de novos livros.",
        ),
        ("Temos 1.000.000.000 livros.", Portuguese, "Temos um bilhão de livros."),
        ("Temos 2.500.000 livros.", Portuguese, "Temos dois milhões e quinhentos mil livros."),
        ("Temos 4.000.000 de livros.", Portuguese, "Temos quatro milhões de livros."),
        ("Entre nós, 4.000.000 votaram.", Portuguese, "Entre nós, quatro milhões votaram."),
        ("São 4.000.000, sem livros.", Portuguese, "São quatro milhões, sem livros."),
        ("Vendió 2 000 000 libros.", Spanish, "Vendió dos millones de libros."),
        ("Vendió 2.000.000.000 libros.", Spanish, "Vendió dos mil millones de libros."),
        ("Vendió 2.500.000 libros.", Spanish, "Vendió dos millones quinientos mil libros."),
        ("200 índices nas tabelas", Portuguese, "duzentos índices nas tabelas"),
        (
            "200 novas vagas e 200 grandes praças",
            Portuguese,
            "duzentas novas vagas e duzentas grandes praças",
        ),
        (
            "200 computadores e 200 eleitores",
            Portuguese,
            "duzentos computadores e duzentos eleitores",
        ),
        ("200 praças e 200 threads", Portuguese, "duzentas praças e duzentas threads"),
        ("200 cabezas y 200 baterías", Spanish, "doscientas cabezas y doscientas baterías"),
        (
            "los 200 guardias y las 200 guardias",
            Spanish,
            "los doscientos guardias y las doscientas guardias",
        ),
        ("el 1.º capítulo, el 1.º de mayo", Spanish, "el primer capítulo, el primero de mayo"),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// The caller has the sound of a word: the step does not read it, and it is still the noun of a number.
#[test]
fn a_given_word_has_no_answer() {
    let text = "200 tags usam C++ e 24/7";
    let place = |word: &str| text.find(word).map(|at| at..at + word.len()).unwrap();
    let given = [place("C++"), place("24/7")];
    let words = text_to_words(text, Portuguese, &given).unwrap();
    let words: Vec<_> = words.iter().map(|one| (&text[one.written.clone()], &*one.words)).collect();
    assert_eq!(words, [("200", "duzentas"), ("tags", "tags"), ("usam", "usam"), ("e", "e")]);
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
        ("It is 9.5. Then 3.", "9.5."),
        ("Vitamin C. Then go.", "C."),
        ("She said no. 5 came.", "no."),
        ("9. open the file", "9."),
        ("Fica a 43 min. a pé.", "min."),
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

/// Each short word with its point is an error in each place, with the word to write.
#[test]
fn a_short_word_with_its_point_is_an_error() {
    for language in LANGUAGES {
        for (short, said) in Facts::of(language).short_words {
            for text in
                [format!("{short} xyz"), format!("xyz ({short}), xyz"), format!("xyz {short}")]
            {
                let unclear = read(&text, language).unwrap_err();
                let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
                assert_eq!(one.text, *short, "{text}");
                assert!(told(one).ends_with(&format!("\nwrite {said:?}")), "{text}: {}", told(one));
            }
        }
    }
    for (text, language, part, form) in [
        ("He joined the U.S. Army.", English, "U.S.", "US"),
        ("He lives in the U.S.", English, "U.S.", "US"),
        ("J.K. Rowling wrote it.", English, "J.K.", "JK"),
        ("Fica nos E.U.A. hoje.", Portuguese, "E.U.A.", "EUA"),
        ("Son las 9 a. m. en punto.", Spanish, "a. m.", "AM"),
        ("Vive en EE. UU. ahora.", Spanish, "EE. UU.", "Estados Unidos"),
    ] {
        let unclear = read(text, language).unwrap_err();
        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
        assert_eq!(one.text, part, "{text}");
        assert!(told(one).ends_with(&format!("write {form:?}")), "{text}: {}", told(one));
    }
    // A word or a letter of the language, at the end of its sentence.
    for (text, language) in [
        ("He said no.", English),
        ("No.", English),
        ("This is modern art.", English),
        ("Eat vitamin C.", English),
        ("Ella dijo que no.", Spanish),
        ("Tome vitamina C.", Portuguese),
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

/// The same endings are in `tools/nouns.py`, which writes only the nouns that they do not give.
#[test]
fn the_endings_are_those_of_the_noun_lists() {
    let tool = include_str!("../tools/nouns.py");
    for language in [Portuguese, Spanish] {
        for (ends, _) in Facts::of(language).gender.endings {
            assert!(tool.contains(&format!("\"{ends}\"")), "{ends}");
        }
    }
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
    let mut removals = String::from("| Reason | Text | Words |\n| --- | --- | --- |\n");
    for Removal { reason, example: (_, text, words), .. } in REMOVALS {
        removals += &format!("| {reason} | {text} | {words} |\n");
    }
    let documentation: String = include_str!("lib.rs")
        .lines()
        .filter_map(|line| line.strip_prefix("//!"))
        .map(|line| line.strip_prefix(' ').unwrap_or(line).to_string() + "\n")
        .collect();
    for table in [table, refused, removals] {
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
            for number in ["1", "2", "16"] {
                let text = format!("{number} {symbol}");
                assert!(says(&text, language).ends_with(&format!(" {symbol}")), "{text}");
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
        ("2½ bit, 8–16 bit", English, "two and a half bit, eight to sixteen bit"),
        ("16 bits at 8 bit/s", English, "sixteen bits at eight bits per second"),
        ("a 16 GB stick, 5 kbit", English, "a sixteen gigabyte stick, five kilobits"),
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
