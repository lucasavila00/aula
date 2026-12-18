//! Large-list identity for the faster tagger: tags and phonemes stay the same.

use std::time::Instant;

use aula_voice_g2p::tagger::{TagInput, Tagger, TaggerScratch};
use aula_voice_g2p::{Espeak, G2p};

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
    let tagger = Tagger::from_static_symbols(
        include_bytes!("../data/tagger.bin"),
        include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        include_str!("../data/labels_en.txt"),
    )
    .unwrap();
    let g2p = G2p::new().unwrap();
    let mut espeak = PanicEspeak;
    let words = gold_words(3000);
    assert_eq!(words.len(), 3000);
    let mut scratch = TaggerScratch::with_limits(&tagger, 1, 8);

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

/// More texts than one tagger batch holds (512 documents) go in batches. Each result equals
/// `phonemize` of that text alone.
#[test]
fn phonemize_many_over_one_batch() {
    let g2p = G2p::new().unwrap();
    let mut espeak = PanicEspeak;
    let words = gold_words(600);
    assert_eq!(words.len(), 600);
    let many = g2p.phonemize_many(&words, &mut espeak).unwrap();
    let alone: Vec<String> =
        words.iter().map(|w| g2p.phonemize(w, &mut espeak).expect(w)).collect();
    assert_eq!(many, alone);
}

/// A text of `MAX_TOKENS` tokens is read. One more token is an error, not a panic, alone and
/// in a batch.
#[test]
fn a_text_over_the_token_limit_is_an_error() {
    let g2p = G2p::new().unwrap();
    let mut espeak = PanicEspeak;
    let words = gold_words(aula_voice_g2p::MAX_TOKENS + 1);
    let at_limit = words[..aula_voice_g2p::MAX_TOKENS].join(" ");
    let over = words.join(" ");
    assert_eq!(g2p.token_count(&at_limit).unwrap(), aula_voice_g2p::MAX_TOKENS);
    assert_eq!(g2p.token_count(&over).unwrap(), aula_voice_g2p::MAX_TOKENS + 1);
    assert!(!g2p.phonemize(&at_limit, &mut espeak).unwrap().is_empty());
    let want = format!("the text has 4097 tokens; the limit is {}", aula_voice_g2p::MAX_TOKENS);
    assert_eq!(g2p.phonemize(&over, &mut espeak).unwrap_err().0, want);
    assert_eq!(g2p.phonemize_many(&["a word", &over], &mut espeak).unwrap_err().0, want);
}

/// The 200 sentences of the parity file of a tagger (`data/tagger_<code>.jsonl`) in one batch
/// get the tags of one `tag` call each.
fn batch_matches_one_each(weights: &'static [u8], labels: &'static str, parity: &str) {
    let tagger = Tagger::from_static_symbols(
        weights,
        include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        labels,
    )
    .unwrap();
    let rows: Vec<Vec<(String, String, bool, String)>> = parity
        .lines()
        .map(|line| {
            let row: serde_json::Value = serde_json::from_str(line).unwrap();
            serde_json::from_value(row["tokens"].clone()).unwrap()
        })
        .collect();
    let docs: Vec<Vec<TagInput>> = rows
        .iter()
        .map(|doc| {
            doc.iter().map(|(text, norm, ws, _)| TagInput { text, norm, whitespace: *ws }).collect()
        })
        .collect();
    let refs: Vec<&[TagInput]> = docs.iter().map(|d| d.as_slice()).collect();
    let tokens = docs.iter().map(Vec::len).sum();
    let mut scratch = TaggerScratch::with_limits(&tagger, docs.len(), tokens);
    let batched = tagger.tag_documents(&refs, &mut scratch);
    let batched: Vec<Vec<&str>> = (0..batched.len()).map(|i| batched.get(i).to_vec()).collect();
    for (doc, want) in docs.iter().zip(batched) {
        assert_eq!(tagger.tag(doc, &mut scratch), want.as_slice());
    }
}

#[test]
fn pt_batch_matches_one_each() {
    batch_matches_one_each(
        include_bytes!("../data/tagger_pt.bin"),
        include_str!("../data/labels_pt.txt"),
        include_str!("data/tagger_pt.jsonl"),
    );
}

#[test]
fn es_batch_matches_one_each() {
    batch_matches_one_each(
        include_bytes!("../data/tagger_es.bin"),
        include_str!("../data/labels_es.txt"),
        include_str!("data/tagger_es.jsonl"),
    );
}
