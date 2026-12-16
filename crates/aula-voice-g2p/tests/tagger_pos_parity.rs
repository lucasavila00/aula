//! The taggers of [`PosTagger`] give the tokens and the tags of spaCy's model of each language on
//! 200 sentences: `pt_core_news_sm` 3.8.0 (`tests/data/tagger_pt.jsonl`) and `es_core_news_sm`
//! 3.8.0 (`tests/data/tagger_es.jsonl`), written by `tools/export_tagger_parity.py`.

use aula_voice_g2p::{PosLanguage, PosTagger};
use serde_json::Value;

/// The text, norm and whitespace of each token are spaCy's, and so is the tag of each token.
fn tokens_and_tags_match_spacy(language: PosLanguage, parity: &str) {
    let tagger = PosTagger::of(language).unwrap();
    let (mut tokens, mut wrong_tags) = (0, Vec::new());
    for line in parity.lines() {
        let row: Value = serde_json::from_str(line).unwrap();
        let text = row["text"].as_str().unwrap();
        let want: Vec<(String, String, bool, String)> =
            serde_json::from_value(row["tokens"].clone()).unwrap();
        let got = tagger.tag(text).unwrap();
        let got_tokens: Vec<(&str, &str, bool)> = got
            .iter()
            .map(|t| (t.token.text.as_str(), t.token.norm.as_str(), t.token.whitespace))
            .collect();
        let want_tokens: Vec<(&str, &str, bool)> =
            want.iter().map(|(t, n, w, _)| (t.as_str(), n.as_str(), *w)).collect();
        assert_eq!(got_tokens, want_tokens, "{text}");
        for (g, w) in got.iter().zip(&want) {
            tokens += 1;
            if g.tag != w.3 {
                wrong_tags.push((text.to_string(), w.0.clone(), w.3.clone(), g.tag));
            }
        }
    }
    eprintln!("{language:?}: tokens {tokens} different tags {}", wrong_tags.len());
    assert!(wrong_tags.is_empty(), "{wrong_tags:?}");
}

#[test]
fn pt_tokens_and_tags_match_spacy() {
    tokens_and_tags_match_spacy(PosLanguage::Portuguese, include_str!("data/tagger_pt.jsonl"));
}

#[test]
fn es_tokens_and_tags_match_spacy() {
    tokens_and_tags_match_spacy(PosLanguage::Spanish, include_str!("data/tagger_es.jsonl"));
}

/// The words of `text` and the tag of each with the tagger of `language`.
fn tags(language: PosLanguage, text: &str) -> Vec<(String, &'static str)> {
    let tagger = PosTagger::of(language).unwrap();
    tagger.tag(text).unwrap().into_iter().map(|t| (t.token.text, t.tag)).collect()
}

/// The class words of the caption breaks on their pt-BR examples.
#[test]
fn pt_tags_of_the_caption_examples() {
    let got = tags(
        PosLanguage::Portuguese,
        "O gráfico sobe devagar no começo e depois cresce muito rápido.",
    );
    let words: Vec<(&str, &str)> = got.iter().map(|(w, t)| (w.as_str(), *t)).collect();
    assert_eq!(
        words,
        [
            ("O", "DET"),
            ("gráfico", "NOUN"),
            ("sobe", "VERB"),
            ("devagar", "ADV"),
            ("no", "ADP"),
            ("começo", "NOUN"),
            ("e", "CCONJ"),
            ("depois", "ADV"),
            ("cresce", "VERB"),
            ("muito", "ADV"),
            ("rápido", "ADV"),
            (".", "PUNCT"),
        ]
    );
    let got =
        tags(PosLanguage::Portuguese, "Um quadrado com lados de uma unidade tem área igual a um.");
    let tem = got.iter().find(|(w, _)| w == "tem").unwrap();
    assert_eq!(tem.1, "VERB");
}

/// The class words of the caption breaks on a Spanish example.
#[test]
fn es_tags_of_a_caption_example() {
    let got = tags(PosLanguage::Spanish, "La gráfica sube despacio al principio y después crece.");
    let words: Vec<(&str, &str)> = got.iter().map(|(w, t)| (w.as_str(), *t)).collect();
    assert_eq!(
        words,
        [
            ("La", "DET"),
            ("gráfica", "NOUN"),
            ("sube", "VERB"),
            ("despacio", "ADV"),
            ("al", "ADP"),
            ("principio", "NOUN"),
            ("y", "CCONJ"),
            ("después", "ADV"),
            ("crece", "VERB"),
            (".", "PUNCT"),
        ]
    );
}
