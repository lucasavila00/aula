//! The two JSON files of a build: its result `builds/<build id>.json`, written one time when it ends,
//! and its site `sites/<site id>.json`. `docs/contracts/stored-data.md` has their fields.

use std::collections::BTreeMap;
use std::io::{self, BufReader};

use aula_cloud_contract::BuildStep;
use aula_contract::{BuildSite, BuildVideo, Finding, NarratorPick, Snapshot, SnapshotVideo};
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
    pub warnings: Vec<Finding>,
    pub steps: Vec<BuildStep>,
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
        narrators: BTreeMap<String, NarratorPick>,
        snapshot: Snapshot,
    },
    /// The repository is wrong: a new commit fixes it.
    Failed { errors: String },
    /// The person has no build left in this hour.
    Refused { errors: String },
    /// The server stopped the build: a person retries it.
    Stopped { errors: String },
}

impl End {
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

/// The start of each chapter of `video` and then the end of the video, in seconds, as in the player: the
/// title card is first. A time is `None` when the length of a part before it is not known.
pub fn times(video: &SnapshotVideo) -> Vec<Option<f64>> {
    let lengths = video.chapters.iter().map(|chapter| chapter.seconds);
    let mut at = Some(0.0);
    std::iter::once(Some(video.title_seconds))
        .chain(lengths)
        .map(|length| {
            at = at.zip(length).map(|(at, length)| at + length);
            at
        })
        .collect()
}

/// The time in `video` of a paragraph that starts `seconds` after the start of the chapter at `chapter`: each
/// time of a sentence outside the player is this one (ADR 57).
pub fn time_of(video: &SnapshotVideo, chapter: usize, seconds: Option<f64>) -> Option<f64> {
    times(video)[chapter].zip(seconds).map(|(start, seconds)| start + seconds)
}

/// The length of `video` in seconds.
pub fn seconds(video: &SnapshotVideo) -> Option<f64> {
    times(video).pop().flatten()
}

/// The record of a site.
#[derive(Deserialize, Serialize)]
pub struct Site {
    pub contract: u64,
    /// The version of aula that made it, and so of its player.
    pub aula: String,
    pub site: BuildSite,
    /// `thumbnail` is the name of the picture in `stills/<project id>/`.
    pub videos: Vec<BuildVideo>,
    /// Each file by its path in the site.
    pub files: BTreeMap<String, Place>,
}

impl Site {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&BuildVideo> {
        self.videos.iter().find(|video| video.id == id)
    }
}

impl Files {
    fn json<T: DeserializeOwned>(&self, key: &str) -> io::Result<Option<T>> {
        let Some(file) = self.read(key)? else { return Ok(None) };
        Ok(Some(serde_json::from_reader(BufReader::new(file))?))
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
