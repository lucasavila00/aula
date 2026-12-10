//! The engine of a chapter. It plays the chapter's rows on the narration clock, so that each
//! animation starts and ends on the words that it shows, and it checks the layout while the chapter
//! plays.
//!
//! It is a separate crate because it is the one place where a chapter meets time. The object model
//! below it knows no time, and the parts above it only read what it records. It does no I/O: the
//! caller gives the narration and takes the frames.

pub mod audit;
pub mod camera;
pub mod chapter;
pub mod mix;
pub mod music;
pub mod narration;
pub mod pace;
pub mod resample;
pub mod screen;
pub mod stretch;
pub mod text;
pub mod trace;

pub use aula_core::Anim;
pub use aula_diagnostic::{Diagnostic, Location, Severity};
pub use camera::{CameraMode, MODES};
pub use chapter::{
    Chapter, ClipFile, FAST_CHAPTER, FrameSink, HELD_SPEECH, Header, IntoAnims, LONG_PARAGRAPH,
    LONG_WAIT, Length, MIN_PART, Options, Play, Played, SLOW_MOVE, Timed,
};
pub use narration::Narration;
pub use pace::Pace;
pub use screen::{Instant, Screen, Shown};
pub use text::{
    ChapterText, EMBED_TAIL, Embed, EmbedKind, Move, PHONEMES, ParagraphText, Place, Readers, Say,
    SayPart, SayTexts, has_inline_form, say_texts, words,
};
pub use trace::{Leaf, Trace};
