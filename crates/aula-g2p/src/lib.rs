//! English text to Kokoro phonemes: misaki's British path, as Kokoro's `KPipeline(lang_code="b")`
//! calls it (misaki 0.9.4, `en.G2P(trf=False, british=True)`), with the tokenizer and the
//! part-of-speech tagger of spaCy's `en_core_web_sm` 3.8.0.

pub mod numbers;
pub mod pyunicode;
pub mod tagger;
pub mod tokenizer;
