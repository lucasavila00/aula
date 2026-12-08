//! Large-list identity for the faster tagger: tags and phonemes stay the same.

use std::time::Instant;

use aula_g2p::tagger::{TagInput, Tagger, TaggerScratch};
use aula_g2p::{Espeak, G2p};

struct PanicEspeak;

impl Espeak for PanicEspeak {
    fn text_to_phonemes(&mut self, text: &str) -> String {
        panic!("espeak should not run for lexicon words: {text:?}");
    }
}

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

#[test]
fn tags_and_phonemes_on_large_word_list() {
    let tagger =
        Tagger::new(include_bytes!("../data/tagger.bin"), include_str!("../data/symbols.txt"))
            .unwrap();
    let g2p = G2p::new().unwrap();
    let mut espeak = PanicEspeak;
    let words = gold_words(3000);
    assert_eq!(words.len(), 3000);
    let mut scratch = TaggerScratch::with_tokens(8);

    let mut tag_hash: u64 = 0;
    let mut phone_hash: u64 = 0;
    let start = Instant::now();
    for w in &words {
        let tags = tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }], &mut scratch);
        for t in tags {
            for b in t.bytes() {
                tag_hash = tag_hash.wrapping_mul(16_777_619).wrapping_add(u64::from(b));
            }
            tag_hash = tag_hash.wrapping_mul(16_777_619).wrapping_add(0xff);
        }
        let phonemes = g2p.phonemize(w, &mut espeak).expect(w);
        for b in phonemes.bytes() {
            phone_hash = phone_hash.wrapping_mul(16_777_619).wrapping_add(u64::from(b));
        }
        phone_hash = phone_hash.wrapping_mul(16_777_619).wrapping_add(0xff);
    }
    let ms = start.elapsed().as_secs_f64() * 1000.0;
    eprintln!(
        "large_list words={} tag_hash={tag_hash} phone_hash={phone_hash} time_ms={ms:.3}",
        words.len()
    );
    // Locked after a dump that matched the pre-speedup tag list on 5000 gold words, and after
    // the misaki fixture suite stayed green.
    assert_eq!(tag_hash, 12_476_069_567_513_851_759);
    assert_eq!(phone_hash, 14_863_472_108_341_078_179);
    assert!(ms < 120_000.0, "large list too slow: {ms} ms");
}

#[test]
fn phonemize_many_matches_one_each() {
    let g2p = G2p::new().unwrap();
    let mut espeak = PanicEspeak;
    let words = gold_words(64);
    let alone: Vec<String> =
        words.iter().map(|w| g2p.phonemize(w, &mut espeak).expect(w)).collect();
    let refs = words.to_vec();
    let many = g2p.phonemize_many(&refs, &mut espeak).unwrap();
    assert_eq!(many, alone);
}

/// eSpeak NG is not in this crate's tests: words that the dictionaries cannot read get no
/// phonemes.
struct NoEspeak;

impl Espeak for NoEspeak {
    fn text_to_phonemes(&mut self, _text: &str) -> String {
        String::new()
    }
}

/// More texts than the tagger work space holds (512 documents) go in batches. Each result
/// equals `phonemize` of that text alone.
#[test]
fn phonemize_many_over_the_document_limit() {
    let g2p = G2p::new().unwrap();
    let mut espeak = NoEspeak;
    let words = gold_words(600);
    assert_eq!(words.len(), 600);
    let many = g2p.phonemize_many(&words, &mut espeak).unwrap();
    let alone: Vec<String> =
        words.iter().map(|w| g2p.phonemize(w, &mut espeak).expect(w)).collect();
    assert_eq!(many, alone);
}

/// A text longer than the tagger work space (4096 tokens) is read in parts, with no panic.
/// In a batch it gives the same phonemes as alone.
#[test]
fn phonemize_a_text_over_the_token_limit() {
    let g2p = G2p::new().unwrap();
    let mut espeak = NoEspeak;
    let long = gold_words(5000).join(" ");
    let alone = g2p.phonemize(&long, &mut espeak).unwrap();
    assert!(alone.split(' ').count() >= 4500, "{}", alone.len());
    let short = "A short text.";
    let many = g2p.phonemize_many(&[short, &long, short], &mut espeak).unwrap();
    let short_alone = g2p.phonemize(short, &mut espeak).unwrap();
    assert_eq!(many, vec![short_alone.clone(), alone, short_alone]);
}
