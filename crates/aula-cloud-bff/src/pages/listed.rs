//! The home page with the listed projects, the page of a listed project and that of its playlists, for a person with no
//! sign-in. [`Server::listed_projects`] and [`Server::listed`] (`strangers.rs`) give the projects. The props have their own types, with only what anyone can see.

use aula_cloud_contract::{
    ListedHomeProps, ListedPlaylist, ListedPlaylistProps, ListedProject, ListedProjectProps,
    ListedVideo, Page, PageHead, SiteRoot, TopBarData, TopBarUp, WATCH,
};
use aula_cloud_store::projects::Project;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use super::playlist::{playlist_href, playlists};
use super::projects::kind_of;
use super::view::{bar_of_stranger, project_href, still_url};
use crate::answer::Failure;
use crate::paging::page;
use crate::server::Server;
use crate::sites::Site;

/// The most projects that the home page shows at a time.
const PROJECTS_OF_PAGE: usize = 10;

/// The home page with the page at `cursor` of the projects `listed` (`Server::listed_projects`).
pub async fn home_page(
    server: &Server,
    mut listed: Vec<(Project, Site)>,
    cursor: Option<&str>,
) -> Result<ListedHomeProps, Reply> {
    let shown = page(cursor, PROJECTS_OF_PAGE, listed.len(), |range| listed.drain(range).collect());
    let shown: Page<(Project, Site)> =
        shown.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let mut items = Vec::new();
    for (project, site) in &shown.items {
        items.push(listed_project(server, project, Some(site)).await?);
    }
    let Page { total, start, size, previous_cursor, next_cursor, .. } = shown;
    let head = PageHead {
        title: "aula-cloud".to_owned(),
        description: Some("Narrated videos that anyone can watch.".to_owned()),
    };
    let projects = Page { items, total, start, size, previous_cursor, next_cursor };
    Ok(ListedHomeProps { bar: bar_of_stranger(server), head, projects })
}

/// The page of the project.
pub async fn project_page(
    server: &Server,
    project: &Project,
) -> Result<ListedProjectProps, Failure> {
    let published = server.published_site(&project.id).await?;
    let project = listed_project(server, project, published.as_ref()).await?;
    // The description of a project of one playlist is that of the playlist.
    let description = match &project.playlists[..] {
        [only] => only.description.clone(),
        _ => None,
    };
    let head = PageHead { title: project.name.clone(), description };
    Ok(ListedProjectProps { bar: bar_of_stranger(server), head, project })
}

/// The page of the playlist `playlist`, or `None` when the published version has no such playlist.
pub async fn playlist_page(
    server: &Server,
    project: &Project,
    playlist: &str,
) -> Result<Option<ListedPlaylistProps>, Failure> {
    let link = playlist_href(&project.address, None, playlist);
    let up = TopBarUp {
        project: Some(project.name.clone()),
        href: project_href(&project.address),
        level: None,
    };
    let published = server.published_site(&project.id).await?;
    let playlists = listed_project(server, project, published.as_ref()).await?.playlists;
    let playlist = playlists.into_iter().find(|playlist| playlist.link.as_ref() == Some(&link));
    Ok(playlist.map(|playlist| ListedPlaylistProps {
        bar: TopBarData { up: Some(up), ..bar_of_stranger(server) },
        head: PageHead { title: playlist.title, description: playlist.description },
        videos: playlist.videos,
    }))
}

/// What anyone can see of a listed project: its playlists that have a published video, in order.
/// `published` is the site of its published version.
async fn listed_project(
    server: &Server,
    project: &Project,
    published: Option<&Site>,
) -> Result<ListedProject, Failure> {
    let (address, name) = (project.address.to_string(), project.name.clone());
    let Some(site) = published else {
        let kind = SiteRoot::Playlist;
        return Ok(ListedProject { address, name, kind, playlists: Vec::new() });
    };
    let links = server.links_of(&project.id).await?;
    let has_pages = !playlists(&site.site).is_empty();
    let mut listed = Vec::new();
    for (one, of_playlist) in site.playlists() {
        let mut videos = Vec::new();
        for video in of_playlist {
            let id = &video.id;
            let Some(link) = links.get(id) else {
                return Err(format!("the published video {id} has no key").into());
            };
            videos.push(ListedVideo {
                video: id.clone(),
                title: video.title.clone(),
                description: video.description.clone(),
                chapters: video.chapters,
                seconds: video.seconds,
                link: WATCH.href(link, &()),
                still: still_url(&project.address, video),
            });
        }
        listed.push(ListedPlaylist {
            title: one.title.clone(),
            description: one.description.clone(),
            link: has_pages.then(|| playlist_href(&project.address, None, &one.id)),
            videos,
        });
    }
    Ok(ListedProject { address, name, kind: kind_of(&site.site), playlists: listed })
}
