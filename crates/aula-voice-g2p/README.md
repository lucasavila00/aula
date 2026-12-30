# aula-voice-g2p

<!-- cargo-rdme start -->

The front end of the narrator: text to phonemes.

`neural` is the neural G2P of aula-voice for English, Brazilian Portuguese and Spanish. One pass of a small
transformer gives the phonemes, with no dictionary and no tagger. The model of each language is a file of the asset
host. It reads the text as `aula-spoken` writes it: with words in place of numbers and signs.

It is a separate crate because the front end of the narrator is a different job from the
model: it has its own reference (the Python model of aula-voice) and its own parity tests.

<!-- cargo-rdme end -->
