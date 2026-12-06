//! Duration and speak inference allocate nothing after the model is loaded and warmed.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_bench::alloc::{Counting, measure};
use aula_tts::{Engine, Options, synthetic_weight_file};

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

fn speak_allocates_nothing_when_warm() {
    let file = synthetic_weight_file(|_, _| {});
    let mut engine = Engine::new(&file).unwrap();
    let ids = [1u32, 20, 31, 44, 52, 60, 3, 18, 2];
    // First speak sizes the audio work space.
    let samples = {
        let warm = engine.speak(&ids, &Options::default()).unwrap();
        let samples = warm.audio.len();
        assert!(samples > 0);
        samples
    };
    let (_, used) = measure(|| {
        let speech = engine.speak(&ids, &Options::default()).unwrap();
        assert_eq!(speech.audio.len(), samples);
        assert_eq!(speech.durations.len(), ids.len());
    });
    assert_eq!(used.count, 0, "warm speak must allocate nothing");
    assert_eq!(used.bytes, 0);
    let (_, again) = measure(|| {
        let speech = engine.speak(&ids, &Options::default()).unwrap();
        assert_eq!(speech.audio.len(), samples);
    });
    assert_eq!(again.count, 0);
    assert_eq!(again.bytes, 0);
}

fn main() {
    duration_inference_allocates_nothing();
    println!("test duration_inference_allocates_nothing ... ok");
    speak_allocates_nothing_when_warm();
    println!("test speak_allocates_nothing_when_warm ... ok");
}
