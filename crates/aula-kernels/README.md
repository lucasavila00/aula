# aula-kernels

<!-- cargo-rdme start -->

The float kernels that the narrator's model, the neural G2P and the part-of-speech tagger share: the
matrix product, the transformer stack and the other small operations that set the bits of their
output. It also has the readers of their weight files: safetensors, half floats and JSON.

It is a separate crate so that these kernels have one home. aula must give the same bits on
every run and on every target, and two copies of a kernel would drift apart. `aula-voice-tts` and
`aula-voice-g2p` call this crate. Do not copy its functions back into either one.

<!-- cargo-rdme end -->
