//! A duration inference allocates nothing after the first one of that length.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_kernels::allocations::{Counting, measure};
use aula_voice_tts::{Engine, Options, synthetic_weight_file};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn duration_inference_allocates_nothing() {
    let file = synthetic_weight_file(|_, _| {});
    let mut engine = Engine::new(&file).unwrap();
    let ids = [1u32, 20, 31, 44, 52, 60, 3, 18, 2];
    engine.durations(&ids, &Options::default()).unwrap();
    let (_, again) = measure(|| {
        let frames = engine.durations(&ids, &Options::default()).unwrap();
        assert_eq!(frames.len(), ids.len());
    });
    assert_eq!(again.count, 0);
    assert_eq!(again.bytes, 0);
}

fn main() {
    duration_inference_allocates_nothing();
    println!("test duration_inference_allocates_nothing ... ok");
}
