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
    let mut scratch = TaggerScratch::with_limits(8, 64);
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

    let batch = [word("one"), word("two"), word("three"), word("four"), word("five")];
    let refs: [&[TagInput]; 5] =
        [&batch[0..1], &batch[1..2], &batch[2..3], &batch[3..4], &batch[4..5]];
    let (_, grouped) = measure(|| {
        let tags = tagger.tag_documents(&refs, &mut scratch);
        assert_eq!(tags.len(), refs.len());
    });
    assert_eq!(grouped.count, 0);
    assert_eq!(grouped.bytes, 0);

    // A document longer than the work space goes in parts: the work space does not grow, and
    // the only allocation is the result.
    let words = ["one", "two", "three", "four", "five", "six", "seven"];
    let long: Vec<TagInput> = (0..150).map(|i| word(words[i % words.len()])).collect();
    let (_, parts) = measure(|| {
        let tags = tagger.tag_any(&long, &mut scratch);
        assert_eq!(tags.len(), long.len());
    });
    assert_eq!(parts.count, 1);
    assert_eq!(parts.bytes, long.len() * std::mem::size_of::<&str>());
}

fn main() {
    tagger_inference_allocates_nothing();
    println!("test tagger_inference_allocates_nothing ... ok");
}
