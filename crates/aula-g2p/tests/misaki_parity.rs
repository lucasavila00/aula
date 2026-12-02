//! Byte parity with Python misaki 0.9.4 on a JSONL file written by `tools/misaki_reference.py`
//! (path in `AULA_G2P_MISAKI`): `cargo test -p aula-g2p --release --test misaki_parity -- --ignored`.
//! Each line has the text, misaki's phonemes (or its error) and its eSpeak fallback calls; the
//! fallback outputs are given to the port as known, so this checks everything but eSpeak.

use std::collections::HashMap;

use aula_g2p::{G2p, Phonemes};
use serde_json::Value;

#[test]
#[ignore = "needs a reference file from Python misaki"]
fn phonemes_match_misaki() {
    let path = std::env::var("AULA_G2P_MISAKI").expect("AULA_G2P_MISAKI");
    let g2p = G2p::new().unwrap();
    let (mut total, mut bad) = (0, 0);
    for line in std::fs::read_to_string(path).unwrap().lines() {
        let row: Value = serde_json::from_str(line).unwrap();
        let text = row["text"].as_str().unwrap();
        let mut known = HashMap::new();
        for call in row["fallback"].as_array().unwrap() {
            known.insert(call[0].as_str().unwrap().to_string(), call[2].as_str().unwrap_or("").to_string());
        }
        let expected = row["phonemes"].as_str().map(|p| Phonemes::Done(p.to_string()));
        let got = g2p.phonemize(text, &known).ok();
        total += 1;
        if got != expected {
            bad += 1;
            if bad <= 30 {
                eprintln!("TEXT {text:?}\n  want {expected:?}\n  got  {got:?}\n  err {:?}", row.get("error"));
            }
        }
    }
    eprintln!("texts {total} different {bad}");
    assert_eq!(bad, 0);
}
