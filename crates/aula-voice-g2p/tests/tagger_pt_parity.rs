//! The Brazilian Portuguese tagger gives the tokens and the tags of spaCy's `pt_core_news_sm`
//! 3.8.0 on 200 sentences (`tests/data/tagger_pt.jsonl`, written by
//! `tools/export_tagger_pt_parity.py`).

use aula_voice_g2p::PosTagger;
use serde_json::Value;

#[test]
fn tokens_and_tags_match_spacy() {
    let tagger = PosTagger::pt().unwrap();
    let (mut tokens, mut wrong_tags) = (0, Vec::new());
    for line in include_str!("data/tagger_pt.jsonl").lines() {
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
    eprintln!("tokens {tokens} different tags {}", wrong_tags.len());
    assert!(wrong_tags.is_empty(), "{wrong_tags:?}");
}

/// The class words of the caption breaks (#1633, #1634) on its pt-BR examples.
#[test]
fn tags_of_the_caption_examples() {
    let tagger = PosTagger::pt().unwrap();
    let tags = |text: &str| -> Vec<(String, &'static str)> {
        tagger.tag(text).unwrap().into_iter().map(|t| (t.token.text, t.tag)).collect()
    };
    let got = tags("O gráfico sobe devagar no começo e depois cresce muito rápido.");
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
    let got = tags("Um quadrado com lados de uma unidade tem área igual a um.");
    let tem = got.iter().find(|(w, _)| w == "tem").unwrap();
    assert_eq!(tem.1, "VERB");
}
