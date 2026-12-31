# aula-browser-voice

<!-- cargo-rdme start -->

## What it is

A voice for a web page: a small core WebAssembly module, with no component model and no imports. The package
`@beff/aula-voice` ([`packages/aula-voice`](../../packages/aula-voice)) loads it in a worker and speaks one sentence at a time.

It is one crate because it is a module of its own: a page downloads it only when a voice speaks in the browser.

## What it refuses

- **A second model.** The model that turns text into phonemes looks right here, and is not: `aula build` saved the
  phonemes, so the page does not download it.
- **A length that the build did not save.** The times of the video are fixed before the voice speaks.

Its API has no text model, no voice name and no address of a file: the worker gives the bytes.

## What it exports

The exports, in the order of use:

- `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes for the next call.
- `load() -> status`: takes the staged weight file of the voice. A negative status is an error, here and in `speak`: the
  bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
- `speak() -> n`: speaks the staged sentence, a list of `u32`: the first sample of its sound in the audio of
  the model and the sample after its last one, at the rate of the video, the number of its tokens, the tokens, the frames of each one, the number of
  the word of each one, then the characters of the words (`SpeechSentence` of `aula-contract`). The `n` samples
  (`f32`, mono, 48,000 a second) are at `samples_ptr()` until the next call.

The pointers are byte addresses in the memory of the module. The memory can grow in `stage`, `load` and `speak`:
after them, the caller makes its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the workspace lint
`unsafe_code` counts as unsafe.

## What it does not do

| Work | Who does it |
| --- | --- |
| Find the words and the lengths of the tokens, and where the sound starts and ends | `aula build`, which saves them. It measured them with the same model in native code, whose sound is near this one, not equal (`packages/aula-cli/test/voice/native.test.ts` has the limits) |
| Run the model | `aula-voice-tts` |
| Play the samples, and mix them with the music | The player |

<!-- cargo-rdme end -->
