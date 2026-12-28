//! The JSON files in the bucket: the report of a run, the site of a build, and for each video what it says and what plays it.
//! `docs/contracts/stored-data.md` has each one. `aula build-cloud` writes the last two, so `aula-contract` has their types.
//!
//! The name of a file is the SHA-256 of its bytes, so a file never changes. The rows and the other files name it. The git +
//! build server writes them, and the frontend server reads them.

use std::collections::BTreeMap;

use aula_contract::{BuildPlaylist, ChangeState, FILES, Finding, SiteVideo, SnapshotVideo};
use aula_diagnostic::plural;
use serde::{Deserialize, Serialize};

use crate::Failure;
use crate::bucket::Bucket;
use crate::log::plain;

/// The folder of the reports: a [`RunReport`] for each file.
pub const REPORTS: &str = "reports";
/// The folder of the sites: a [`SiteFile`] for each file.
pub const SITES: &str = "sites";

/// `reports/<hash>`: why a run did not pass, the warnings of a build, and the time of each step that ran.
#[derive(Debug, Deserialize, Serialize)]
pub struct RunReport {
    /// Why the run did not pass: the errors of the check of a build, or one error with the text of the step that ended the run.
    /// A run that passed has none.
    pub errors: Vec<Finding>,
    /// `warnings` of `build.json`. It is empty when the run has none.
    pub warnings: Vec<Finding>,
    /// The steps that ran, in order.
    pub steps: Vec<StepTime>,
}

/// The time of one step of a run.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct StepTime {
    /// The name of the step: `npm ci`.
    pub step: String,
    /// Its time in milliseconds.
    pub ms: u64,
}

impl RunReport {
    /// The first line of its first error: the column `error` of `runs`.
    pub fn first_line(&self) -> Option<String> {
        let error = self.errors.first()?.to_string();
        error.lines().next().map(plain)
    }

    /// Writes the file, and gives its hash. The part that ends a run calls it before it writes the row.
    ///
    /// # Errors
    ///
    /// The bucket does not take it.
    pub async fn keep(&self, bucket: &Bucket) -> Result<String, Failure> {
        bucket.keep(REPORTS, serde_json::to_vec(self)?).await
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
    /// The description of the project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Each playlist, in order.
    pub playlists: Vec<BuildPlaylist>,
    /// Its videos, in order. It has one or more.
    pub videos: Vec<SiteVideo>,
}

/// The key of the file `name` of a video.
pub fn file_key(name: &str) -> String {
    format!("{FILES}/{name}")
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

    /// Each playlist with its videos, in order.
    pub fn playlists(&self) -> impl Iterator<Item = (&BuildPlaylist, Vec<&SiteVideo>)> {
        self.playlists.iter().map(|playlist| (playlist, self.videos_of(playlist)))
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

/// A video of a site that is not complete: it has an open move, a `show` with no animation yet.
pub struct NotComplete {
    /// The id of the video.
    pub video: String,
    /// Its title.
    pub title: String,
    /// The number of its open moves: one or more.
    pub open_moves: usize,
    /// `false`: the newest version has the same video.
    pub changed: bool,
}

/// The videos of `site` that are not complete, in the order of the site. `texts` has text files by the id of the video: a video
/// with no text there is not in the answer. `published` is the site of the newest version.
pub fn not_complete(
    site: &SiteFile,
    texts: &BTreeMap<String, SnapshotVideo>,
    published: Option<&SiteFile>,
) -> Vec<NotComplete> {
    let videos = site.changes_from(published).into_iter();
    let videos = videos.filter(|(_, state)| *state != ChangeState::Removed);
    let one = |(video, state): (&SiteVideo, ChangeState)| {
        let open_moves = texts.get(&video.id)?.open_moves();
        (open_moves > 0).then(|| NotComplete {
            video: video.id.clone(),
            title: video.title.clone(),
            open_moves,
            changed: state != ChangeState::Same,
        })
    };
    videos.filter_map(one).collect()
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
