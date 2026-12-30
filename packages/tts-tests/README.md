# tts-tests

`test/native.test.ts` compares the two builds of the voice model (`crates/aula-voice-tts`): the native code of the `aula` program, and the WebAssembly of a page (`crates/aula-browser-voice`). They must speak a sentence with the same number of samples and nearly the same audio.

`scripts/onnx-output.ts` writes the output of ONNX Runtime for one sentence. The Rust test of the weight files (`crates/aula-voices/tests/voice_releases.rs`) compares the engine with it. This is a separate package because no other package needs ONNX Runtime.
