# aula-voice-g2p

<!-- cargo-rdme start -->

The front ends of the narrator: text to phonemes.

- `neural`: the neural G2P of aula-voice for English. One pass of a small transformer gives the
  phonemes, with no dictionary, no tagger and no eSpeak NG. The model is a file of the asset host.
- `espeak`: misaki's `EspeakG2P` for Brazilian Portuguese and Spanish, over eSpeak NG.
- `spoken`: numbers, amounts, dates and symbols as words, for each language.
- `PosTagger`: spaCy's tokenizer and tagger of Brazilian Portuguese (`pt_core_news_sm`) and of
  Spanish (`es_core_news_sm`), for the line breaks of the captions.

It is a separate crate because the front end of the narrator is a different job from the
model: it has its own references (aula-voice, misaki and spaCy) and its own parity tests. eSpeak
NG is not in this crate. The caller gives it, so this crate stays plain Rust, and eSpeak NG stays
a separate component.

<!-- cargo-rdme end -->
