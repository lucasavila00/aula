//! The steps and the ffmpeg arguments of `aula export`.

use crate::bindings::aula::engine::types::Diagnostic;
use crate::bindings::exports::aula::engine::engine::{
    ExportOptions, ExportSteps, TimedVideo, VideoFormat,
};

/// The format of the export (`export-format`).
pub(crate) fn export_format(height: Option<u32>, fps: Option<u32>) -> VideoFormat {
    let _ = (height, fps);
    todo!("export-format")
}

/// The plan of the export (`export-plan`).
pub(crate) fn export_plan(
    video: TimedVideo,
    options: ExportOptions,
) -> Result<ExportSteps, Diagnostic> {
    let _ = (video, options);
    todo!("export-plan")
}

/// The sync line (`export-sync`).
pub(crate) fn export_sync(
    out: String,
    video: f64,
    narration: f64,
    fps: u32,
) -> Result<String, Diagnostic> {
    let _ = (out, video, narration, fps);
    todo!("export-sync")
}
