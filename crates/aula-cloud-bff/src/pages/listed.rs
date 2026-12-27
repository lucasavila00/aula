//! The home page with the listed projects, the page of a listed project and that of its playlists, for a person with no
//! sign-in. [`Server::listed_projects`] and [`Server::listed`] (`strangers.rs`) give the projects. The props have their own types, with only what anyone can see.

use aula_cloud_contract::{
    ListedHomeProps, ListedPlaylist, ListedPlaylistProps, ListedProject, ListedProjectProps, Page,
    PageHead, ProjectPath, TopBarData, TopBarUp,
};
use aula_cloud_store::projects::Project;
use aula_contract::BuildRoot;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use super::Stranger;
use super::playlist::{playlist_href, playlists};
use super::video::watch_href;
use super::view::{Passed, bar_of_stranger, open_still_url, path_of, project_href, video_of};
use crate::answer::Failure;
use crate::paging::page;
use crate::server::Server;

/// The most projects that the home page shows at a time.
const PROJECTS_OF_PAGE: usize = 10;

/// The home page with the page at `cursor` of the projects `listed` (`Server::listed_projects`).
pub async fn home_page(
    server: &Server,
    stranger: &Stranger,
    mut listed: Vec<(Project, Passed)>,
    cursor: Option<&str>,
) -> Result<ListedHomeProps, Reply> {
    let shown = page(cursor, PROJECTS_OF_PAGE, listed.len(), |range| listed.drain(range).collect());
    let shown: Page<(Project, Passed)> =
        shown.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let head = PageHead {
        title: "aula-cloud".to_owned(),
        description: Some("Narrated videos that anyone can watch.".to_owned()),
    };
    let project =
        |(project, published): &(Project, Passed)| listed_project(project, Some(published));
    let projects = shown.map(|listed| listed.iter().map(project).collect());
    let bar = bar_of_stranger(server, stranger);
    Ok(ListedHomeProps { bar, head, org: stranger.org.address.to_string(), projects })
}

/// The page of the project.
pub async fn project_page(
    server: &Server,
    stranger: &Stranger,
    project: &Project,
) -> Result<ListedProjectProps, Failure> {
    let published = server.published(&project.id).await?;
    let project = listed_project(project, published.as_ref());
    // The description of a project of one playlist is that of the playlist.
    let description = match &project.playlists[..] {
        [only] => only.description.clone(),
        _ => None,
    };
    let head = PageHead { title: project.name.clone(), description };
    Ok(ListedProjectProps { bar: bar_of_stranger(server, stranger), head, project })
}

/// The page of the playlist `playlist`, or `None` when the published version has no such playlist.
pub async fn playlist_page(
    server: &Server,
    stranger: &Stranger,
    project: &Project,
    playlist: &str,
) -> Result<Option<ListedPlaylistProps>, Failure> {
    let link = playlist_href(project, None, playlist);
    let up =
        TopBarUp { project: Some(project.name.clone()), href: project_href(project), level: None };
    let published = server.published(&project.id).await?;
    let playlists = listed_project(project, published.as_ref()).playlists;
    let playlist = playlists.into_iter().find(|playlist| playlist.link.as_ref() == Some(&link));
    Ok(playlist.map(|playlist| ListedPlaylistProps {
        bar: TopBarData { up: Some(up), ..bar_of_stranger(server, stranger) },
        head: PageHead { title: playlist.title, description: playlist.description },
        videos: playlist.videos,
    }))
}

/// What anyone can see of a listed project: its playlists that have a published video, in order.
/// `published` is its published version.
fn listed_project(project: &Project, published: Option<&Passed>) -> ListedProject {
    let ProjectPath { org, address } = path_of(project);
    let name = project.name.clone();
    let Some(Passed { id, site, .. }) = published else {
        let kind = BuildRoot::Playlist;
        return ListedProject { org, address, name, kind, playlists: Vec::new() };
    };
    let has_pages = !playlists(&site.site).is_empty();
    let mut listed = Vec::new();
    for (one, of_playlist) in site.playlists() {
        let videos = of_playlist.into_iter().map(|video| {
            video_of(video, watch_href(project, &video.link_id), open_still_url(project, id, video))
        });
        listed.push(ListedPlaylist {
            title: one.title.clone(),
            description: one.description.clone(),
            link: has_pages.then(|| playlist_href(project, None, &one.id)),
            videos: videos.collect(),
        });
    }
    ListedProject { org, address, name, kind: site.site.root, playlists: listed }
}
