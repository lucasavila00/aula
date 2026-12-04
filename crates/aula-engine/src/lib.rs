//! The engine of the aula videos.
//!
//! - [`chapter`]: [`Chapter`], the narration clock with frame-exact timing, written in rows:
//!   `chapter`, `paragraph`, `say`, `open`, `show` and `play`.
//! - [`text`]: [`ChapterText`], the script and storyboard a chapter writes (its text pass).
//! - [`audit`]: the layout checks of the order pass.
//! - [`screen`]: the texts and dashed shapes on screen while each paragraph plays.
//! - [`narration`]: the narration ([`Narration`]) and the word clock.
//!
//! The engine does no I/O: the CLI reads the narration and passes a [`FrameSink`]
//! that rasterizes and encodes frames. In lint mode there is no sink: animations jump
//! to their end state and every check still runs.

pub mod audit;
pub mod chapter;
pub mod narration;
pub mod screen;
pub mod text;
pub mod trace;

pub use aula_core::Anim;
pub use aula_diagnostic::{Diagnostic, Location, Severity};
pub use chapter::{
    Chapter, ClipFile, FrameSink, Header, IntoAnims, LONG_WAIT, Length, MIN_PART, Options, Play,
    Played, SLOW_MOVE, Timed,
};
pub use narration::Narration;
pub use screen::{Instant, Screen, Shown};
pub use text::{
    ChapterText, EMBED_TAIL, Embed, EmbedKind, Move, PHONEMES, ParagraphText, Place, Say, SayPart,
    SayTexts, has_inline_form, say_texts, words,
};
pub use trace::{Leaf, Trace};
