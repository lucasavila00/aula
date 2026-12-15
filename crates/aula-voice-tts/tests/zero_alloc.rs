//! One duration inference allocates nothing after the model is loaded.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_bench::alloc::{Counting, measure};
use aula_voice_tts::{Engine, Options, synthetic_weight_file};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn duration_inference_allocates_nothing() {
    let file = synthetic_weight_file(|_, _| {});
    let mut engine = Engine::new(&file).unwrap();
    let ids = [1u32, 20, 31, 44, 52, 60, 3, 18, 2];
    let (_, used) = measure(|| {
        let frames = engine.durations(&ids, &Options::default()).unwrap();
        assert_eq!(frames.len(), ids.len());
    });
    assert_eq!(used.count, 0);
    assert_eq!(used.bytes, 0);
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
