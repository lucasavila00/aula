//! The engine of the aula videos.
//!
//! - [`chapter`]: [`Chapter`], the narration clock with frame-exact timing, written in rows:
//!   `chapter`, `paragraph`, `say`, `open`, `show` and `play`.
//! - [`text`]: [`ChapterText`], the script and storyboard a chapter writes (its text pass).
//! - [`audit`]: the layout checks that print `LAYOUT` lines.
//! - [`screen`]: the texts and dashed shapes on screen while each paragraph plays.
//! - [`narration`]: the narration ([`Narration`]) and the word clock.
//! - [`theme`]: the chrome: the workspace's [`Theme`] for the chapter card and the docked
//!   label.
//!
//! The engine does no I/O: the CLI reads the narration and passes a [`FrameSink`]
//! that rasterizes and encodes frames. In lint mode there is no sink: animations jump
//! to their end state and every check still runs.

pub mod audit;
pub mod chapter;
pub mod narration;
pub mod screen;
pub mod text;
pub mod theme;
pub mod trace;

pub use aula_core::Anim;
pub use aula_diagnostic::{Diagnostic, Location, Severity};
pub use chapter::{
    Chapter, DEFAULT_RUN_TIME, FrameSink, Header, IntoAnims, Options, Play, Theme, Timed,
};
pub use narration::Narration;
pub use screen::{Instant, Screen, Shown};
pub use text::{ChapterText, Move, ParagraphText, Place, Say};
pub use trace::{Leaf, Trace};
