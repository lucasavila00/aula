//! The page of a playlist: a series of the site of a build, and its videos.
//!
//! | Page | The build |
//! | --- | --- |
//! | `/projects/<repository>/playlists/<playlist>` | The published build |
//! | `/projects/<repository>/commit/<commit>/playlists/<playlist>` | The newest build of the commit that passed |
//!
//! Each link of a page goes to the same build as the page.

use aula_cloud_contract::{
    COMMIT_PLAYLIST, CommitPlaylistPath, PLAYLIST, PlaylistPath, PlaylistProps, TopBarData,
    TopBarDraft, Video,
};
use aula_contract::{BuildRoot, BuildSeries, BuildSite};
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::drafts::{draft_href, state_of};
use super::view::{Project, View, drafts_href, missing, project_href};
use crate::records::{Build, current};

pub async fn playlist(
    app: WebApp,
    request: Request,
    path: PlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    page(&app, &request, &path.repository, None, &path.playlist).await
}

pub async fn commit_playlist(
    app: WebApp,
    request: Request,
    path: CommitPlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    let commit = CommitId::parse(&path.commit).ok_or_else(no_playlist)?;
    page(&app, &request, &path.repository, Some(&commit), &path.playlist).await
}

fn no_playlist() -> Reply {
    missing("no playlist at this link")
}

async fn page(
    app: &WebApp,
    request: &Request,
    repository: &str,
    commit: Option<&CommitId>,
    playlist: &str,
) -> Result<PlaylistProps, Reply> {
    let view = View::of(app, request).await?;
    let project = view.project(repository)?;
    let build = shown_build(&view, &project, commit).await?;
    let site = app.server.site(&build)?.ok_or_else(no_playlist)?.site;
    let series = playlists(&site).iter().find(|series| series.id == playlist);
    let series = series.ok_or_else(no_playlist)?;
    let videos = videos_of(series, &app.server.videos(Some(&build), commit.map(CommitId::as_str))?);
    if videos.is_empty() {
        return Err(no_playlist());
    }
    Ok(PlaylistProps {
        bar: bar_of(&view, &project, &build, commit),
        repository: repository.to_owned(),
        title: series.title.clone(),
        description: series.description.clone(),
        videos,
    })
}

/// The playlists of a site. A site of one video has none.
pub fn playlists(site: &BuildSite) -> &[BuildSeries] {
    if site.root == BuildRoot::Video { &[] } else { &site.series }
}

/// The videos of `series`, in order. `videos` are those of its build.
pub fn videos_of(series: &BuildSeries, videos: &[Video]) -> Vec<Video> {
    let known = |id: &String| videos.iter().find(|video| video.video == *id).cloned();
    series.videos.iter().filter_map(known).collect()
}

/// The link of a playlist of the build of `commit`, or of the published one when it is `None`.
pub fn playlist_href(repository: &str, commit: Option<&CommitId>, playlist: &str) -> String {
    let (repository, playlist) = (repository.to_owned(), playlist.to_owned());
    match commit {
        Some(commit) => {
            let commit = commit.to_string();
            COMMIT_PLAYLIST.href(&CommitPlaylistPath { repository, commit, playlist }, &())
        }
        None => PLAYLIST.href(&PlaylistPath { repository, playlist }, &()),
    }
}

/// The build whose videos a page shows: the newest one of `commit` that passed, or the published one when
/// `commit` is `None`.
pub async fn shown_build(
    view: &View,
    project: &Project,
    commit: Option<&CommitId>,
) -> Result<Build, Reply> {
    let at = commit.or_else(|| project.refs.main());
    let at = at.ok_or_else(|| missing(format!("{} has no published video", project.id)))?;
    let builds = view.server.builds_of(&project.id, at.as_str()).await?;
    current(&builds).cloned().ok_or_else(|| missing("this version has no build yet"))
}

/// The top bar of a page of the videos of `build`: the project, and the draft for a commit of a draft.
pub fn bar_of(
    view: &View,
    project: &Project,
    build: &Build,
    commit: Option<&CommitId>,
) -> TopBarData {
    let head = project.refs.branch(&build.branch);
    let Some(head) = head.filter(|_| commit.is_some() && build.branch != "main") else {
        return view.bar_in_project(&project.id, project_href(&project.id));
    };
    let state = state_of(project, &build.branch, head);
    let href = draft_href(&project.id, &build.branch);
    let bar = view.bar_in_project(&project.id, drafts_href(&project.id));
    TopBarData { draft: Some(TopBarDraft { state, href }), ..bar }
}
