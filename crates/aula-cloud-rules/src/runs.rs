//! The state of a run, the captions of a download, and how a sentence of a narrator got its sound.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The state of a run (ADR 39): `queued` (it waits for a place to run) and `running` are not ended;
/// `passed`, `failed` and `stopped` are ended.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum RunState {
    Queued,
    Running,
    Passed,
    Failed,
    Stopped,
}

impl RunState {
    /// Whether the run is queued or running.
    pub const fn is_active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

/// Where the captions of an MP4 file are: in a track that the viewer turns on and off, in the picture, or not in the file.
#[derive(Clone, Copy, Debug, Deserialize, JsonSchema, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum DownloadCaptions {
    Track,
    Picture,
    Off,
}

/// How a sentence got its sound.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum SpeechResult {
    /// The speech server spoke it.
    New,
    /// The install had its sound.
    Cached,
    /// It got none: the answer was an error.
    Failed,
}
