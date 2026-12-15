//! The engine of a chapter. It plays the chapter's items on the narration clock, so that each
//! animation starts and ends on the words that it shows, and it measures the stage after each
//! animation of the order pass (the facts that the rules of a kit read).
//!
//! It is a separate crate because it is the one place where a chapter meets time. The object model
//! below it knows no time, and the parts above it only read what it records. It does no I/O: the
//! caller gives the narration and takes the frames.

pub mod camera;
pub mod chapter;
pub mod clock;
pub mod facts;
pub mod mix;
pub mod music;
pub mod narration;
pub mod pace;
pub mod resample;
pub mod stretch;
pub mod text;
pub mod timeline;
pub mod trace;

pub use aula_diagnostic::{Diagnostic, Location, Severity};
pub use aula_mobject::Anim;
pub use camera::{CameraMode, MODES};
pub use chapter::{
    Chapter, ClipFile, FrameSink, Header, IntoAnims, Length, MIN_PART, Options, Play, Played,
    Timed, TimedMove, TimedParagraph, TimedText,
};
pub use clock::Clock;
pub use facts::{ArrowFact, Bounds, Object, PictureFact, RegionFact, StageFacts, TextFact};
pub use narration::Narration;
pub use pace::Pace;
pub use text::{
    ChapterText, EMBED_TAIL, Embed, EmbedKind, Move, PHONEMES, ParagraphText, Place, Readers, Say,
    SayPart, SayTexts, has_inline_form, say_texts, words,
};
pub use trace::{Leaf, Trace};
