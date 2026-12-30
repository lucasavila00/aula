//! The standard IPA as the symbols of the voices.

use aula_spoken::Language::{self, English, Portuguese, Spanish};
use aula_spoken::ipa::{is_mark, symbols};

const ALL: [Language; 3] = [English, Portuguese, Spanish];

fn gives(languages: &[Language], rows: &[(&str, &str)]) {
    for language in languages {
        for (sounds, want) in rows {
            assert_eq!(symbols(*language, sounds).as_deref(), Ok(*want), "{language:?} {sounds}");
        }
    }
}

#[test]
fn each_language_moves_the_stress_and_joins_the_sounds() {
    gives(
        &ALL,
        &[
            // The stress mark goes over each consonant of its syllable, and stays when it is before the vowel.
            ("ˈkwi", "kwˈi"),
            ("kwˈi", "kwˈi"),
            ("ˌbi.niˈtu", "bˌinitˈu"),
            ("ˈi", "ˈi"),
            // A space between two words stays.
            ("ˈpi  ˌtu ", "pˈi tˌu"),
            ("tʃi", "ʧi"),
            ("ˈt\u{361}ʃi", "ʧˈi"),
            ("ˈt\u{35c}ʃi", "ʧˈi"),
            // Two syllables: not one sound.
            ("ˈit.ʃi", "ˈitʃi"),
            ("ˈgi", "ɡˈi"),
        ],
    );
    gives(
        &[English, Portuguese],
        &[("ˈdʒi", "ʤˈi"), ("ˈd\u{361}ʒi", "ʤˈi"), ("ˈd\u{35c}ʒi", "ʤˈi")],
    );
}

#[test]
fn english_has_the_symbols_of_its_voices() {
    gives(
        &[English],
        &[
            ("ˈstriːt", "stɹˈiːt"),
            ("ˈwɪn", "wˈɪn"),
            ("ˌaɪ ˈəʊ", "ˌaɪ ˈəʊ"),
            ("ˈbed", "bˈɛd"),
            ("ˈdeɪ", "dˈeɪ"),
            ("ˈskweə", "skwˈɛə"),
            ("ˈskwɛə", "skwˈɛə"),
            ("ˈɡoʊ", "ɡˈəʊ"),
            ("ˈlɪt.l\u{329}", "lˈɪtəl"),
            ("ˈrɪðm\u{329}", "ɹˈɪðəm"),
            ("ˈbʌtn\u{329}", "bˈʌtən"),
            ("ˈlɒ\u{303}ːʒ", "lˈɒ\u{303}ːʒ"),
        ],
    );
}

#[test]
fn portuguese_has_the_symbols_of_its_voices() {
    gives(
        &[Portuguese],
        &[
            ("ˈpɔrtɐ", "pˈɔrtɐ"),
            ("ˈpɾatʊ", "pɾˈatʊ"),
            ("ˈʁatʊ", "xˈatʊ"),
            ("ˈka.hʊ", "kˈaxʊ"),
            // The tilde in the letter and after it.
            ("ˈsɐ\u{303}w\u{303}", "sˈɐ\u{303}w\u{303}"),
            ("ˈlã", "lˈɐ\u{303}"),
            ("ˈla\u{303}", "lˈɐ\u{303}"),
            ("ˈbẽj\u{303}", "bˈe\u{303}j\u{303}"),
            ("ˈsĩ ˈsõ ˈũ", "sˈi\u{303} sˈo\u{303} ˈu\u{303}"),
        ],
    );
}

#[test]
fn spanish_has_the_symbols_of_its_voices() {
    gives(&[Spanish], &[("ˈpero", "pˈero"), ("ˈtɾen", "tɾˈen"), ("ˈʝubja", "ʝˈubja")]);
}

/// The rows of the parity tests: the phonemes that the model of each language writes for a few hundred texts.
#[test]
fn the_symbols_of_the_g2p_give_themselves() {
    for (language, rows) in [
        (English, include_str!("../../aula-voice-g2p/tests/data/neural_en.tsv")),
        (Portuguese, include_str!("../../aula-voice-g2p/tests/data/neural_pt.tsv")),
        (Spanish, include_str!("../../aula-voice-g2p/tests/data/neural_es.tsv")),
    ] {
        for row in rows.lines() {
            let phonemes = row.split('\t').nth(1).unwrap();
            let words = phonemes.split(|c| is_mark(language, c)).filter(|word| !word.is_empty());
            for word in words {
                assert_eq!(symbols(language, word).as_deref(), Ok(word), "{row}");
            }
        }
    }
}

#[test]
fn a_sound_that_the_language_does_not_have_is_the_error() {
    for (language, sounds, sound) in [
        (English, "ˈbɑt", "ɑ"),
        (English, "ˈtʰɪn", "tʰ"),
        (English, "ˈt\u{361}siː", "t\u{361}s"),
        (English, "ˈi:", ":"),
        (English, "A", "A"),
        (Portuguese, "ˈθi", "θ"),
        (Portuguese, "ˈpaː", "aː"),
        (Portuguese, "ˈpɛ\u{303}", "ɛ\u{303}"),
        (Spanish, "ˈd\u{361}ʒi", "d\u{361}ʒ"),
        (Spanish, "ˈsinθo", "θ"),
        (Spanish, "ˈsi,", ","),
    ] {
        let error = symbols(language, sounds).unwrap_err();
        assert!(error.contains(&format!(" has no sound \"{sound}\". ")), "{sounds}: {error}");
    }
    let error = symbols(Spanish, "ˈθi").unwrap_err();
    let want = "Spanish has no sound \"θ\". Its sounds are: b d f j k l m n p s t w x ɡ ɲ ɾ r ʃ ʝ tʃ a e i o u";
    assert_eq!(error, want);
}

#[test]
fn a_stress_mark_needs_its_vowel() {
    for (sounds, want) in [
        ("ˌˈpi", "two stress marks of \"ˌˈpi\" have no vowel between them"),
        ("ˈs.ˌti", "two stress marks of \"ˈs.ˌti\" have no vowel between them"),
        ("ˈpiˌs", "the last stress mark of \"ˈpiˌs\" has no vowel after it"),
        ("ˈs ti", "the last stress mark of \"ˈs\" has no vowel after it"),
        ("pi .", "\".\" has no sounds"),
        (" ", "there are no sounds"),
    ] {
        for language in ALL {
            assert_eq!(symbols(language, sounds).unwrap_err(), want);
        }
    }
}
