//! # What it is
//!
//! The text of a chapter, and when each part of it happens, as plain data. It is the timeline of a video editor, but for the
//! videos of aula: a time comes from a spoken word. It knows the words of a chapter: heading, `say`, move, clip, cue.
//!
//! It is one crate because the crate that makes a time and the crates that read it are different. The captions, the music
//! and the page read the times, and must not get the run of a chapter or a voice.
//!
//! # What it refuses
//!
//! - **How a time is decided.** A move or a clip can make the speech wait, and that looks right here, because it changes each
//!   time after it. `aula-stage` has it: only the run of a chapter has a wait. This crate has the result.
//! - **A rule of one user.** Which still pictures a preview has is in `aula-check`, and where a chapter starts in the sound of
//!   a faster player is in `aula-sampler`.
//!
//! Its API has no picture, no voice and no file.
//!
//! # What it exports
//!
//! | Module | Why it is here |
//! | --- | --- |
//! | `text` | What a chapter says and shows: its heading, its spoken lines, its moves and its clips. `words` is the one function that splits a text into words: a word has no name, only its number |
//! | `clock` | The one conversion between seconds, audio samples and frames, and the two rates of a video. Two crates that round in different ways put a word and its picture at different places |
//! | `narration` | When each word and each sentence of the speech starts. `sample_at` is also the estimate of a word when no voice spoke |
//! | `timeline` | Where each speech, each clip and each chapter is. `video` puts the chapters one after the other: its users have the same start of each one. `sounds` puts the silence of each wait in a speech |
//! | `pace` | How fast the narrator speaks, and how long the silences and the still pictures are. A report and a rule of a kit have the same numbers |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Run a chapter, and fill these types | `aula-stage` |
//! | The times of a text: from its speech, or with no voice | `aula-script` |
//! | The speech, with the place of each word in it | `aula-narration` |
//! | Mix the sound | `aula-sound` |
//! | Make the captions from the times of the words | `aula-caption` |

pub mod clock;
pub mod narration;
pub mod pace;
pub mod text;
pub mod timeline;

pub use clock::{Clock, FPS, SAMPLE_RATE};
pub use narration::Narration;
pub use pace::Pace;
pub use text::{
    ChapterText, Embed, EmbedKind, Move, ParagraphText, Say, SayPart, has_inline_form, words,
};
