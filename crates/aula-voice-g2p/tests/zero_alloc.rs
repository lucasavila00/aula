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
        include_bytes!("../data/tagger.bin"),
        include_bytes!(concat!(env!("OUT_DIR"), "/symbols.bin")),
        include_str!("../data/labels_en.txt"),
    )
    .unwrap();
    let mut scratch = TaggerScratch::with_limits(&tagger, 8, 64);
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
}

/// The same with the Brazilian Portuguese weights: 550 labels, a wider score product.
fn pt_tagger_inference_allocates_nothing() {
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
    let refs: [&[TagInput]; 2] = [&doc[0..2], &doc[2..5]];
    let (_, grouped) = measure(|| {
        let tags = tagger.tag_documents(&refs, &mut scratch);
        assert_eq!(tags.len(), refs.len());
    });
    assert_eq!(grouped.count, 0);
    assert_eq!(grouped.bytes, 0);
}

fn main() {
    tagger_inference_allocates_nothing();
    println!("test tagger_inference_allocates_nothing ... ok");
    pt_tagger_inference_allocates_nothing();
    println!("test pt_tagger_inference_allocates_nothing ... ok");
}
