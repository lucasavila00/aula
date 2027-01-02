//! # What it is
//!
//! A voice for a web page: a small core WebAssembly module, with no component model and no imports. The package
//! `@beff/aula-voice` ([`packages/aula-voice`](../../packages/aula-voice)) loads it in a worker and speaks one sentence at a time.
//!
//! It is one crate because it is a module of its own: a page downloads it only when a voice speaks in the browser.
//!
//! # What it refuses
//!
//! - **A second model.** The model that turns text into phonemes looks right here, and is not: `aula build` saved the
//!   phonemes, so the page does not download it.
//! - **A length that the build did not save.** The times of the video are fixed before the voice speaks.
//!
//! Its API has no text model, no voice name and no address of a file: the worker gives the bytes.
//!
//! # What it exports
//!
//! The exports, in the order of use:
//!
//! - `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes for the next call.
//! - `load() -> status`: takes the staged weight file of the voice. A negative status is an error, here and in `speak`: the
//!   bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
//! - `speak() -> n`: speaks the staged sentence, a list of `u32`: the first sample of its sound in the audio of
//!   the model and the sample after its last one, at the rate of the video, the number of its tokens, the tokens, the frames of each one, the number of
//!   the word of each one, then the characters of the words (`SpeechSentence` of `aula-contract`). The `n` samples
//!   (`f32`, mono, 48,000 a second) are at `samples_ptr()` until the next call.
//!
//! The pointers are byte addresses in the memory of the module. The memory can grow in `stage`, `load` and `speak`:
//! after them, the caller makes its views of the memory again.
//!
//! The functions are safe Rust. Only the names of the exports need `no_mangle`, which the workspace lint
//! `unsafe_code` counts as unsafe.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Find the words and the lengths of the tokens, and where the sound starts and ends | `aula build`, which saves them. It measured them with the same model in native code, whose sound is near this one, not equal (`packages/aula-cli/test/voice/native.test.ts` has the limits) |
//! | Run the model | `aula-voice-tts` |
//! | Play the samples, and mix them with the music | The player |
#![allow(unsafe_code)]

use std::cell::RefCell;

use aula_script::pace::{SentenceSound, cut_sentence};
use aula_sound::resample::resampled;
use aula_timing::SAMPLE_RATE;
use aula_voice_tts::{Engine, SpeechOptions};

/// The voice, the staged bytes, and what the last call gave.
#[derive(Default)]
struct State {
    voice: Option<Engine>,
    staged: Vec<u8>,
    samples: Vec<f32>,
    error: String,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

/// The value of `result`, or -1 with its error kept.
fn status(s: &mut State, result: Result<i32, String>) -> i32 {
    result.unwrap_or_else(|error| {
        s.error = error;
        -1
    })
}

/// The speech of the sentence `list`, as [`speak`] takes it.
fn speech(voice: &mut Engine, list: &[u32]) -> Result<Vec<f32>, String> {
    let [start, end, count, call @ ..] = list else {
        return Err("the sentence has no sound".into());
    };
    let count = *count as usize;
    let short = || {
        let (tokens, numbers) = (aula_diagnostic::count(count), aula_diagnostic::count(call.len()));
        format!("a sentence of {tokens} tokens has only {numbers} numbers")
    };
    let (tokens, text) = call.split_at_checked(3 * count).ok_or_else(short)?;
    let (ids, rest) = tokens.split_at(count);
    let (frames, words) = rest.split_at(count);
    let text: String = text.iter().filter_map(|&c| char::from_u32(c)).collect();
    let options = SpeechOptions { durations: Some(frames), text: &text, words };
    let spoken = voice.speak(ids, &options).map_err(|error| error.to_string())?;
    let rate = voice.rate().hertz();
    let to_model = |sample: u32| i64::from(sample) * i64::from(rate) / SAMPLE_RATE as i64;
    let sound = SentenceSound { start: to_model(*start), end: to_model(*end) };
    let mut samples = cut_sentence(&spoken.audio, sound, rate.into());
    voice.equalize(&mut samples);
    resampled(samples, rate, SAMPLE_RATE as u32)
}

/// The address of `len` bytes for the next call.
#[unsafe(no_mangle)]
extern "C" fn stage(len: u32) -> u32 {
    with(|s| {
        s.staged = vec![0; len as usize];
        s.staged.as_ptr() as usize as u32
    })
}

/// Takes the staged weight file.
#[unsafe(no_mangle)]
extern "C" fn load() -> i32 {
    with(|s| {
        let file = std::mem::take(&mut s.staged);
        let loaded = Engine::new(&file).map(|voice| s.voice = Some(voice));
        status(s, loaded.map(|()| 0).map_err(|error| error.to_string()))
    })
}

/// Speaks the staged sentence: the number of its samples.
#[unsafe(no_mangle)]
extern "C" fn speak() -> i32 {
    with(|s| {
        let bytes = std::mem::take(&mut s.staged);
        let list: Vec<u32> = bytes.as_chunks().0.iter().map(|n| u32::from_le_bytes(*n)).collect();
        let voice = s.voice.as_mut().expect("a loaded voice");
        let spoken = speech(voice, &list).map(|samples| {
            s.samples = samples;
            s.samples.len() as i32
        });
        status(s, spoken)
    })
}

/// The address of the samples of the last [`speak`].
#[unsafe(no_mangle)]
extern "C" fn samples_ptr() -> u32 {
    with(|s| s.samples.as_ptr() as usize as u32)
}

/// The address of the message of the last error.
#[unsafe(no_mangle)]
extern "C" fn error_ptr() -> u32 {
    with(|s| s.error.as_ptr() as usize as u32)
}

/// The length in bytes of the message of the last error.
#[unsafe(no_mangle)]
extern "C" fn error_len() -> u32 {
    with(|s| s.error.len() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn staged(bytes: &[u8]) {
        stage(bytes.len() as u32);
        with(|s| s.staged.copy_from_slice(bytes));
    }

    #[test]
    fn the_speech_of_a_saved_sentence_has_its_saved_samples() {
        staged(b"no weights");
        assert_eq!(load(), -1);
        assert!(error_len() > 0);
        staged(&aula_voice_tts::synthetic_weight_file(|_, _| ()));
        assert_eq!(load(), 0);
        // The start mark, two sounds, the period and the end mark.
        let (ids, frames) = ([0, 50, 51, 4, 0], [10, 6, 8, 4, 12]);
        let (sound, count, words) = ([6000, 14_400], [5], [0, 1, 1, 2, 0]);
        let text: Vec<u32> = "ab .".chars().map(u32::from).collect();
        let list = [&sound[..], &count, &ids, &frames, &words, &text].concat();
        let list = list.iter().flat_map(|n| n.to_le_bytes());
        staged(&list.collect::<Vec<u8>>());
        // 0.15 seconds before the sound and 0.2 seconds after it.
        assert_eq!(speak(), 14_400 - 6000 + 7200 + 9600);
        with(|s| assert!(s.samples.iter().any(|sample| *sample != 0.0)));
    }
}
