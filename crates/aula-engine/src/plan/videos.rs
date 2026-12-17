//! The videos and the chapter targets of a run.

use crate::bindings::aula::engine::types::{ChapterText, Diagnostic};
use crate::bindings::exports::aula::engine::engine::{ListedVideo, RunPlan, RunVideo, VideoRun};

/// The videos of a run (`run-videos`).
pub(crate) fn run_videos(
    run: VideoRun,
    videos: Vec<ListedVideo>,
) -> Result<Vec<RunVideo>, Diagnostic> {
    let _ = (run, videos);
    todo!("run-videos")
}

/// The targets of a command (`run-targets`).
pub(crate) fn run_targets(
    names: Vec<String>,
    given: Vec<String>,
    preview: bool,
) -> Result<RunPlan, Diagnostic> {
    let _ = (names, given, preview);
    todo!("run-targets")
}

/// The cue of the paragraph that holds a line (`paragraph-cue`).
pub(crate) fn paragraph_cue(text: ChapterText, name: String, line: u32) -> Result<u32, Diagnostic> {
    let _ = (text, name, line);
    todo!("paragraph-cue")
}
