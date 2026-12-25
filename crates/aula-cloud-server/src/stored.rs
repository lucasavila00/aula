//! The two JSON files of a build: its result `builds/<build id>.json`, written one time when it ends,
//! and its site `sites/<site id>.json`. `docs/contracts/stored-data.md` has all the files.

use std::collections::BTreeMap;
use std::io::{self, Read as _};

use aula_cloud_contract::BuildStep;
use aula_contract::{
    BuildSeries, BuildSite, BuildVideo, BuildWarning, Snapshot, SnapshotVideo, Starts, VideoMix,
};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::files::Files;
use crate::records::BuildId;
use crate::sites::Place;

/// The end of a build, the warnings of its check, and the time of each step that ran.
#[derive(Deserialize, Serialize)]
pub struct BuildResult {
    #[serde(flatten)]
    pub end: End,
    /// `warnings` of the metadata file. It is empty when the build has none.
    pub warnings: Vec<BuildWarning>,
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

impl From<StepTime> for BuildStep {
    fn from(StepTime { step, ms }: StepTime) -> Self {
        Self { step, ms }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "state", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum End {
    /// The build has a site, and its audio is in the store.
    Passed {
        /// The id of the site.
        site: String,
        /// The ids of the videos of the site.
        videos: Vec<String>,
        #[serde(flatten)]
        said: Said,
    },
    /// The video or the repository is wrong: a new commit fixes it.
    Failed { errors: String },
    /// The person has no build left in this hour. The text says when they can push again.
    Refused { errors: String },
    /// The server stopped the build, for example in a deploy or at a deadline: a person retries it.
    Stopped { errors: String },
}

impl End {
    /// What the videos of a build that passed say.
    pub fn said(self) -> Option<Said> {
        match self {
            Self::Passed { said, .. } => Some(said),
            Self::Failed { .. } | Self::Refused { .. } | Self::Stopped { .. } => None,
        }
    }

    /// Why the build has no site.
    pub fn errors(&self) -> Option<&str> {
        match self {
            Self::Passed { .. } => None,
            Self::Failed { errors } | Self::Refused { errors } | Self::Stopped { errors } => {
                Some(errors)
            }
        }
    }
}

/// What the videos of a build that passed say and show, and when.
#[derive(Deserialize, Serialize)]
pub struct Said {
    /// The audio of each video, by its id.
    pub audio: BTreeMap<String, Audio>,
    /// `snapshot` of the metadata file.
    pub snapshot: Snapshot,
}

/// The audio of a video.
#[derive(Deserialize, Serialize)]
pub struct Audio {
    /// `narrator` of the metadata file: its first narrator.
    pub narrator: String,
    /// Its record in `mix.json`. The server checked its `files` and its `starts`, and does not read its `player`.
    #[serde(flatten)]
    pub mix: VideoMix,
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
        let Audio { narrator, mix } = self.audio.get(id)?;
        Some(SaidVideo {
            video: self.snapshot.videos.iter().find(|video| video.id == id)?,
            narrator,
            voices: &mix.starts,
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

/// The record of a site.
#[derive(Deserialize, Serialize)]
pub struct Site {
    /// The version of aula that made it, and so of its player.
    pub aula: String,
    /// `site` of the metadata file.
    pub site: BuildSite,
    /// `videos` of the metadata file. `thumbnail` is the name of the picture in `stills/<project id>/`.
    pub videos: Vec<BuildVideo>,
    /// Each file by its path in the site.
    pub files: BTreeMap<String, Place>,
}

impl Site {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&BuildVideo> {
        self.videos.iter().find(|video| video.id == id)
    }

    /// The videos of `series`, in order.
    pub fn videos_of(&self, series: &BuildSeries) -> Vec<&BuildVideo> {
        series.videos.iter().filter_map(|id| self.video(id)).collect()
    }

    /// Each series that has a video, with its videos, in order.
    pub fn series(&self) -> impl Iterator<Item = (&BuildSeries, Vec<&BuildVideo>)> {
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
        self.json(&format!("builds/{}.json", id.key()))
    }

    /// Keeps the result of the build `id`, and gives the one that the store has.
    pub fn keep_result(&self, id: &BuildId, result: BuildResult) -> io::Result<BuildResult> {
        self.write(&format!("builds/{}.json", id.key()), &serde_json::to_vec(&result)?)?;
        Ok(self.result(id)?.unwrap_or(result))
    }

    /// Whether the store has the files of the build `id`, which made the site `site`.
    pub fn has_build(&self, id: &BuildId, site: &str) -> bool {
        let files = [
            format!("builds/{}.json", id.key()),
            format!("sites/{site}.json"),
            format!("sites/{site}.tar"),
        ];
        files.iter().all(|key| self.has(key))
    }

    /// The site `id`.
    pub fn site(&self, id: &str) -> io::Result<Option<Site>> {
        self.json(&format!("sites/{id}.json"))
    }

    /// Keeps the site `id`.
    pub fn keep_site(&self, id: &str, site: &Site) -> io::Result<()> {
        self.write(&format!("sites/{id}.json"), &serde_json::to_vec(site)?)
    }
}
