//! The tags of spaCy on a JSONL file of `[[text, norm, whitespace, tag], ...]` lines (path in
//! `AULA_G2P_TAGS`): `cargo test -p aula-voice-g2p --release --test tagger_parity -- --ignored`.

use aula_voice_g2p::tagger::{TagInput, Tagger, TaggerScratch};

#[test]
#[ignore = "needs a reference file from spaCy"]
fn tags_match_spacy() {
    let path = std::env::var("AULA_G2P_TAGS").expect("AULA_G2P_TAGS");
    let tagger = Tagger::from_static_symbols(
        include_bytes!("../data/tagger.bin"),
        include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        include_str!("../data/labels_en.txt"),
    )
    .unwrap();
    let (mut docs, mut bad, mut tokens) = (0, 0, 0);
    for line in std::fs::read_to_string(path).unwrap().lines() {
        let rows: Vec<(String, String, bool, String)> = serde_json::from_str(line).unwrap();
        let inputs: Vec<TagInput> = rows
            .iter()
            .map(|(text, norm, ws, _)| TagInput { text, norm, whitespace: *ws })
            .collect();
        let mut scratch = TaggerScratch::with_limits(&tagger, 1, inputs.len().max(1));
        let tags = tagger.tag(&inputs, &mut scratch);
        docs += 1;
        tokens += rows.len();
        let wrong: Vec<_> = rows
            .iter()
            .zip(tags)
            .filter(|(r, t)| r.3 != **t)
            .map(|(r, t)| (&r.0, &r.3, *t))
            .collect();
        if !wrong.is_empty() {
            bad += 1;
            if bad < 20 {
                eprintln!("{wrong:?}");
            }
        }
    }
    eprintln!("docs {docs} tokens {tokens} docs with a different tag {bad}");
    assert_eq!(bad, 0);
}
