# aula-browser-voice

<!-- cargo-rdme start -->

The voice of a live player as a small core WebAssembly module, with no component model and no imports. The voice
worker of the web app loads it and speaks one sentence at a time.

`aula build` saves the tokens of each sentence, the length and the word of each token, and where the sound starts and
ends. So this module guesses no word, and it samples no length: the speech has exactly as many
samples as the times of the video have for it. The build measured it with the same model in native code, whose sound is
near this one, not equal (`packages/aula-cli/test/voice/native.test.ts` has the limits).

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

<!-- cargo-rdme end -->
