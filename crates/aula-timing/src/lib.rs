//! The text of a chapter, and when each part of it happens.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `text` | What a chapter says and shows: its heading, its spoken lines, its moves and its clips. It has the one function that splits a text into words. |
//! | `clock` | The one conversion between seconds, audio samples and frames, and the two rates of a video. |
//! | `narration` | When each word and each sentence of the speech starts. |
//! | `timeline` | Where each speech, each clip and each chapter is in the video. |
//! | `pace` | How fast the narrator speaks, and how long the silences and the still pictures are. |
//!
//! It is a separate crate because most of its users run no chapter. The captions, the sound and the
//! texts of the commands need only the words and their times. The crate that runs a chapter
//! (`aula-stage`) fills these types. It has no picture, no sound and no I/O.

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
