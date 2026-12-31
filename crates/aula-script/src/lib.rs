//! # What it is
//!
//! The rules of a narration that need no voice: which sentences a video says, how long the silence between them is, and when
//! each word starts. It is the data and the rules of a script, as a subtitle library has for its texts, but for the videos of
//! aula. It knows the words of a video: heading, paragraph, sentence, pause.
//!
//! It is one crate because the engine and the voice module of the page need these rules, and must not get the model that
//! reads text.
//!
//! # What it refuses
//!
//! - **What needs a reading of a word or the answer of a model.** The phonemes of a sentence look right here, because its
//!   sound is cut here. `aula-narration` has them.
//! - **What needs a picture.** The text comes from a chapter, but no animation does.
//!
//! It opens no file: the caller gives the text and the samples.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `narration`: `script`, with `Text`, `Texts`, `Line`, `Kind` and `Pauses` | What a video says, in order, with the silence after each part |
//! | `narration::narration` | When each word and each sentence starts, from the lengths of the speech |
//! | `narration::estimate`, `narration::estimate_seconds` | The same with no voice, from the speed of each language. A video that is too long stops before a voice speaks, and a test gets the times of a chapter |
//! | `sentences` | Where a sentence of a text ends. The captions end there too, so the text and the sound change together |
//! | `pace` | The silence around the sound of a sentence: where the sound starts and ends in the samples, and the cut with its margins. The page cuts a sentence as the build does |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | The marks and the short words of each language | `aula-text-to-words` |
//! | Change a text into phonemes and into speech, and find the problems of the text | `aula-narration` |
//! | Put the sentences of a paragraph one after the other, with the place of each word in their speech | `aula-narration` |
//! | Keep the text and the times of a chapter as data | `aula-timing` |
//! | Move the pictures on these times | `aula-stage` |

pub mod narration;
pub mod pace;
pub mod sentences;
