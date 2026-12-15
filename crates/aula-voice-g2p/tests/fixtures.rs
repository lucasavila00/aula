//! Byte parity with Python misaki 0.9.4 on the fixtures in `tests/data` (written by the scratch
//! tool of the PR, from the pinned Python packages): the 96 cues of aula-voice and 400 fuzz texts
//! (seed 1: random Unicode and punctuation, long words and inputs, numbers of every shape,
//! acronyms and mixed case, contractions, possessives, hyphens, apostrophes, quotes, unknown
//! words, empty and whitespace-only input). `espeak.json` has eSpeak NG's raw output for each
//! chunk that misaki's fallback gives it; aula's TypeScript test runs the same texts through the
//! eSpeak NG component in the engine.

use std::collections::HashMap;

use aula_voice_g2p::{Espeak, G2p};
use serde_json::Value;

struct Recorded(HashMap<String, String>);

impl Espeak for Recorded {
    fn text_to_phonemes(&mut self, text: &str) -> String {
        self.0.get(text).unwrap_or_else(|| panic!("no recorded eSpeak output for {text:?}")).clone()
    }
}

#[test]
fn fixtures_match_misaki() {
    let rows: Vec<(String, String)> =
        serde_json::from_str(include_str!("data/espeak.json")).unwrap();
    let mut espeak = Recorded(rows.into_iter().collect());
    let g2p = G2p::new().unwrap();
    let mut bad = Vec::new();
    let mut total = 0;
    for line in include_str!("data/misaki.jsonl").lines() {
        let row: Value = serde_json::from_str(line).unwrap();
        let text = row["text"].as_str().unwrap();
        let want = row["phonemes"].as_str().map(str::to_string);
        let got = g2p.phonemize(text, &mut espeak).ok();
        total += 1;
        if got != want {
            bad.push(format!("{text:?}\n  want {want:?}\n  got  {got:?}"));
        }
    }
    assert_eq!(total, 496);
    assert!(bad.is_empty(), "{} of {total} differ:\n{}", bad.len(), bad.join("\n"));
}

#[test]
fn same_output_every_run() {
    let rows: Vec<(String, String)> =
        serde_json::from_str(include_str!("data/espeak.json")).unwrap();
    let mut espeak = Recorded(rows.into_iter().collect());
    let texts: Vec<String> = include_str!("data/misaki.jsonl")
        .lines()
        .take(120)
        .map(|line| {
            serde_json::from_str::<Value>(line).unwrap()["text"].as_str().unwrap().to_string()
        })
        .collect();
    let mut run = |g2p: &G2p| -> Vec<_> {
        texts.iter().map(|t| g2p.phonemize(t, &mut espeak).ok()).collect()
    };
    let one = G2p::new().unwrap();
    let first = run(&one);
    assert_eq!(first, run(&one));
    assert_eq!(first, run(&G2p::new().unwrap()));
}

#[test]
fn zero_copy_matches_from_parts() {
    let rows: Vec<(String, String)> =
        serde_json::from_str(include_str!("data/espeak.json")).unwrap();
    let mut espeak = Recorded(rows.into_iter().collect());
    let bin = G2p::new().unwrap();
    let json = G2p::from_parts(
        include_str!("../data/gb_gold.json"),
        include_str!("../data/gb_silver.json"),
        include_str!("../data/spacy_en.json"),
        include_bytes!("../data/tagger.bin"),
        include_str!("../data/symbols.txt"),
    )
    .unwrap();
    for line in include_str!("data/misaki.jsonl").lines() {
        let row: Value = serde_json::from_str(line).unwrap();
        let text = row["text"].as_str().unwrap();
        assert_eq!(
            bin.phonemize(text, &mut espeak).ok(),
            json.phonemize(text, &mut espeak).ok(),
            "mismatch for {text:?}"
        );
    }
}
