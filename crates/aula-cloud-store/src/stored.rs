//! The JSON files of a build in the bucket: its result, its site, and for each video what it says and what plays it.
//! `docs/contracts/stored-data.md` has each one.
//!
//! The name of a file is the SHA-256 of its bytes, so a file never changes. The rows and the other files name it. The git +
//! build server writes them, and the frontend server reads them.

use std::collections::BTreeMap;

use aula_contract::{BuildPlaylist, BuildSite, ChangeState, Finding, Starts};
use aula_diagnostic::plural;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::Failure;
use crate::bucket::Bucket;

/// The folder of the results: a [`BuildResult`] for each file.
pub const RESULTS: &str = "results";
/// The folder of the sites: a [`SiteFile`] for each file.
pub const SITES: &str = "sites";
/// The folder of what the videos say and show: an [`aula_contract::SnapshotVideo`] for each file.
pub const TEXTS: &str = "texts";
/// The folder of what plays the videos: a [`PlayFile`] for each file.
pub const PLAYS: &str = "plays";

/// `results/<hash>`: why a build has no site, the warnings of its check, and the time of each step that ran.
#[derive(Debug, Deserialize, Serialize)]
pub struct BuildResult {
    /// Why the build has no site: the errors of its check, or one error with the text of the step that ended it. A build that
    /// passed has none.
    pub errors: Vec<Finding>,
    /// `warnings` of the metadata file. It is empty when the build has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a build.
#[derive(Debug, Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: u64,
}

impl BuildResult {
    /// Writes the file, and gives its hash. The part that ends a build calls it before it writes the row.
    ///
    /// # Errors
    ///
    /// The bucket does not take it.
    pub async fn keep(&self, bucket: &Bucket) -> Result<String, Failure> {
        bucket.keep(RESULTS, serde_json::to_vec(self)?).await
    }
}

/// `sites/<hash>`: the videos and the playlists of a build that passed.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteFile {
    /// The id of its project. So two projects never have the same site.
    pub project: String,
    /// The version of aula that made it, and so of the player of its videos.
    pub aula: String,
    /// `root` and `playlists`.
    #[serde(flatten)]
    pub site: BuildSite,
    /// Its videos, in order. It has one or more.
    pub videos: Vec<SiteVideo>,
}

/// A video of a site.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteVideo {
    /// Its id.
    pub id: String,
    /// `linkId` of its `AulaVideo`: the end of its link when it is published. It is in `link_ids` only after a publish.
    pub link_id: String,
    /// Its title.
    pub title: String,
    /// The first paragraph of its description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Its length with its first narrator.
    pub seconds: f64,
    /// Its first narrator.
    pub narrator: String,
    /// The ids of its prebuilt voices.
    pub voices: Vec<String>,
    /// The name of its picture: `files/<picture>`.
    pub picture: String,
    /// Its chapters, in order.
    pub chapters: Vec<SiteChapter>,
    /// The hash of what it says and shows: `texts/<text>`. When it is the same in two builds, the video did not change.
    pub text: String,
    /// The hash of what plays it: `plays/<play>`.
    pub play: String,
}

/// A chapter of a video of a site.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SiteChapter {
    /// Its id.
    pub id: String,
    /// Its heading.
    pub heading: String,
    /// Its start with the first narrator of the video, in seconds.
    pub start: f64,
}

/// `plays/<hash>`: what plays a video.
#[derive(Debug, Deserialize, Serialize)]
pub struct PlayFile {
    /// When its parts start, by the id of each prebuilt voice.
    pub starts: BTreeMap<String, Starts>,
    /// `player` of a [`Start`](aula_contract::Start), as `aula mix` wrote it. Only the player of the version `aula` of the
    /// site reads it.
    pub player: Value,
    /// Each file of the video by its name: the file is `files/<name>`.
    pub files: BTreeMap<String, StoredFile>,
}

/// A file that a viewer loads. Its name is the SHA-256 of its bytes, and the extension of a clip or of a PNG file.
#[derive(Debug, Deserialize, Serialize)]
pub struct StoredFile {
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type`.
    #[serde(rename = "type")]
    pub kind: String,
}

/// The key of the file `name` of a video.
pub fn file(name: &str) -> String {
    format!("files/{name}")
}

impl SiteFile {
    /// The video `id`.
    pub fn video(&self, id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.id == id)
    }

    /// The videos of `playlist`, in order.
    pub fn videos_of(&self, playlist: &BuildPlaylist) -> Vec<&SiteVideo> {
        playlist.videos.iter().filter_map(|id| self.video(id)).collect()
    }

    /// Each playlist that has a video, with its videos, in order.
    pub fn playlists(&self) -> impl Iterator<Item = (&BuildPlaylist, Vec<&SiteVideo>)> {
        let playlists =
            self.site.playlists.iter().map(|playlist| (playlist, self.videos_of(playlist)));
        playlists.filter(|(_, videos)| !videos.is_empty())
    }

    /// What this site changes from the site `base`: each of its videos, in order, then the removed ones. No base: each video
    /// is new.
    pub fn changes_from<'a>(&'a self, base: Option<&'a Self>) -> Vec<(&'a SiteVideo, ChangeState)> {
        let own = self.videos.iter().map(|video| {
            let old = base.and_then(|base| base.video(&video.id));
            let state = match old {
                None => ChangeState::New,
                Some(old) if old.text == video.text => ChangeState::Same,
                Some(_) => ChangeState::Changed,
            };
            (video, state)
        });
        let removed = base.into_iter().flat_map(|base| &base.videos);
        let removed = removed.filter(|video| self.video(&video.id).is_none());
        own.chain(removed.map(|video| (video, ChangeState::Removed))).collect()
    }
}

/// What a version changes, in one line, from the state of each video: "3 videos: 1 new, 1 changed, 1 unchanged."
pub fn changes_line(videos: &[ChangeState]) -> String {
    if videos.iter().all(|state| *state == ChangeState::Same) {
        return "This version changes no video.".to_owned();
    }
    let states = [
        (ChangeState::New, "new"),
        (ChangeState::Changed, "changed"),
        (ChangeState::Removed, "removed"),
        (ChangeState::Same, "unchanged"),
    ];
    let parts = states.into_iter().filter_map(|(state, word)| {
        let count = videos.iter().filter(|video| **video == state).count();
        (count > 0).then(|| format!("{count} {word}"))
    });
    let parts: Vec<_> = parts.collect();
    format!("{}: {}.", plural(videos.len(), "video", "videos"), parts.join(", "))
}
