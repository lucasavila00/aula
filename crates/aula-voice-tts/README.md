# aula-voice-tts

<!-- cargo-rdme start -->

The narrator's inference engine: the narrator's model, from a weight file and tokens to audio
and the duration of each token.

It is a separate crate because aula must give the same bytes on every run and on every target,
WebAssembly and native, and a general inference runtime does not promise that. So this engine is
plain safe Rust on one thread, with its own math, and it does no I/O.

A model can take its pitch, its voicing and its energy from a network that starts from noise (`prosody` in the
`student_config` of its config.json: `src/flow.rs`), and the lengths of its tokens from another one (`durations`). The noise is a function of the tokens, so the same text
still gives the same bytes.

A model can have an equalizer (`eq` in the `student_config` of its config.json: `src/eq.rs`). `Engine::equalize`
applies it as the last step of a sentence, so each player and each stored speech of the voice has it.

<!-- cargo-rdme end -->
