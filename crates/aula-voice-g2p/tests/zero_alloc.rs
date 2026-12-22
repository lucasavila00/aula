//! One tagger inference allocates nothing after the model is loaded.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_bench::alloc::{Counting, measure};
use aula_voice_g2p::tagger::{TagInput, Tagger, TaggerScratch};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn word(text: &str) -> TagInput<'_> {
    TagInput { text, norm: text, whitespace: true }
}

fn tagger_inference_allocates_nothing() {
    let tagger = Tagger::from_static_symbols(
        include_bytes!("../data/tagger_pt.bin"),
        include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        include_str!("../data/labels_pt.txt"),
    )
    .unwrap();
    let mut scratch = TaggerScratch::with_limits(&tagger, 8, 64);
    let doc = [word("o"), word("gráfico"), word("sobe"), word("devagar"), word(".")];
    let (_, used) = measure(|| {
        let tags = tagger.tag(&doc, &mut scratch);
        assert_eq!(tags.len(), doc.len());
    });
    assert_eq!(used.count, 0);
    assert_eq!(used.bytes, 0);
}

fn main() {
    tagger_inference_allocates_nothing();
    println!("test tagger_inference_allocates_nothing ... ok");
}
