//! The engine of a chapter. It plays the chapter's items on the narration clock, so that each
//! animation starts and ends on the words that it shows, and it measures the stage after each
//! animation of the order pass (the facts that the rules of a kit read).
//!
//! It is a separate crate because it is the one place where a chapter meets time. The object model
//! below it knows no time, and the parts above it only read what it records. It does no I/O: the
//! caller gives the narration and takes the frames.
//!
//! ## How a chapter runs
//!
//! The engine runs each chapter in three passes (`chapter`):
//!
//! | Pass | What it does |
//! | --- | --- |
//! | Text | Reads the items and calls no move. It gives the script and the storyboard. |
//! | Order (`checkChapter`) | Calls the moves in order, with no clock. The rule hooks read the stage after each play. |
//! | Render (`renderChapter`) | Calls each move once on the narration clock and records one scene (`aula-scene`). |
//!
//! A move takes the timing of its `show`: its plays share that time in proportion to their run
//! times, and the picture holds until the next `say`. `aula preview` and `aula export` draw the
//! frames of the scene in the renderer (`aula-render`).
//!
//! A change to the recorder or the sampler: run `packages/dev-scripts/test/oracle-frames.test.ts`
//! and `scene-prune.test.ts`.

pub mod camera;
pub mod chapter;
pub mod clock;
pub mod facts;
pub mod loader;
pub mod loudness;
pub mod markdown;
pub mod mix;
pub mod music;
pub mod narration;
pub mod pace;
pub mod resample;
pub mod saved;
pub mod sound;
pub mod stretch;
pub mod text;
pub mod timeline;
pub mod trace;

pub use aula_diagnostic::{Diagnostic, Location, Severity};
pub use aula_mobject::Anim;
pub use chapter::{Chapter, ClipFile, FrameSink, Header, Options, Play, TimedMove, TimedParagraph};
pub use clock::Clock;
pub use facts::{ArrowFact, Bounds, Object, PictureFact, RegionFact, StageFacts, TextFact};
pub use narration::Narration;
pub use pace::Pace;
pub use text::{
    ChapterText, Embed, EmbedKind, Move, ParagraphText, Place, Say, SayPart, SayTexts,
    has_inline_form, say_texts, words,
};
pub use trace::Trace;
