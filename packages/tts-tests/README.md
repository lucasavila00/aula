# tts-tests

Tests of the narrator's inference engine (`crates/aula-voice-tts`) through the engine component, as JavaScript calls it: hard inputs, fixed hashes of the output, and comparisons with ONNX Runtime.

It is a separate package because these tests need ONNX Runtime and the model files, which no other package needs. They test the Rust crate from the outside, the way that the CLI and the browser call it.
