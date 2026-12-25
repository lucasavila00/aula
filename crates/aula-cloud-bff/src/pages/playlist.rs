//! The page of a playlist of the site of a build, with its videos.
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
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::projects::{Address, Project};
use aula_cloud_store::records::{Build, ShownBuild};
use aula_contract::{BuildPlaylist, BuildRoot, BuildSite};
use aula_inertia::{Reply, Request, page_here};
use axum::http::HeaderMap;

use super::drafts::draft_of;
use super::listed::playlist_page;
use super::view::{
    Passed, View, drafts_href, head, missing, no_site, project_href, published_videos,
};
use super::{Visitor, WebApp};
use crate::server::Server;

pub async fn playlist(
    app: WebApp,
    visitor: Visitor<Project>,
    request: Request,
    path: PlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    match visitor {
        Visitor::Stranger(project) => {
            let page = playlist_page(&app.server, &project, &path.playlist).await?;
            Err(page_here(&request, &page.ok_or_else(no_playlist)?, HeaderMap::new()))
        }
        Visitor::Person(view) => page(&view, &path.address, None, &path.playlist).await,
    }
}

pub async fn commit_playlist(
    _: WebApp,
    view: View,
    _: Request,
    path: CommitPlaylistPath,
    (): (),
) -> Result<PlaylistProps, Reply> {
    let commit = CommitId::parse(&path.commit).ok_or_else(no_playlist)?;
    page(&view, &path.address, Some(&commit), &path.playlist).await
}

fn no_playlist() -> Reply {
    missing("no playlist at this link")
}

async fn page(
    view: &View,
    address: &str,
    commit: Option<&CommitId>,
    id: &str,
) -> Result<PlaylistProps, Reply> {
    let project = view.project(address).await?;
    let Passed { build, site, .. } = shown_build(view, &project, commit).await?;
    let playlist = playlists(&site.site).iter().find(|playlist| playlist.id == id);
    let playlist = playlist.ok_or_else(no_playlist)?;
    let videos = site.videos_of(playlist);
    if videos.is_empty() {
        return Err(no_playlist());
    }
    let videos = match commit {
        Some(commit) => view.server.commit_videos(&project.address, videos, commit.as_str()),
        None => {
            let links = view.server.links_of(&project.id).await?;
            published_videos(&project.address, videos, &links)?
        }
    };
    Ok(PlaylistProps {
        head: head(&[&playlist.title, &project.name]),
        bar: bar_of(view, &project, &build, commit).await?,
        address: project.address.to_string(),
        title: playlist.title.clone(),
        description: playlist.description.clone(),
        share: match commit {
            Some(_) => None,
            None => {
                share_of_page(&view.server, &project, &playlist_href(&project.address, None, id))
            }
        },
        videos,
    })
}

/// The playlists of a site. A site of one video has none.
pub fn playlists(site: &BuildSite) -> &[BuildPlaylist] {
    if site.root == BuildRoot::Video { &[] } else { &site.playlists }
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

/// The first playlist of `site` that has the video `video`: what the page of the video shows, and the playlist. Its link is of the build of `commit`,
/// or of the published one when it is `None`.
pub fn playlist_of<'a>(
    site: &'a BuildSite,
    address: &Address,
    commit: Option<&CommitId>,
    video: &str,
) -> Option<(VideoPlaylist, &'a BuildPlaylist)> {
    playlists(site).iter().find_map(|playlist| {
        let at = playlist.videos.iter().position(|id| id == video)?;
        let shown = VideoPlaylist {
            title: playlist.title.clone(),
            href: playlist_href(address, commit, &playlist.id),
            position: at + 1,
            count: playlist.videos.len(),
        };
        Some((shown, playlist))
    })
}

/// The link of a page of a listed project, for the dialog **Share**: `href` is the page of the project or of a
/// playlist. With another visibility, or for an archived project, the page is not for anyone, and there is none.
pub fn share_of_page(server: &Server, project: &Project, href: &str) -> Option<Share> {
    let visibility = project.visibility;
    let link = format!("{}{href}", server.settings.app_url.url);
    let open = visibility == Visibility::PublicListed && project.archived.is_none();
    open.then_some(Share { link, embed: None, visibility })
}

/// The build whose videos a page shows: the newest one of `commit` that passed, or the published one when
/// `commit` is `None`.
pub async fn shown_build(
    view: &View,
    project: &Project,
    commit: Option<&CommitId>,
) -> Result<Passed, Reply> {
    let at = match commit {
        Some(commit) => Some(commit.clone()),
        None => view.server.latest(&project.id).await?.map(|version| version.commit),
    };
    let at = at.ok_or_else(|| missing(format!("{} has no published video", project.address)))?;
    let builds = view.server.store.builds_of(&project.id, at.as_str()).await?;
    let build = match ShownBuild::of(&builds) {
        ShownBuild::Passed(build) => build,
        ShownBuild::Active(_) => return Err(missing("the build of this commit has not ended")),
        ShownBuild::Ended(_) => return Err(missing("the build of this commit did not pass")),
        ShownBuild::None => return Err(missing("this commit has no build")),
    };
    let passed = view.server.passed(Some(build)).await?;
    Ok(passed.ok_or_else(|| no_site(build))?)
}

/// The top bar of a page of the videos of `build`: the project, and the draft for a commit of a draft.
pub async fn bar_of(
    view: &View,
    project: &Project,
    build: &Build,
    commit: Option<&CommitId>,
) -> sqlx::Result<TopBarData> {
    let draft = match commit {
        Some(_) => draft_of(&view.server, project, &build.branch).await?,
        None => None,
    };
    let Some(draft) = draft else {
        return Ok(view.bar_in_project(project, project_href(&project.address)));
    };
    let bar = view.bar_in_project(project, drafts_href(&project.address));
    Ok(TopBarData { draft: Some(draft), ..bar })
}
