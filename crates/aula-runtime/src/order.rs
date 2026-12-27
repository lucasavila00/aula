//! The order in which the work of a command starts, when more pieces wait than can run.

/// What a piece of work makes. The first one here starts first: the checks, because a person waits for them, and then the
/// last thing that a file needs, so that few pictures and sounds wait in memory.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Layer {
    /// A finding.
    Check,
    /// The video of a chapter of an MP4 file.
    Render,
    /// The saved files of a chapter.
    Save,
    /// The sound of a chapter.
    Mix,
    /// The picture of a chapter.
    Draw,
    /// The speech of a sentence, or its times.
    Speech,
}

impl Layer {
    /// The piece of work, for the error of one that is too large.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Check => "a check",
            Self::Render => "the video of a chapter",
            Self::Save | Self::Mix => "the sound of a chapter",
            Self::Draw => "a sheet of pictures",
            Self::Speech => "a sentence",
        }
    }
}

/// The place of a piece of work in its command: by its layer, then in the order of the project. The comparison of two values
/// is the whole rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Order {
    pub layer: Layer,
    pub video: usize,
    pub voice: usize,
    pub chapter: usize,
    pub sentence: usize,
}

impl Order {
    /// The first piece of `layer`.
    pub const fn first(layer: Layer) -> Self {
        Self { layer, video: 0, voice: 0, chapter: 0, sentence: 0 }
    }
}
