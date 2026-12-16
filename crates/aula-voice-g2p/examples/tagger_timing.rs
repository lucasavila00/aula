//! Time the part-of-speech tagger on many one-word documents.
//!
//! Release run: `cargo run -p aula-voice-g2p --example tagger_timing --release`.
//!
//! Before (float64 sums over little-endian bytes), cloud agent host:
//! `alone_words 5000 ... time_ms 13636` to `14784`.
//! After (native float32 weights and sums): see the printed `alone_words` line.

use std::time::Instant;

use aula_voice_g2p::tagger::{TagInput, Tagger, TaggerScratch};

fn gold_words(limit: usize) -> Vec<&'static str> {
    include_str!("../data/gb_gold.json")
        .lines()
        .filter_map(|line| {
            let line = line.trim().trim_end_matches(',');
            line.strip_prefix('"').and_then(|rest| rest.split('"').next())
        })
        .filter(|w| !w.is_empty() && w.chars().all(|c| c.is_ascii_alphabetic()))
        .take(limit)
        .collect()
}

fn main() {
    let tagger = Tagger::new(
        include_bytes!("../data/tagger.bin"),
        include_str!("../data/symbols.txt"),
        include_str!("../data/labels_en.txt"),
    )
    .unwrap();
    let words = gold_words(5000);
    eprintln!("words {}", words.len());
    let mut scratch = TaggerScratch::with_limits(&tagger, words.len(), words.len());

    for w in words.iter().take(50) {
        let _ = tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }], &mut scratch);
    }

    let start = Instant::now();
    let mut tags = 0usize;
    for w in &words {
        tags += tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }], &mut scratch).len();
    }
    let alone = start.elapsed();
    eprintln!(
        "alone_words {} tags {} time_ms {:.3}",
        words.len(),
        tags,
        alone.as_secs_f64() * 1000.0
    );

    let docs: Vec<[TagInput; 1]> =
        words.iter().map(|w| [TagInput { text: w, norm: w, whitespace: true }]).collect();
    let refs: Vec<&[TagInput]> = docs.iter().map(|d| d.as_slice()).collect();
    let start = Instant::now();
    let batched = tagger.tag_documents(&refs, &mut scratch);
    let batched_tags: usize = (0..batched.len()).map(|i| batched.get(i).len()).sum();
    let batched = start.elapsed();
    eprintln!(
        "batch_words {} tags {} time_ms {:.3}",
        words.len(),
        batched_tags,
        batched.as_secs_f64() * 1000.0
    );

    let cue: Vec<TagInput> =
        words.iter().take(40).map(|w| TagInput { text: w, norm: w, whitespace: true }).collect();
    let start = Instant::now();
    let mut n = 0usize;
    for _ in 0..200 {
        n += tagger.tag(&cue, &mut scratch).len();
    }
    let multi = start.elapsed();
    eprintln!(
        "multi_docs 200 tokens_each {} total_tags {} time_ms {:.3}",
        cue.len(),
        n,
        multi.as_secs_f64() * 1000.0
    );

    let mut hash: u64 = 0;
    for w in words.iter().take(2000) {
        for t in tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }], &mut scratch) {
            for b in t.bytes() {
                hash = hash.wrapping_mul(16_777_619).wrapping_add(u64::from(b));
            }
            hash = hash.wrapping_mul(16_777_619).wrapping_add(0xff);
        }
    }
    eprintln!("tag_hash {hash}");
}
