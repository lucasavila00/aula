//! The engine of the lonim videos.
//!
//! - [`scene`]: [`Scene`], the narration clock with frame-exact timing, written in rows:
//!   `chapter`, `paragraph`, `say`, `todo`, `show` and `play`.
//! - [`text`]: [`ChapterText`], the script and storyboard a scene writes (its text pass).
//! - [`audit`]: the layout checks that print `LAYOUT` lines.
//! - [`narration`]: `narration.meta.json` and the word clock.
//! - [`labels`]: the label rules shared with the storyboard check.
//! - [`theme`]: the chrome: `label` (text), and the workspace's [`Theme`] for the chapter card
//!   and the docked label.
//!
//! The engine does no I/O: the CLI reads the narration and passes a [`FrameSink`]
//! that rasterizes and encodes frames. In lint mode there is no sink: animations jump
//! to their end state and every check still runs.

pub mod audit;
pub mod labels;
pub mod narration;
pub mod scene;
pub mod text;
pub mod theme;

pub use lonim_core::Anim;
pub use lonim_diagnostic::{Diagnostic, Location, Severity};
pub use narration::Meta;
pub use scene::{
    Chapter, DEFAULT_RUN_TIME, FrameSink, IntoAnims, Options, Paragraph, Play, Scene, Theme, Timed,
};
pub use text::{ChapterText, Move, ParagraphText, Place, Say};
