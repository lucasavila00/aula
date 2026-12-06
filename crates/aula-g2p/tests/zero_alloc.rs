//! One tagger inference allocates nothing after the model is loaded.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_bench::alloc::{Counting, measure};
use aula_g2p::tagger::{TagInput, Tagger, TaggerScratch};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn word(text: &str) -> TagInput<'_> {
    TagInput { text, norm: text, whitespace: true }
}

fn tagger_inference_allocates_nothing() {
    let tagger =
        Tagger::new(include_bytes!("../data/tagger.bin"), include_str!("../data/symbols.txt"))
            .unwrap();
    let mut scratch = TaggerScratch::with_tokens(64);
    let one = [word("hello")];
    let (_, used) = measure(|| {
        let tags = tagger.tag(&one, &mut scratch);
        assert_eq!(tags.len(), 1);
    });
    assert_eq!(used.count, 0);
    assert_eq!(used.bytes, 0);

    let doc = [word("one"), word("two"), word("three"), word("four"), word("five")];
    let (_, many) = measure(|| {
        let tags = tagger.tag(&doc, &mut scratch);
        assert_eq!(tags.len(), doc.len());
    });
    assert_eq!(many.count, 0);
    assert_eq!(many.bytes, 0);
}

fn main() {
    tagger_inference_allocates_nothing();
    println!("test tagger_inference_allocates_nothing ... ok");
}
