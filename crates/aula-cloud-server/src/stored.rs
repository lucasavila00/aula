//! What the pages read of the files of a build: `builds/<build id>.json` and `sites/<site id>.json`.
//! `docs/contracts/stored-data.md` has all of their fields.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::pages::props::{BuildStep, NarratorPick, SiteRoot};

/// The end of a build, and the time of each step that ran.
#[derive(Deserialize)]
pub struct BuildResult {
    #[serde(flatten)]
    pub end: End,
    pub steps: Vec<BuildStep>,
}

#[derive(Deserialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum End {
    Passed {
        /// The ids of the videos of the site.
        videos: Vec<String>,
        narrators: BTreeMap<String, NarratorPick>,
        snapshot: Snapshot,
    },
    Failed {
        errors: String,
    },
    Refused {
        errors: String,
    },
    Stopped {
        errors: String,
    },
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

/// What each chapter of a build says and shows. The diff of two of them is what a version changes.
#[derive(Deserialize, Serialize)]
pub struct Snapshot {
    aula: String,
    pub videos: Vec<SnapshotVideo>,
}

#[derive(Deserialize, Serialize)]
pub struct SnapshotVideo {
    pub id: String,
    pub title: String,
    pub head: String,
    pub chapters: Vec<SnapshotChapter>,
}

#[derive(Deserialize, Serialize)]
pub struct SnapshotChapter {
    pub id: String,
    pub heading: String,
    pub fingerprint: String,
    picture: String,
    pub seconds: Option<f64>,
    items: Vec<SnapshotItem>,
}

#[derive(Deserialize, Serialize)]
struct SnapshotItem {
    kind: String,
    seconds: Option<f64>,
    text: String,
    timing: Option<String>,
}

/// The record of a site.
#[derive(Deserialize)]
pub struct Site {
    /// The version of aula that made it.
    pub aula: String,
    pub site: SiteList,
    pub videos: Vec<SiteVideo>,
}

/// What the site lists.
#[derive(Deserialize)]
pub struct SiteList {
    pub root: SiteRoot,
    pub series: Vec<SiteSeries>,
}

#[derive(Deserialize)]
pub struct SiteSeries {
    pub title: String,
    pub videos: Vec<String>,
}

#[derive(Deserialize)]
pub struct SiteVideo {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub chapters: u32,
    /// The path of its page in the site.
    pub page: String,
    /// The name of its picture in `stills/<repository>/`.
    pub thumbnail: String,
}

impl Site {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.id == id)
    }
}
