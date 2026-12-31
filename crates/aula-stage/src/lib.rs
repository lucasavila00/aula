//! The engine of a chapter. It plays the chapter's items on the narration clock, so that each
//! animation starts and ends on the words that it shows, and it measures the stage after each
//! animation of the order pass (the facts that the rules of a kit read).
//!
//! It is the one place where the objects of a chapter meet its words.
//! The object model (`aula-mobject`) knows no narration, the text and its times (`aula-timing`) know
//! no object, and the parts above it only read what it records. It does no I/O: the caller gives the
//! narration and takes the frames.
//!
//! A move that is longer than its words and a clip make the narration wait. The rules of a wait are here only: `aula-timing`
//! has the times that come out.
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
//! A change to the recorder or the sampler: run `packages/dev-scripts/test/oracle-frames.test.ts`.

pub mod ambient_motion;
pub mod chapter;
pub mod facts;
mod pace;
mod timeline;
pub mod trace;

pub use aula_mobject::Anim;
pub use chapter::{Chapter, ClipFile, FrameSink, Header, Options, Play, TimedMove, TimedParagraph};
pub use facts::{ArrowFact, Bounds, Camera, Object, PictureFact, RegionFact, StageFacts, TextFact};
pub use trace::Trace;
