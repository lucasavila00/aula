//! The narration of a text: how each word sounds, what the voice model gets for a sentence, and where each word starts in
//! the speech that the model gives.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `lexicon` | The words that the G2P reads badly: those of aula, and those of a project |
//! | `text` | The phonemes of a text, and the words that the G2P guesses |
//! | `speech` | The speech and the predicted time of one sentence ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)) |
//! | `cue` | The sentences of a cue one after the other, with their pauses |
//! | `stored` | The name and the bytes of a stored speech, and the files of the asset cache |
//! | `sentences` | The longest sentence for each voice |
//!
//! It is a separate crate because the `aula` program and the engine use it, and it needs nothing of the two: it has no
//! WebAssembly interface, it opens no file, and it runs no voice model. The caller gives each of them:
//!
//! - The neural G2P is a `text::G2p`.
//! - The voice model is a function that gets the tokens of a sentence (`speech::speak`, `speech::predict`).
//! - The caller reads and writes the files. `stored` says where they are.
//!
//! `src/bin/narration-types.rs` gives the types of the answers to TypeScript.

pub mod cue;
pub mod lexicon;
pub mod sentences;
pub mod speech;
pub mod stored;
pub mod text;
