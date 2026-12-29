//! The JSON files in the bucket: the report of a run, the site of a build, and for each video what it says and what plays it.
//! `docs/contracts/stored-data.md` has each one. `aula build-cloud` writes the last two, so `aula-contract` has their types.
//!
//! The name of a file is the SHA-256 of its bytes, so a file never changes. The rows and the other files name it. The git +
//! build server writes them, and the frontend server reads them.

use aula_contract::{BuildPlaylist, FILES, Finding, SiteVideo};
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
    /// The video of this site with this `localId`. In another site, it can be that of another video: [`SiteFile::linked`] finds the same one.
    pub fn video(&self, local_id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.id == local_id)
    }

    /// The videos of `playlist`, in order.
    pub fn videos_of(&self, playlist: &BuildPlaylist) -> Vec<&SiteVideo> {
        playlist.videos.iter().filter_map(|id| self.video(id)).collect()
    }

    /// Each playlist with its videos, in order.
    pub fn playlists(&self) -> impl Iterator<Item = (&BuildPlaylist, Vec<&SiteVideo>)> {
        self.playlists.iter().map(|playlist| (playlist, self.videos_of(playlist)))
    }

    /// The playlist of the video `id`.
    pub fn playlist_of(&self, id: &str) -> Option<&BuildPlaylist> {
        self.playlists.iter().find(|playlist| playlist.videos.iter().any(|video| video == id))
    }

    /// The video whose link ends with `link_id`: the same video in each site of the project.
    pub fn linked(&self, link_id: &str) -> Option<&SiteVideo> {
        self.videos.iter().find(|video| video.link_id == link_id)
    }

    /// What this site changes from the site `base`. The first version has no base: each of its videos is added, and the
    /// project is not changed.
    pub fn changes_from<'a>(&'a self, base: Option<&'a Self>) -> SiteDiff<'a> {
        let playlist = |site: &'a Self, id: &str| site.playlist_of(id).map(|list| &list.id);
        let own = self.videos.iter().map(|after| {
            let Some((base, before)) =
                base.and_then(|base| Some((base, base.linked(&after.link_id)?)))
            else {
                return VideoPair::Added(after);
            };
            let same = before.text == after.text
                && before.id == after.id
                && before.voices == after.voices
                && playlist(base, &before.id) == playlist(self, &after.id);
            if same { VideoPair::Same(after) } else { VideoPair::Changed { before, after } }
        });
        let removed = base.into_iter().flat_map(|base| &base.videos);
        let removed = removed.filter(|video| self.linked(&video.link_id).is_none());
        let mut videos: Vec<_> = own.chain(removed.map(VideoPair::Removed)).collect();
        videos.sort_by_key(VideoPair::group);
        SiteDiff { videos, project: base.and_then(|base| self.project_from(base)) }
    }

    /// What this site changes in the project of the site `base` besides its videos.
    fn project_from<'a>(&'a self, base: &'a Self) -> Option<ProjectDiff<'a>> {
        let ids = |site: &'a Self| site.playlists.iter().map(|list| list.id.as_str());
        let find = |site: &'a Self, id: &str| site.playlists.iter().find(|list| list.id == id);
        let added = self.playlists.iter().filter(|list| find(base, &list.id).is_none());
        let removed = base.playlists.iter().filter(|list| find(self, &list.id).is_none());
        let changed = self.playlists.iter().filter_map(|after| {
            let before = find(base, &after.id)?;
            let links =
                |site: &'a Self, list| site.videos_of(list).into_iter().map(|one| &one.link_id);
            let video_order = is_reordered(links(base, before), links(self, after));
            let same = before.title == after.title && before.description == after.description;
            (!same || video_order).then_some(PlaylistPair::Changed { before, after, video_order })
        });
        let playlists = added.map(PlaylistPair::Added).chain(removed.map(PlaylistPair::Removed));
        let playlists: Vec<_> = playlists.chain(changed).collect();
        let playlist_order = is_reordered(ids(base), ids(self));
        let description = (base.description != self.description)
            .then_some([base.description.as_deref(), self.description.as_deref()]);
        let same = playlists.is_empty() && !playlist_order && description.is_none();
        (!same).then_some(ProjectDiff { description, playlist_order, playlists })
    }
}

/// Whether the items that `before` and `after` both have are in another order.
pub fn is_reordered<T: PartialEq>(
    before: impl Iterator<Item = T>,
    after: impl Iterator<Item = T>,
) -> bool {
    let (before, after): (Vec<_>, Vec<_>) = (before.collect(), after.collect());
    let old = before.iter().filter(|item| after.contains(item));
    old.ne(after.iter().filter(|item| before.contains(item)))
}

/// What a site changes from another one of its project.
#[derive(Debug)]
pub struct SiteDiff<'a> {
    /// The added videos, the removed ones, the changed ones, then the ones that are the same. Each group is in the order of
    /// its site.
    pub videos: Vec<VideoPair<'a>>,
    /// `None`: the project is the same besides its videos.
    pub project: Option<ProjectDiff<'a>>,
}

/// A video of one of two sites, or of the two. The same `linkId` in the two sites is the same video, and nothing else says
/// it: not the `id`, the title or the text.
#[derive(Clone, Copy, Debug)]
pub enum VideoPair<'a> {
    /// Only the new site has it.
    Added(&'a SiteVideo),
    /// Only the old site has it.
    Removed(&'a SiteVideo),
    /// The text file, the `id`, the voices or the playlist is not the same.
    Changed {
        /// The one of the old site.
        before: &'a SiteVideo,
        /// The one of the new site.
        after: &'a SiteVideo,
    },
    /// It is the same in the two sites.
    Same(&'a SiteVideo),
}

impl VideoPair<'_> {
    const GROUPS: [&'static str; 4] = ["added", "removed", "changed", "unchanged"];

    /// The place of its group in `GROUPS`.
    const fn group(&self) -> usize {
        match self {
            Self::Added(_) => 0,
            Self::Removed(_) => 1,
            Self::Changed { .. } => 2,
            Self::Same(_) => 3,
        }
    }
}

/// What a site changes in its project besides the videos.
#[derive(Debug)]
pub struct ProjectDiff<'a> {
    /// The old and the new description of the project, when they are not the same.
    pub description: Option<[Option<&'a str>; 2]>,
    /// The playlists that the two sites have are in another order.
    pub playlist_order: bool,
    /// Each playlist that is not the same: the added ones, the removed ones, then the changed ones.
    pub playlists: Vec<PlaylistPair<'a>>,
}

/// A playlist that is not the same in two sites. The same id is the same playlist.
#[derive(Clone, Copy, Debug)]
pub enum PlaylistPair<'a> {
    /// Only the new site has it.
    Added(&'a BuildPlaylist),
    /// Only the old site has it.
    Removed(&'a BuildPlaylist),
    /// Its title, its description or the order of its videos is not the same.
    Changed {
        /// The one of the old site.
        before: &'a BuildPlaylist,
        /// The one of the new site.
        after: &'a BuildPlaylist,
        /// The videos that it has in the two sites are in another order.
        video_order: bool,
    },
}

impl SiteDiff<'_> {
    /// What it changes, in one line: "1 video added, 1 removed, 7 unchanged. The project changed."
    pub fn line(&self) -> String {
        let counts = VideoPair::GROUPS.iter().enumerate().filter_map(|(group, word)| {
            let count = self.videos.iter().filter(|video| video.group() == group).count();
            (count > 0).then_some((count, word))
        });
        let mut line = if self.videos.iter().all(|video| matches!(video, VideoPair::Same(_))) {
            "No video changed.".to_owned()
        } else {
            let counts = counts.enumerate().map(|(at, (count, word))| match at {
                0 => format!("{} {word}", plural(count, "video", "videos")),
                _ => format!("{count} {word}"),
            });
            format!("{}.", counts.collect::<Vec<_>>().join(", "))
        };
        if self.project.is_some() {
            line += " The project changed.";
        }
        line
    }
}
