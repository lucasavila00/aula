//! The neural G2P: its text rules and its choice of words on a small model that reads each
//! letter as itself, and parity with the Python model of aula-voice.

mod common;

use aula_text_to_words::Language;
use aula_voice_g2p::ipa::symbols;
use aula_voice_g2p::neural::{Doubt, Given, NeuralG2p, SentenceTooLarge, TextReading, clean};

/// A filter that knows every word.
const ALL: [u8; 8] = [0xff; 8];

/// The G2P of `language` with the model file [`common::letters`].
/// The sentences of `text` as the model gets them.
fn inputs(text: &str, language: Language) -> Vec<String> {
    aula_voice_g2p::neural::inputs(text, language).unwrap()
}

/// The reading of `text`, where `[word](/phonemes/)` is a word with its phonemes.
fn read(g2p: &mut NeuralG2p, text: &str) -> Result<TextReading, SentenceTooLarge> {
    let (mut plain, mut given) = (String::new(), vec![]);
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('[') {
        let (word, after) = after.split_once("](/").unwrap();
        let (phonemes, after) = after.split_once("/)").unwrap();
        plain.push_str(before);
        let start = plain.len();
        plain.push_str(word);
        given.push(Given { written: start..plain.len(), phonemes: phonemes.to_string() });
        rest = after;
    }
    plain.push_str(rest);
    g2p.read(&plain, &given)
}

fn letters(language: Language, readings: &str, known: &[u8]) -> NeuralG2p {
    NeuralG2p::new(language, &common::letters(readings, known)).unwrap()
}

#[test]
fn each_mark_has_one_form() {
    for (text, want) in [
        ("‘Hello there’, the boys’ bikes", "\"Hello there\", the boys' bikes"),
        ("Wait... what -- that--yes – no", "Wait… what — that — yes — no"),
        ("a well-known  \n thing", "a well-known thing"),
        ("cafe\u{301}, fac\u{327}ade, A\u{300}", "café, façade, À"),
        ("«Oi»", "\"Oi\""),
        ("a soft\u{ad}hyphen", "a softhyphen"),
    ] {
        assert_eq!(clean(text), want);
    }
}

/// The model would give a sound for a text with no letter and no digit.
#[test]
fn a_text_with_only_marks_has_no_sound() {
    for (language, text, marks) in [
        (Language::English, "- “…” 🙂", " “…” "),
        (Language::Portuguese, "¿- ?!", " ?!"),
        (Language::Spanish, "¿- ?!", "¿ ?!"),
        (Language::Spanish, " ", ""),
    ] {
        let reading = read(&mut letters(language, "{}", &ALL), text).unwrap();
        let words = vec![0; marks.chars().count()];
        assert_eq!(
            reading,
            TextReading { phonemes: marks.into(), words, ..TextReading::default() }
        );
    }
}

#[test]
fn the_model_gets_words_cut_into_sentences() {
    let english = |text: &str| inputs(text, Language::English);
    assert_eq!(
        english("D3.js  turns the ‘table’ into bars... Mr. Smith has 12% of 1.5 GB."),
        [
            "D three dot js turns the \"table\" into bars…",
            "Mister Smith has twelve percent of one point five gigabytes."
        ]
    );
    assert_eq!(
        english("See No. 5, e.g. the last. Go!"),
        ["See number five, for example the last.", "Go!"]
    );
    assert_eq!(english(" — …"), [""; 0]);
    assert_eq!(english("in Lisbon (Portugal)"), ["in Lisbon (Portugal)"]);
    assert_eq!(inputs("São R$ 20. Já?", Language::Portuguese), ["São vinte reais.", "Já?"]);
    assert_eq!(inputs("¿Son 2? Sí.", Language::Spanish), ["¿Son dos?", "Sí."]);
}

/// The captions and the speech of a video cut the written text. The words of a number start with a small letter.
#[test]
fn the_written_text_gives_the_sentences() {
    for (language, text, want) in [
        (
            Language::English,
            "Codes vary. 404 means the page is gone.",
            &["Codes vary.", "four hundred and four means the page is gone."][..],
        ),
        (
            Language::English,
            "See vol. 2, p. 12. 3 remain.",
            &["See volume two, page twelve.", "three remain."],
        ),
        (Language::English, "It ends. aula starts.", &["It ends.", "aula starts."]),
        (Language::English, "1. open the file", &["one. open the file"]),
        (
            Language::Portuguese,
            "Os códigos variam. 12 é o maior. Veja o art. 5.",
            &["Os códigos variam.", "doze é o maior.", "Veja o artigo cinco."],
        ),
        (
            Language::Spanish,
            "Los códigos varían. 12 es el mayor. Mira la pág. 12.",
            &["Los códigos varían.", "doce es el mayor.", "Mira la página doce."],
        ),
    ] {
        assert_eq!(inputs(text, language), want);
    }
}

/// The small model reads each letter as itself, so the words of the phonemes are those of the text.
#[test]
fn each_phoneme_has_its_word_of_the_text() {
    let mut g2p = letters(Language::English, "{\"it\": [\"et\", \"at\"]}", &ALL);
    for (text, phonemes, words, numbers) in [
        ("say it", "say et", "say it", &[1, 1, 1, 0, 2, 2][..]),
        ("a b-c, d", "a b-c, d", "a b - c , d", &[1, 0, 2, 3, 4, 5, 0, 6]),
        ("a [b.c](/x y/) d", "a x y d", "a b . c d", &[1, 0, 2, 0, 2, 0, 5]),
        ("a b. c d.", "a b. c d.", "a b . c d .", &[1, 0, 2, 3, 0, 4, 0, 5, 6]),
    ] {
        let reading = read(&mut g2p, text).unwrap();
        assert_eq!((&*reading.phonemes, &*reading.text), (phonemes, words), "{text}");
        assert_eq!(reading.words, numbers, "{text}");
    }
}

#[test]
fn a_given_word_has_its_phonemes_and_the_other_words_stay() {
    let mut g2p = letters(Language::English, "{}", &ALL);
    for (text, want) in [
        ("say it", "say it"),
        ("say [it](/xyz/)", "say xyz"),
        ("[say](/x y/), it.", "x y, it."),
        ("\"[say](/x/)\" it", "\"x\" it"),
        ("‘[say](/x/)’ it", "\"x\" it"),
        ("a [b.c](/x/) d", "a x d"),
        ("a [b](/x/)-c d", "a x-c d"),
        ("a b-[c](/x y/)-d", "a b-x y-d"),
        ("[a](/x/) [b](/y/) [c](/z/)", "x y z"),
        ("[Б](/x/) a", "x a"),
        // The model reads the letters of the word, and another word when it has none.
        ("a [__b__](/x/), c", "a x, c"),
        ("a [b=c](/x/), d", "a x, d"),
        ("a [_](/x/), b", "a x, b"),
        ("a [_](/x/) b", "a x b"),
        ("[24/7](/x/) b", "x b"),
        ("a \"[_](/x/)\", b", "a \"x\", b"),
        ("", ""),
    ] {
        assert_eq!(read(&mut g2p, text).unwrap().phonemes, want, "{text}");
    }
}

/// A model can give no space between two words. This one never gives one: it does not know the character.
#[test]
fn a_space_of_the_text_beside_a_given_word_stays() {
    let mut file = common::letters("{}", &ALL);
    let list = br#"\"characters\":\" "#;
    let at = file.windows(list.len()).position(|part| part == list).unwrap();
    file[at + list.len() - 1] = b'~';
    let mut g2p = NeuralG2p::new(Language::English, &file).unwrap();
    for (text, phonemes, words) in [
        ("a b c", "abc", &[1, 1, 1][..]),
        ("d a [C++](/xyz/) b e", "da xyz be", &[1, 1, 0, 3, 3, 3, 0, 4, 4]),
        ("a [b](/x/) [c](/y/) d", "a x y d", &[1, 0, 2, 0, 3, 0, 4]),
        // The start and the end of a sentence.
        ("[a](/x/) b", "x b", &[1, 0, 2]),
        ("a [b](/x/)", "a x", &[1, 0, 2]),
        // A mark or a hyphen is between the words.
        ("a, [b](/x/). c", "a,x.c", &[1, 2, 3, 4, 5]),
        ("a \"[b](/x/), c", "a\"x,c", &[1, 2, 3, 4, 5]),
        ("a-[b](/x/) c", "a-x c", &[1, 2, 3, 0, 4]),
        // The text has no space there.
        ("a [b](/x/)'s c", "a x'sc", &[1, 0, 2, 2, 2, 2]),
    ] {
        let reading = read(&mut g2p, text).unwrap();
        assert_eq!((&*reading.phonemes, &*reading.words), (phonemes, words), "{text}");
    }
}

#[test]
fn the_possessive_and_the_titles_are_english() {
    let list = r#"{"lead": ["lzd", "leqd"]}"#;
    let said = |language, text| read(&mut letters(language, list, &ALL), text).unwrap().phonemes;
    assert_eq!(said(Language::English, "a Mr. lead's it"), "a r leqdz it");
    assert_eq!(said(Language::Portuguese, "a Mr. lead's it"), "a r. lead's it");
}

#[test]
fn a_word_of_the_list_has_one_of_its_pronunciations() {
    let mut g2p = letters(Language::English, r#"{"lead": ["lzd", "leqd"], "bass": ["bq"]}"#, &ALL);
    // The one that fits the slots best, with the marks around the word.
    assert_eq!(
        read(&mut g2p, "the \"lead\", or lead.").unwrap().phonemes,
        "the \"leqd\", or leqd."
    );
    assert_eq!(read(&mut g2p, "a bass's place").unwrap().phonemes, "a bqz place");
    // A given word is not looked up.
    assert_eq!(read(&mut g2p, "[lead](/x/) lead").unwrap().phonemes, "x leqd");
}

/// The model gives letters, and few of its words can be a word: "t" has no vowel.
#[test]
fn a_word_that_can_be_wrong_is_a_guess() {
    let guesses = |g2p: &mut NeuralG2p, text: &str| {
        let guesses = read(g2p, text).unwrap().guesses;
        guesses.into_iter().map(|g| (g.doubt, g.word, g.phonemes)).collect::<Vec<_>>()
    };
    let guess = |doubt, word: &str, phonemes: &str| (doubt, word.to_string(), phonemes.to_string());
    let mut new = letters(Language::English, "{}", &[0; 8]);
    assert_eq!(
        guesses(&mut new, "(bit), [it](/x/) \"it's\""),
        [guess(Doubt::New, "bit", "bit"), guess(Doubt::New, "it's", "it's")]
    );
    // The filter of "cut" and "US": bits from the 64-bit FNV-1a hash.
    let filter = |names: &[&str]| {
        let mut table = [0u8; 64];
        for name in names {
            let mut hash = 0xcbf2_9ce4_8422_2325_u64;
            for byte in name.bytes() {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
            }
            for n in 0..7 {
                let bit = ((hash & 0xffff_ffff) + n * (hash >> 32)) % 512;
                table[bit as usize / 8] |= 1 << (bit % 8);
            }
        }
        table
    };
    let mut some = letters(Language::English, "{}", &filter(&["cut", "US"]));
    let new: Vec<String> = guesses(&mut some, "cut Cut cut's cuts US us US's")
        .into_iter()
        .filter(|g| g.0 == Doubt::New)
        .map(|g| g.1)
        .collect();
    assert_eq!(new, ["cuts", "us"]);
    // A known word with a shape that no word has.
    let mut known = letters(Language::English, "{}", &ALL);
    assert_eq!(guesses(&mut known, "bit bt"), [guess(Doubt::Unsure, "bt", "bt")]);
    // A hyphen is between two words, as a space.
    assert_eq!(guesses(&mut known, "bit-bt"), [guess(Doubt::Unsure, "bt", "bt")]);
}

#[test]
fn a_file_that_is_not_a_model_is_an_error() {
    let error = NeuralG2p::new(Language::English, b"{}").err().unwrap();
    assert_eq!(error, "the G2P model is truncated in its header length");
}

/// The phonemes and the guesses of Python (`tools/export_neural_parity.py`) for each text of a
/// file in `data/`. Then each word of the texts as a given word with the sound `given`: only the
/// phonemes of that word and the spaces beside it change.
fn matches_python(language: Language, rows: &str, given: &str) {
    let path = std::env::var("AULA_G2P_MODEL").unwrap();
    let mut g2p = NeuralG2p::new(language, &std::fs::read(path).unwrap()).unwrap();
    let (mut count, mut wrong) = (0, Vec::new());
    for line in rows.lines() {
        let [text, want, doubts] = line.split('\t').collect::<Vec<_>>()[..] else {
            panic!("{line}")
        };
        // The model of Python gets the text as words, one sentence at a time.
        let sentences = inputs(text, language);
        let readings = sentences.iter().map(|one| read(&mut g2p, one).unwrap());
        let readings: Vec<TextReading> = readings.collect();
        let guesses = readings.iter().flat_map(|one| &one.guesses).map(|g| {
            let doubt = if g.doubt == Doubt::New { "new" } else { "unsure" };
            format!("{doubt} {} {}", g.word, g.phonemes)
        });
        assert_eq!(guesses.collect::<Vec<_>>().join("|"), doubts, "{text}");
        let phonemes: Vec<&str> = readings.iter().map(|one| one.phonemes.as_str()).collect();
        assert_eq!(phonemes.join(" "), want, "{text}");
        for (text, want) in sentences.iter().zip(phonemes) {
            // Beside another script the model can cut a word in two.
            if text.chars().any(|c| c.is_alphabetic() && c > '\u{24f}') {
                continue;
            }
            // A word with no small vowel ("XXI", "fps") can have the sounds of more than one word.
            let words =
                text.split(' ').filter(|w| w.len() > 1 && w.chars().all(char::is_alphabetic));
            for word in words.filter(|w| w.contains(|c| "aeiouyáéíóúâêôãõü".contains(c)))
            {
                let at = word.as_ptr() as usize - text.as_ptr() as usize;
                let (before, after) = (&text[..at], &text[at + word.len()..]);
                let text = format!("{before}[{word}](/{given}/){after}");
                let got = read(&mut g2p, &text).unwrap().phonemes;
                let (left, right) = got.split_once(given).unwrap();
                // The space beside the given word can be a new one: the model joins some words ("Rode pnpm").
                let old = want.strip_prefix(left.trim_end());
                let old = old.and_then(|rest| rest.strip_suffix(right.trim_start())).map(str::trim);
                count += 1;
                if old.is_none_or(|old| old.is_empty() || old.contains(' ')) {
                    wrong.push(format!("{text}\n  {want}\n  {got}"));
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{} of {count}:\n{}", wrong.len(), wrong.join("\n"));
}

/// The model joins the letters of a name ("A C B"), and a given word between two letters is not one of them.
#[test]
#[ignore = "needs the English model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn a_given_word_between_two_letters_is_a_word() {
    let path = std::env::var("AULA_G2P_MODEL").unwrap();
    let mut g2p = NeuralG2p::new(Language::English, &std::fs::read(path).unwrap()).unwrap();
    for (word, numbers) in [("C++", [1, 2, 3, 4, 5, 6]), ("A—B", [1, 2, 3, 6, 7, 8])] {
        let reading = read(&mut g2p, &format!("From A [{word}](/tˈuː/) B it goes")).unwrap();
        assert_eq!(reading.phonemes, "fɹəm ˌeɪ tˈuː bˈiː ɪt ɡˈəʊz");
        let words = reading.phonemes.split(' ').zip(numbers);
        let words = words.flat_map(|(word, n)| [0].into_iter().chain(word.chars().map(move |_| n)));
        assert_eq!(reading.words, words.skip(1).collect::<Vec<_>>());
    }
}

#[test]
#[ignore = "needs the English model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn english_matches_python() {
    matches_python(Language::English, include_str!("data/neural_en.tsv"), "ɒɒ");
}

#[test]
#[ignore = "needs the Portuguese model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn portuguese_matches_python() {
    matches_python(Language::Portuguese, include_str!("data/neural_pt.tsv"), "ɲɲ");
}

#[test]
#[ignore = "needs the Spanish model of aula-voice: AULA_G2P_MODEL=<g2p.safetensors>"]
fn spanish_matches_python() {
    matches_python(Language::Spanish, include_str!("data/neural_es.tsv"), "ɲɲ");
}

/// The rows of the parity tests: the phonemes that the model of each language writes for a few hundred texts.
#[test]
fn the_symbols_of_the_g2p_give_themselves() {
    for (language, rows) in [
        (Language::English, include_str!("data/neural_en.tsv")),
        (Language::Portuguese, include_str!("data/neural_pt.tsv")),
        (Language::Spanish, include_str!("data/neural_es.tsv")),
    ] {
        for row in rows.lines() {
            let phonemes = row.split('\t').nth(1).unwrap();
            // A stress mark and the tilde of a nasal vowel are no letters.
            let mark = |c: char| !c.is_alphabetic() && !"ˈˌ\u{303}".contains(c);
            for word in phonemes.split(mark).filter(|word| !word.is_empty()) {
                assert_eq!(symbols(language, word).as_deref(), Ok(word), "{row}");
            }
        }
    }
}
