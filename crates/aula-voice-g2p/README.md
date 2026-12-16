# aula-voice-g2p

<!-- cargo-rdme start -->

English text to the phonemes of the narrator. It is a port of misaki's British path, the G2P of
Kokoro, with the tokenizer and the part-of-speech tagger of spaCy. With it, aula gets the
phonemes that Kokoro gets, with no Python. `PosTagger` is spaCy's tokenizer and tagger of
Brazilian Portuguese (`pt_core_news_sm`) and of Spanish (`es_core_news_sm`), with no G2P.

It is a separate crate because the front end of the narrator is a different job from the
model: it has its own reference (misaki and spaCy) and its own parity tests. eSpeak NG is not in
this crate. The caller gives it, so this crate stays plain Rust, and eSpeak NG stays a separate
component.

<!-- cargo-rdme end -->
