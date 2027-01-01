//! # What it is
//!
//! The run of one chapter: it plays the items of a chapter (`paragraph`, `say`, `show`, `embed`) and the calls of its
//! moves on the clock of the narration, so that each animation starts and ends on its words. It knows the words of a video:
//! chapter, paragraph, move, clip, narration, ambient motion.
//!
//! It is one crate because the objects of a chapter meet its words only here. `aula-mobject` knows no narration, and
//! `aula-timing` knows no object.
//!
//! # What it refuses
//!
//! - **The form of a scene.** To keep each step as bytes looks right here, but `aula-scene` does it: this crate gives each
//!   step to a `FrameSink` and does not know what keeps it.
//! - **A rule of style.** Whether a move is too slow or a text too small is a rule of `@beff/aula-method`. This crate gives
//!   the facts that the rule reads. A problem of this crate is a chapter that cannot run as it is written.
//! - **A voice.** The times of the words come in as a narration.
//!
//! It opens no file: the caller read the length of a clip.
//!
//! # What it exports
//!
//! In the order of the life of a chapter:
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `Chapter` | The run. `text_pass`, `order_pass` and `new` start one of its three passes, `scene` starts a Manim `construct` with no narration, and `finish` ends it. The items (`header`, `paragraph`, `say`, `show`, `open`, `embed`) and the calls of a move (`play`, `wait`, `add`, `clear`, `fade_all`) are its functions, one for each call of the author |
//! | `Play` | The animations of one `play`, with its run time |
//! | `ClipFile` | What the caller read in the file of a clip |
//! | `FrameSink` | It gets each step of the render pass, with what the animations declare |
//! | `StageFacts` and the types of its fields | What is on the screen after an animation of the order pass, in the numbers that a rule reads |
//! | `TimedMove`, `TimedParagraph` | Each move and each paragraph on the clock, for the rules of the clock. `Chapter::timeline` gives all the times to the commands and to the player |
//! | `ambient_motion` | The slow movement of the picture of a chapter, as keys. The sampler of the scene uses the same curve (`ease`) |
//!
//! The three passes (`chapter`):
//!
//! | Pass | What it does |
//! | --- | --- |
//! | Text | Reads the items and calls no move. It gives the script and the storyboard |
//! | Order (`checkChapter`) | Calls the moves in order, with no clock. The rules read the stage after each play |
//! | Render (`renderChapter`) | Calls each move once on the clock of the narration, and gives each step to the sink |
//!
//! A move takes the timing of its `show`: its plays share that time in proportion to their run times, and the picture holds
//! until the next `say`. A move that is longer than its words makes the narration wait, and a clip too. The rules of a wait are
//! here only: `aula-timing` has the times that come out.
//!
//! A change to the recorder or the sampler: run `packages/dev-scripts/test/oracle-frames.test.ts`.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Have the shapes, the text and the animations | `aula-mobject` |
//! | Store the steps as a scene | `aula-scene` |
//! | Have the types of the text, the words and the times | `aula-timing` |
//! | Find the times of the words in a speech, or estimate them | `aula-narration` and `aula-script` |
//! | Call the code of a chapter | `@beff/aula`, through `aula-engine` |

pub mod ambient_motion;
pub mod chapter;
pub mod facts;
mod pace;
mod timeline;

pub use chapter::{Chapter, ClipFile, FrameSink, Play, TimedMove, TimedParagraph};
pub use facts::{
    ArrowFact, Bounds, Camera, ObjectFact, PictureFact, RegionFact, StageFacts, TextFact,
};
