//! After the first call of that length, a duration inference allocates nothing, and a call for the sound allocates its
//! output and one list for the pitch.
//!
//! This file is its own process (`harness = false`), so the count is not mixed with other tests.

use aula_kernels::allocations::{Counting, measure};
use aula_voice_tts::{Engine, SpeechOptions, synthetic_weight_file};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn duration_inference_allocates_nothing() {
    let file = synthetic_weight_file(|_, _| {});
    let mut engine = Engine::new(&file).unwrap();
    let ids = [1u32, 20, 31, 44, 52, 60, 3, 18, 2];
    engine.durations(&ids, &SpeechOptions::default()).unwrap();
    let (_, again) = measure(|| {
        let frames = engine.durations(&ids, &SpeechOptions::default()).unwrap();
        assert_eq!(frames.len(), ids.len());
    });
    assert_eq!(again.count, 0);
    assert_eq!(again.bytes, 0);
}

fn speech_grows_no_work_space() {
    let file = synthetic_weight_file(|_, _| {});
    let mut engine = Engine::new(&file).unwrap();
    let ids: Vec<u32> = (0..160).map(|i| 1 + (i * 7) % 60).collect();
    engine.speak(&ids, &SpeechOptions::default()).unwrap();
    let (speech, again) = measure(|| engine.speak(&ids, &SpeechOptions::default()).unwrap());
    // The durations, the audio, and the phase of the pitch: an f64 for each frame, and one more.
    let frames = speech.durations.iter().sum::<u32>() as usize;
    let (durations, audio, phase) = (4 * ids.len(), 4 * speech.audio.len(), 8 * (frames + 1));
    assert_eq!((again.count, again.bytes), (3, durations + audio + phase));
}

fn main() {
    duration_inference_allocates_nothing();
    speech_grows_no_work_space();
    println!("test speech_grows_no_work_space ... ok");
    println!("test duration_inference_allocates_nothing ... ok");
}
