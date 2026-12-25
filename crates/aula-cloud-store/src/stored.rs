//! The result of a build, the column `result` of its row, written one time when it ends, with
//! what its videos say. `log.rs` has its log.

use std::collections::BTreeMap;

use aula_contract::{Finding, Snapshot, SnapshotVideo, Starts};
use serde::{Deserialize, Serialize};

/// The end of a build, the warnings of its check, and the time of each step that ran.
#[derive(Debug, Deserialize, Serialize)]
pub struct BuildResult {
    /// How it ended.
    #[serde(flatten)]
    pub end: End,
    /// `warnings` of the metadata file. It is empty when the build has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order. A publish has none.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a build.
#[derive(Debug, Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: f64,
}

/// How a build ended.
#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum End {
    /// The build has a site.
    Passed {
        /// The id of the site.
        site: String,
        /// The ids of the videos of the site.
        videos: Vec<String>,
        /// What the videos say.
        #[serde(flatten)]
        said: Said,
    },
    /// The video or the repository is wrong: a new commit fixes it.
    Failed {
        /// Its errors.
        errors: Vec<Finding>,
    },
    /// The person has no build left in this hour. The text says when they can push again.
    Refused {
        /// The limit that the person reached.
        errors: Vec<Finding>,
    },
    /// A person stopped the build (`stopped_by` of its row), or the install did: its server stopped, for example in a
    /// deploy or a crash, or it came to a deadline.
    Stopped {
        /// Why it stopped.
        errors: Vec<Finding>,
    },
}

impl End {
    /// What the videos of a build that passed say.
    pub fn said(self) -> Option<Said> {
        match self {
            Self::Passed { said, .. } => Some(said),
            Self::Failed { .. } | Self::Refused { .. } | Self::Stopped { .. } => None,
        }
    }

    /// Why the build has no site: the errors of its check, or one error with the text of the step that ended it. The row
    /// of the build has the step.
    pub fn errors(&self) -> &[Finding] {
        match self {
            Self::Passed { .. } => &[],
            Self::Failed { errors } | Self::Refused { errors } | Self::Stopped { errors } => errors,
        }
    }
}

/// What the videos of a build that passed say and show, and when.
#[derive(Debug, Deserialize, Serialize)]
pub struct Said {
    /// The audio of each video, by its id.
    pub audio: BTreeMap<String, Audio>,
    /// `snapshot` of the metadata file.
    pub snapshot: Snapshot,
}

/// The audio of a video.
#[derive(Debug, Deserialize, Serialize)]
pub struct Audio {
    /// `narrator` of the metadata file: its first narrator.
    pub narrator: String,
    /// `starts` of its record in `mix.json`: when its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
}

/// A video of a build, with its times.
#[derive(Clone, Copy)]
pub struct SaidVideo<'a> {
    /// The video.
    pub video: &'a SnapshotVideo,
    /// Its first narrator: where no player is on the page, each time is of this voice (ADR 57).
    pub narrator: &'a str,
    /// The times of each of its prebuilt voices.
    pub voices: &'a BTreeMap<String, Starts>,
}

impl Said {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<SaidVideo<'_>> {
        let Audio { narrator, starts } = self.audio.get(id)?;
        Some(SaidVideo {
            video: self.snapshot.videos.iter().find(|video| video.id == id)?,
            narrator,
            voices: starts,
        })
    }
}

impl<'a> SaidVideo<'a> {
    /// The times of its first narrator.
    pub fn starts(self) -> &'a Starts {
        // `speech::check` refuses a video whose first narrator is not a prebuilt voice.
        &self.voices[self.narrator]
    }
}
