//! The narration of a text: how each word sounds, what the voice model gets for a sentence, and where each word starts in
//! the speech that the model gives.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `lexicon` | The words that the G2P reads badly: those of aula, and those of a project |
//! | `text` | The phonemes of a text |
//! | `say` | The written and the spoken text of a `say` |
//! | `script` | The narration script of a video from its written text, and the problems of the text |
//! | `speech` | The speech and the predicted time of one sentence ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)) |
//! | `unclear` | The words of a cue whose reading is not clear |
//! | `chapters` | The steps of the work on a chapter: what each one takes and gives |
//! | `cue` | The sentences of a cue one after the other, with their pauses |
//! | `stored` | The name and the bytes of a stored speech, and the files of the asset cache |
//! | `sentences` | The longest sentence for each voice |
//! | `voice` | The voices of aula in native code: their models, and the speech of a sentence with its file |
//!
//! It is a separate crate because the `aula` program and the git + build server of aula-cloud use it, and that server does
//! not have the runtime of the commands. Only `voice` runs a model and reads a file. The caller gives the models to the
//! other modules:
//!
//! - The neural G2P is a `text::G2p`.
//! - The voice model is a function that gets the tokens of a sentence (`speech::speak`, `speech::predict`).
//! - The caller reads and writes the files. `stored` says where they are.
//!
//! `src/bin/narration-types.rs` gives the types of the calls and of their answers to TypeScript.

pub mod chapters;
pub mod cue;
pub mod lexicon;
mod say;
pub mod script;
pub mod sentences;
pub mod speech;
pub mod stored;
pub mod text;
pub mod unclear;
pub mod voice;
