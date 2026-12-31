//! One inference of the neural G2P allocates nothing after the model is loaded.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

mod common;

use aula_kernels::allocations::{Counting, measure};
use aula_text_to_words::Language;
use aula_voice_g2p::neural::NeuralG2p;

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn g2p_inference_allocates_nothing() {
    let file = common::letters("{}", &[0xff; 8]);
    let mut g2p = NeuralG2p::new(Language::English, &file).unwrap();
    // The second sentence is longer than the first one, so it needs more space.
    for text in ["a cat sat.", "the cat sat on a mat, and then the dog sat on it too."] {
        let chars: Vec<char> = text.chars().collect();
        let (_, used) = measure(|| assert!(!g2p.inference(&chars).unwrap().is_empty()));
        assert_eq!(used.count, 0);
        assert_eq!(used.bytes, 0);
    }
}

fn main() {
    g2p_inference_allocates_nothing();
    println!("test g2p_inference_allocates_nothing ... ok");
}
