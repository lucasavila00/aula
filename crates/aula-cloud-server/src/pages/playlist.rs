//! The page of a playlist: a series of the site of a build, and its videos.
//!
//! | Page | The build |
//! | --- | --- |
//! | `/projects/<address>/playlists/<playlist>` | The published build |
//! | `/projects/<address>/commit/<commit>/playlists/<playlist>` | The newest build of the commit that passed |
//!
//! Each link of a page goes to the same build as the page.

use aula_cloud_contract::{
    COMMIT_PLAYLIST, CommitPlaylistPath, PLAYLIST, PlaylistPath, PlaylistProps, Share, TopBarData,
    VideoPlaylist, Visibility,
};
use aula_contract::{BuildRoot, BuildSeries, BuildSite};
use aula_git_server::CommitId;
use aula_inertia::{Reply, Request, page_here};
use axum::http::HeaderMap;

use super::WebApp;
use super::drafts::draft_of;
use super::listed::playlist_page;
use super::view::{Passed, Project, View, drafts_href, missing, project_href};
use crate::projects::Address;
use crate::records::{Build, current};
use crate::server::Server;

pub async fn playlist(
    app: WebApp,
    request: Request,
    path: PlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    if app.visitor(&request).await?.is_none() {
        let project = app.server.listed(&path.address).await?;
        let project = project.ok_or_else(|| app.sign_in(&request))?;
        let page = playlist_page(&app.server, &project, &path.playlist).await?;
        return Err(page_here(&request, &page.ok_or_else(no_playlist)?, HeaderMap::new()));
    }
    page(&app, &request, &path.address, None, &path.playlist).await
}

pub async fn commit_playlist(
    app: WebApp,
    request: Request,
    path: CommitPlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    let commit = CommitId::parse(&path.commit).ok_or_else(no_playlist)?;
    page(&app, &request, &path.address, Some(&commit), &path.playlist).await
}

fn no_playlist() -> Reply {
    missing("no playlist at this link")
}

async fn page(
    app: &WebApp,
    request: &Request,
    address: &str,
    commit: Option<&CommitId>,
    playlist: &str,
) -> Result<PlaylistProps, Reply> {
    let view = View::of(app, request).await?;
    let project = view.project(address).await?;
    let Passed { build, site, .. } = shown_build(&view, &project, commit).await?;
    let series = playlists(&site.site).iter().find(|series| series.id == playlist);
    let series = series.ok_or_else(no_playlist)?;
    let videos = site.videos_of(series);
    if videos.is_empty() {
        return Err(no_playlist());
    }
    Ok(PlaylistProps {
        bar: bar_of(&view, &project, &build, commit),
        address: project.address.to_string(),
        title: series.title.clone(),
        description: series.description.clone(),
        share: match commit {
            Some(_) => None,
            None => share_of_page(
                &app.server,
                &project,
                &playlist_href(&project.address, None, playlist),
            ),
        },
        videos: app.server.videos(&project.address, videos, commit.map(CommitId::as_str)),
    })
}

/// The playlists of a site. A site of one video has none.
pub fn playlists(site: &BuildSite) -> &[BuildSeries] {
    if site.root == BuildRoot::Video { &[] } else { &site.series }
}

/// The link of a playlist of the build of `commit`, or of the published one when it is `None`.
pub fn playlist_href(address: &Address, commit: Option<&CommitId>, playlist: &str) -> String {
    let (address, playlist) = (address.to_string(), playlist.to_owned());
    match commit {
        Some(commit) => {
            let commit = commit.to_string();
            COMMIT_PLAYLIST.href(&CommitPlaylistPath { address, commit, playlist }, &())
        }
        None => PLAYLIST.href(&PlaylistPath { address, playlist }, &()),
    }
}

/// The first playlist of `site` that has the video `video`, and its series. Its link is of the build of `commit`,
/// or of the published one when it is `None`.
pub fn playlist_of<'a>(
    site: &'a BuildSite,
    address: &Address,
    commit: Option<&CommitId>,
    video: &str,
) -> Option<(VideoPlaylist, &'a BuildSeries)> {
    playlists(site).iter().find_map(|series| {
        let at = series.videos.iter().position(|id| id == video)?;
        let playlist = VideoPlaylist {
            title: series.title.clone(),
            href: playlist_href(address, commit, &series.id),
            position: at + 1,
            count: series.videos.len(),
        };
        Some((playlist, series))
    })
}

/// The link of a page of a listed project, for the dialog **Share**: `href` is the page of the project or of a
/// playlist. With another visibility, or for an archived project, the page is not for anyone, and there is none.
pub fn share_of_page(server: &Server, project: &Project, href: &str) -> Option<Share> {
    let visibility = project.visibility;
    let link = format!("{}{href}", server.settings.app.url);
    let open = visibility == Visibility::PublicListed && !project.archived;
    open.then_some(Share { link, embed: None, visibility })
}

/// The build whose videos a page shows: the newest one of `commit` that passed, or the published one when
/// `commit` is `None`.
pub async fn shown_build(
    view: &View,
    project: &Project,
    commit: Option<&CommitId>,
) -> Result<Passed, Reply> {
    let at = commit.or_else(|| project.refs.main());
    let at = at.ok_or_else(|| missing(format!("{} has no published video", project.address)))?;
    let builds = view.server.builds_of(&project.id, at.as_str()).await?;
    let passed = view.server.passed(current(&builds))?;
    passed.ok_or_else(|| missing("this version has no build yet"))
}

/// The top bar of a page of the videos of `build`: the project, and the draft for a commit of a draft.
pub fn bar_of(
    view: &View,
    project: &Project,
    build: &Build,
    commit: Option<&CommitId>,
) -> TopBarData {
    let Some(draft) = commit.and_then(|_| draft_of(project, &build.branch)) else {
        return view.bar_in_project(project, project_href(&project.address));
    };
    let bar = view.bar_in_project(project, drafts_href(&project.address));
    TopBarData { draft: Some(draft), ..bar }
}
