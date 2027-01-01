//! The tests run on the table: each row, each value of a row, and each form that an error proposes.

use std::ops::Range;

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{FRACTIONS, Facts, GREEK, SIGNS_BEFORE, find};
use crate::forms::{FORMS, Table, WORDS};
use crate::unclear::{REFUSALS, REFUSED};
use crate::{Unclear, Why, sentence_starts, text_to_words, units};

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
    }
}

#[track_caller]
fn says(text: &str, language: Language) -> String {
    let said = read(text, language).unwrap_or_else(|errors| panic!("{text}: {errors:?}"));
    let word = |c: char| c.is_alphabetic() || " .,;:!?…'’-—\"“”()«»¿¡".contains(c);
    assert!(said.chars().all(word) && !said.is_empty(), "{text}: {said}");
    said
}

/// The examples of the documentation are true.
#[test]
fn the_example_of_each_row() {
    for form in FORMS {
        let (language, written, words) = form.example;
        assert!(form.languages.contains(&language), "{}", form.name);
        assert_eq!(says(written, language), words, "{}", form.name);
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
        let short = facts.abbreviations.iter().chain(facts.last_abbreviations);
        texts.extend(short.map(|(short, _)| (*short).to_string()));
        for (title, words) in facts.titles {
            assert_eq!(says(&format!("{title} Lee"), language), format!("{words} Lee"));
        }
        texts.extend(facts.labels.iter().map(|(label, _)| {
            if *label == "s." { "s. XIX".into() } else { format!("{label} 105") }
        }));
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

/// No two rows read one text in two ways: the order of the table has no meaning.
#[test]
fn no_two_rows_read_one_text() {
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
                let found = crate::answers(table, &text, &written, 0);
                let longest = found.iter().map(|one| one.length).max();
                let same =
                    found.iter().filter(|one| Some(one.length) == longest && one.name != WORDS);
                let mut words: Vec<_> =
                    same.filter_map(|one| Some((one.name, one.words.as_ref().ok()?))).collect();
                words.dedup_by(|a, b| a.1 == b.1);
                if words.len() > 1 {
                    wrong.push(format!("{text}: {words:?}"));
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
        ("9:00 a.m. on Monday", English, "nine AM on Monday"),
        ("9:05pm", English, "nine oh five PM"),
        ("às 14h30", Portuguese, "às catorze horas e trinta minutos"),
        ("a las 14h30", Spanish, "a las catorce horas y treinta minutos"),
        ("de 9:30–10:00 h", Spanish, "de nueve y treinta a diez horas"),
        ("a las 9:30 a. m.", Spanish, "a las nueve y treinta a eme."),
    ] {
        assert_eq!(says(text, language), words);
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

/// A word of small letters has the same words alone and in each sentence. Two things are no words, and are not in this test:
/// an abbreviation with a point, and the sign of a unit, a scale or an hour, which belongs to its number (`5 km`, `$5 bn`,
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
        let mut texts = vec![sentences(language).to_string()];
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
                        || raw.ends_with('.') && short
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

/// "1024 bytes" is a year or a quantity. A word before it, or a round number, makes it clear.
#[test]
fn a_plain_number_is_a_year_or_a_quantity() {
    for (text, doubt) in [
        ("A page holds 1024 bytes of memory.", "ten twenty four | one thousand and twenty four"),
        (
            "It has 1536 fast cores.",
            "fifteen thirty six | one thousand five hundred and thirty six",
        ),
        ("By 1990 prices had doubled.", "nineteen ninety | one thousand nine hundred and ninety"),
        ("Pages of 1024–2048 bytes.", "it is a year or a quantity"),
        ("A 1024-byte page.", "it is a year or a quantity"),
    ] {
        let unclear = read(text, English).unwrap_err();
        assert_eq!(told(&unclear[0]).lines().next(), Some(doubt), "{text}");
    }
    for (text, words) in [
        ("The 1945 elections.", "The nineteen forty five elections."),
        ("In 1945 soldiers returned.", "In nineteen forty five soldiers returned."),
        // What the error proposes.
        ("By 1990, prices had doubled.", "By nineteen ninety, prices had doubled."),
        ("In May 1968 students marched.", "In May nineteen sixty eight students marched."),
        ("From 1914 to 1918.", "From nineteen fourteen to nineteen eighteen."),
        ("He left in 1879 with two bags.", "He left in eighteen seventy nine with two bags."),
        ("It has 1500 people.", "It has fifteen hundred people."),
        ("It has 1,024 bytes.", "It has one thousand and twenty four bytes."),
    ] {
        assert_eq!(says(text, English), words);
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
        ("Sammy Davis Sr. sang.", English, "Senior | Sister"),
        ("O Cap. Silva.", Portuguese, "capitão | capítulo"),
        ("En la Col. Roma.", Spanish, "coronel | colonia"),
        ("El Dto. Capital.", Spanish, "distrito | departamento | decreto | descuento"),
        ("It is 3 x 4.", English, "three times four | three by four"),
        ("São 3x4x5.", Portuguese, "três vezes quatro vezes cinco | três por quatro por cinco"),
    ] {
        assert_eq!(told(&read(text, language).unwrap_err()[0]), doubt, "{text}");
    }
    // Only one of the two dates exists, or the two are the same.
    for text in ["On 2/13/2020.", "On 5/5/2020."] {
        assert!(told(&read(text, English).unwrap_err()[0]).starts_with("it is the day"), "{text}");
    }
}

/// Each short word of the tables is a full word before a name, and its point ends no sentence.
#[test]
fn a_short_word_before_a_name_is_read_and_ends_no_sentence() {
    for language in [English, Portuguese, Spanish] {
        let facts = Facts::of(language);
        let starts = |text: &str| sentence_starts(&text.split(' ').collect::<Vec<_>>());
        let with_point = |short: &str| short.ends_with('.');
        for (short, words) in facts.abbreviations.iter().chain(facts.titles) {
            if with_point(short) {
                let text = format!("xyz {short} Xanadu xyz.");
                assert_eq!(says(&text, language), format!("xyz {words} Xanadu xyz."));
                assert_eq!(starts(&text), [0], "{text}");
            }
        }
        for (short, words) in facts.asked {
            let text = format!("xyz {short} Xanadu xyz.");
            assert_eq!(told(&read(&text, language).unwrap_err()[0]), words.join(" | "), "{text}");
            assert_eq!(starts(&text), [0], "{text}");
        }
    }
    for (text, language, words) in [
        ("A Srta. Silva e o dr. Hill.", Portuguese, "A senhorita Silva e o doutor Hill."),
        ("Santo es Mons. Romero.", Spanish, "Santo es monseñor Romero."),
        ("Fco. Pérez vive en Sta. María.", Spanish, "Francisco Pérez vive en santa María."),
        ("Ela leu o Cap. 5.", Portuguese, "Ela leu o capítulo cinco."),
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
        // A noun for persons is masculine, as for a group of men and women.
        ("200 atletas e 200 estudantes", Portuguese, "duzentos atletas e duzentos estudantes"),
        ("as 200 atletas", Portuguese, "as duzentas atletas"),
        ("200 pediatras y 200 policías", Spanish, "doscientos pediatras y doscientos policías"),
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

/// The point of a word before a small letter, and before a word that starts a sentence.
#[test]
fn a_point_with_one_meaning_is_read() {
    for (text, language, words) in [
        ("The U.S. dollar fell.", English, "The U S dollar fell."),
        ("He lives in the U.S. The prices rose.", English, "He lives in the U S. The prices rose."),
        ("He lives in the U.S. It’s big.", English, "He lives in the U S. It’s big."),
        ("It opens at 9 a.m. Then we go.", English, "It opens at nine AM. Then we go."),
        ("At Apple Inc. This grew.", English, "At Apple Incorporated. This grew."),
        ("Eat vitamin C. Then go.", English, "Eat vitamin C. Then go."),
        ("Cats, etc. Dogs, e.g. Rex.", English, "Cats, et cetera. Dogs, for example Rex."),
        ("Is it in the U.S.? Prices rose.", English, "Is it in the U S? Prices rose."),
        ("Gen. Grant met Sen. Lee.", English, "General Grant met Senator Lee."),
        ("At Apple Inc. In May it grew.", English, "At Apple Incorporated. In May it grew."),
        ("Eat vitamin C. You need it.", English, "Eat vitamin C. You need it."),
        ("No. I am fine.", English, "No. I am fine."),
        ("He said no. I left.", English, "He said no. I left."),
        ("This is modern art. I think so.", English, "This is modern art. I think so."),
        ("Symphony No. IV and vol. V.", English, "Symphony number four and volume five."),
        ("World War I ended.", English, "World War one ended."),
        ("Leia o cap. I do livro.", Portuguese, "Leia o capítulo um do livro."),
        ("Tome vitamina C. No Brasil há.", Portuguese, "Tome vitamina C. No Brasil há."),
        ("Lee el vol. I del libro.", Spanish, "Lee el volumen uno del libro."),
        ("Tome vitamina C. Es buena.", Spanish, "Tome vitamina C. Es buena."),
        ("Use uma, p. ex. Python.", Portuguese, "Use uma, por exemplo Python."),
        (
            "Foi em 50 a.C. Depois caiu.",
            Portuguese,
            "Foi em cinquenta antes de Cristo. Depois caiu.",
        ),
        ("Vive en EE. UU. ¿Por qué?", Spanish, "Vive en Estados Unidos. ¿Por qué?"),
        ("Sale a las 9 a. m. y a la 1 p.m.", Spanish, "Sale a las nueve a eme y a la una pe eme."),
        ("Sale a las 9:30 a.m. Luego va.", Spanish, "Sale a las nueve y treinta a eme. Luego va."),
    ] {
        assert_eq!(says(text, language), words);
    }
}

/// A point that can end the sentence or belong to the word is an error, and each form that it proposes is read.
#[test]
fn a_point_with_two_meanings_is_refused() {
    for (text, language, part, form) in [
        ("He joined the U.S. Army.", English, "U.S.", "US"),
        ("The U.S. 2020 election.", English, "U.S.", "US"),
        ("The (U.S.) Army.", English, "U.S.", "US"),
        ("J.K. Rowling wrote it.", English, "J.K.", "J K"),
        ("He is at Apple Inc. Chairman Lee left.", English, "Inc.", "Incorporated"),
        ("It opens at 9 a.m. Monday.", English, "a.m.", "AM"),
        ("John F. Kennedy won.", English, "F.", "F Kennedy"),
        ("J. R. R. Tolkien wrote it.", English, "J. R. R.", "J R R Tolkien"),
        ("It is by J. K. said Tom.", English, "J. K.", "J K"),
        ("A. Smith wrote it.", English, "A.", "the full name"),
        ("Eat vitamin C. Scurvy is bad.", English, "C.", "The"),
        ("Look at plan B. 5 people came.", English, "B.", "The"),
        ("The U.S. First Lady.", English, "U.S.", "US"),
        ("The U.S. No. 5 team.", English, "U.S.", "US"),
        ("I met K. He in May.", English, "K.", "K He"),
        ("It is in vol. I of the book.", English, "vol. I", "volume 1"),
        ("It is in ch. I of the book.", English, "ch. I", "chapter 1"),
        ("Look in the fig. I saw it.", English, "fig. I", "figure."),
        ("See Art. I of the law.", English, "Art. I", "article 1"),
        ("In this Chapter I think so.", English, "Chapter I", "Class 10"),
        ("O J. De Souza chegou.", Portuguese, "J.", "J De"),
        ("O J. Dos Santos chegou.", Portuguese, "J.", "J Dos"),
        ("Tome vitamina C. São Paulo tem.", Portuguese, "C.", "Depois"),
        ("Veja o art. I da lei.", Portuguese, "art. I", "Classe 10"),
        ("Vino G. Del Toro ayer.", Spanish, "G.", "G Del"),
        ("Fica nos E.U.A. Lula viajou.", Portuguese, "E.U.A.", "EUA"),
        ("O J. Silva chegou.", Portuguese, "J.", "J Silva"),
        ("O. Silva chegou.", Portuguese, "O.", "the full name"),
        ("Em 50 a. C. Roma caiu.", Portuguese, "a. C.", "antes de Cristo"),
        ("En EE. UU. Trump ganó.", Spanish, "EE. UU.", "Estados Unidos"),
        ("En EE.UU. Trump ganó.", Spanish, "EE.UU.", "Estados Unidos"),
        ("J. L. Borges escribió.", Spanish, "J. L.", "J L Borges"),
        ("Y. García escribió.", Spanish, "Y.", "the full name"),
        ("A las 9 a. m. Madrid despierta.", Spanish, "a. m.", "a eme"),
    ] {
        let unclear = read(text, language).unwrap_err();
        let [one] = &unclear[..] else { panic!("{text}: {unclear:?}") };
        assert_eq!(one.text, part, "{text}");
        let Why::Unread { fix, .. } = &one.why else { panic!("{text}: {one:?}") };
        assert!(fix.contains(form), "{text}: {fix}");
        for proposed in fix.split('"').skip(1).step_by(2) {
            says(proposed, language);
        }
    }
    // The caller has the sound of the word, and its point still has two meanings.
    let place = std::iter::once(14..18).collect::<Vec<_>>();
    assert_eq!(
        text_to_words("He joined the U.S. Army.", English, &place).unwrap_err()[0].text,
        "U.S."
    );
}

/// The split knows no language, so a short word that never ends a sentence in one language is no last word in another.
#[test]
fn a_short_word_ends_a_sentence_in_all_languages_or_in_none() {
    let all = LANGUAGES.map(Facts::of);
    for (short, _) in all.iter().flat_map(|facts| facts.abbreviations.iter().chain(facts.titles)) {
        let last = |facts: &&Facts| facts.last_abbreviations.iter().any(|(one, _)| one == short);
        assert!(!all.iter().any(last), "{short}");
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
