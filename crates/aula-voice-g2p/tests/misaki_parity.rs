//! Byte parity with Python misaki 0.9.4: `cargo test -p aula-voice-g2p --release --test misaki_parity
//! -- --ignored`, with two files from Python (scratch tools, not in CI):
//! - `AULA_G2P_MISAKI`: JSONL, each line `{"text", "phonemes"}` (or `"error"`) from misaki.
//! - `AULA_G2P_ESPEAK`: JSON, a list of `[chunk, raw]`: eSpeak NG's raw output
//!   (`EspeakWrapper.text_to_phonemes` with misaki's tie) for each chunk that misaki gives it.
//!
//! eSpeak NG itself is checked on the same chunks in aula's TS tests (the WebAssembly component);
//! here everything else is checked, misaki's fallback included.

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
#[ignore = "needs reference files from Python misaki"]
fn phonemes_match_misaki() {
    let rows: Vec<(String, String)> = serde_json::from_str(
        &std::fs::read_to_string(std::env::var("AULA_G2P_ESPEAK").unwrap()).unwrap(),
    )
    .unwrap();
    let mut espeak = Recorded(rows.into_iter().collect());
    let g2p = G2p::new().unwrap();
    let (mut total, mut bad) = (0, 0);
    for line in std::fs::read_to_string(std::env::var("AULA_G2P_MISAKI").unwrap()).unwrap().lines()
    {
        let row: Value = serde_json::from_str(line).unwrap();
        let text = row["text"].as_str().unwrap();
        let expected = row["phonemes"].as_str().map(str::to_string);
        let got = g2p.phonemize(text, &mut espeak).ok();
        total += 1;
        if got != expected {
            bad += 1;
            if bad <= 30 {
                eprintln!(
                    "TEXT {text:?}\n  want {expected:?}\n  got  {got:?}\n  err {:?}",
                    row.get("error")
                );
            }
        }
    }
    eprintln!("texts {total} different {bad}");
    assert_eq!(bad, 0);
}
