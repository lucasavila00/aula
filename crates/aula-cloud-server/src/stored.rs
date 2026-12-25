//! The result of a build, `builds/<build id>.json`, written one time when it ends, and what the pages read of its site
//! (`sites.rs`). `log.rs` has its log. `docs/contracts/stored-data.md` has all the files.

use std::collections::BTreeMap;
use std::io::{self, Read as _};

use aula_contract::{BuildSeries, BuildSite, Finding, Snapshot, SnapshotVideo, Starts};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::files::Files;
use crate::records::BuildId;

/// The end of a build, the warnings of its check, and the time of each step that ran.
#[derive(Deserialize, Serialize)]
pub struct BuildResult {
    #[serde(flatten)]
    pub end: End,
    /// `warnings` of the metadata file. It is empty when the build has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order. A publish has none.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a build.
#[derive(Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: f64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum End {
    /// The build has a site.
    Passed {
        /// The id of the site.
        site: String,
        /// The ids of the videos of the site.
        videos: Vec<String>,
        #[serde(flatten)]
        said: Said,
    },
    /// The video or the repository is wrong: a new commit fixes it.
    Failed { errors: Vec<Finding> },
    /// The person has no build left in this hour. The text says when they can push again.
    Refused { errors: Vec<Finding> },
    /// The install stopped the build: its server stopped, for example in a deploy or a crash, or it came to a deadline.
    Stopped { errors: Vec<Finding> },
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
#[derive(Clone, Deserialize, Serialize)]
pub struct Said {
    /// The audio of each video, by its id.
    pub audio: BTreeMap<String, Audio>,
    /// `snapshot` of the metadata file.
    pub snapshot: Snapshot,
}

/// The audio of a video.
#[derive(Clone, Deserialize, Serialize)]
pub struct Audio {
    /// `narrator` of the metadata file: its first narrator.
    pub narrator: String,
    /// `starts` of its record in `mix.json`: when its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
}

/// A video of a build, with its times.
#[derive(Clone, Copy)]
pub struct SaidVideo<'a> {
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

/// What the pages read of a site: its rows in `sites` and `site_videos`.
pub struct Site {
    /// `site` of the metadata file.
    pub site: BuildSite,
    /// Its videos, in order. It has one or more.
    pub videos: Vec<SiteVideo>,
}

/// A row of `site_videos`, with no `player` and no `files`.
#[derive(Clone)]
pub struct SiteVideo {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub chapters: i64,
    /// Its length with its first narrator.
    pub seconds: f64,
    /// The path of its page in the site.
    pub page: String,
    /// The hash of its picture.
    pub picture: String,
    /// Its first narrator.
    pub narrator: String,
    /// The ids of its prebuilt voices.
    pub voices: Vec<String>,
    /// The version of aula that made it, and so of its player.
    pub aula: String,
}

impl Site {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.id == id)
    }

    /// The videos of `series`, in order.
    pub fn videos_of(&self, series: &BuildSeries) -> Vec<&SiteVideo> {
        series.videos.iter().filter_map(|id| self.video(id)).collect()
    }

    /// Each series that has a video, with its videos, in order.
    pub fn series(&self) -> impl Iterator<Item = (&BuildSeries, Vec<&SiteVideo>)> {
        let series = self.site.series.iter().map(|series| (series, self.videos_of(series)));
        series.filter(|(_, videos)| !videos.is_empty())
    }
}

impl Files {
    fn json<T: DeserializeOwned>(&self, key: &str) -> io::Result<Option<T>> {
        let Some(mut file) = self.read(key)? else { return Ok(None) };
        // From bytes, the parse takes about half of the time that it takes from a reader.
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        Ok(Some(serde_json::from_slice(&bytes)?))
    }

    /// The result of the build `id`, or `None` while it is not ended.
    pub fn result(&self, id: &BuildId) -> io::Result<Option<BuildResult>> {
        self.json(&result_key(id))
    }

    /// Keeps the result of the build `id`, and gives the one that the store has.
    pub fn keep_result(&self, id: &BuildId, result: BuildResult) -> io::Result<BuildResult> {
        self.write(&result_key(id), &serde_json::to_vec(&result)?)?;
        Ok(self.result(id)?.unwrap_or(result))
    }

    /// Whether the store has the result of the build `id`.
    pub fn has_result(&self, id: &BuildId) -> bool {
        self.has(&result_key(id))
    }
}

/// The key of the result of the build `id`.
fn result_key(id: &BuildId) -> String {
    format!("builds/{}.json", id.key())
}
