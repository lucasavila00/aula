//! The home page with the listed projects, the page of a listed project and that of its playlists, for a person with no
//! sign-in. [`Server::listed_projects`] and [`Server::listed`] (`strangers.rs`) give the projects. The props have their own types, with only what anyone can see.

use std::io;

use aula_cloud_contract::{
    ListedHomeProps, ListedPlaylistProps, ListedProject, ListedProjectProps, ListedSeries,
    ListedVideo, Page, PageHead, SiteRoot, TopBarData, TopBarUp,
};
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use super::playlist::{playlist_href, playlists};
use super::projects::kind_of;
use super::view::{Project, bar_of_stranger, project_href, still_url};
use crate::answer::Failure;
use crate::paging::page;
use crate::server::Server;
use crate::stored::End;

/// The most projects that the home page shows at a time.
const PROJECTS_OF_PAGE: usize = 10;

/// The home page with the page at `cursor` of the listed projects, or `None` when there is no such project.
pub async fn home_page(
    server: &Server,
    cursor: Option<&str>,
) -> Result<Option<ListedHomeProps>, Reply> {
    let mut listed = server.listed_projects().await?;
    if listed.is_empty() {
        return Ok(None);
    }
    let shown = page(cursor, PROJECTS_OF_PAGE, listed.len(), |range| listed.drain(range).collect());
    let shown: Page<Project> = shown.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let mut items = Vec::new();
    for project in &shown.items {
        items.push(listed_project(server, project).await?);
    }
    let Page { total, start, size, previous_cursor, next_cursor, .. } = shown;
    let head = PageHead {
        title: "aula-cloud".to_owned(),
        description: Some("Narrated videos that anyone can watch.".to_owned()),
    };
    let projects = Page { items, total, start, size, previous_cursor, next_cursor };
    Ok(Some(ListedHomeProps { bar: bar_of_stranger(server), head, projects }))
}

/// The page of the project.
pub async fn project_page(
    server: &Server,
    project: &Project,
) -> Result<ListedProjectProps, Failure> {
    let project = listed_project(server, project).await?;
    // The description of a project of one playlist is that of the playlist.
    let description = match &project.series[..] {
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
    let up = TopBarUp { project: Some(project.name.clone()), href: project_href(&project.address) };
    let series = listed_project(server, project).await?.series;
    let series = series.into_iter().find(|series| series.link.as_ref() == Some(&link));
    Ok(series.map(|series| ListedPlaylistProps {
        bar: TopBarData { up: Some(up), ..bar_of_stranger(server) },
        head: PageHead { title: series.title, description: series.description },
        videos: series.videos,
    }))
}

/// What anyone can see of a listed project: its playlists that have a published video, in order.
pub async fn listed_project(server: &Server, project: &Project) -> Result<ListedProject, Failure> {
    let (address, name) = (project.address.to_string(), project.name.clone());
    let Some((build, files)) = server.published(project).await? else {
        let kind = SiteRoot::Series;
        return Ok(ListedProject { address, name, kind, series: Vec::new() });
    };
    let result = server.result(&build)?.map(|result| result.end);
    let Some(End::Passed { said, .. }) = result else {
        return Err(io::Error::other(format!("{} has no result", build.id.key())).into());
    };
    let links = server.links_of(&project.id).await?;
    let has_pages = !playlists(&files.site).is_empty();
    let mut series = Vec::new();
    for one in &files.site.series {
        let mut videos = Vec::new();
        for id in &one.videos {
            let Some(video) = files.video(id) else { continue };
            let (Some(link), Some(said)) = (links.get(id), said.video(id)) else {
                return Err(io::Error::other(format!("the published video {id} has no key")).into());
            };
            videos.push(ListedVideo {
                video: id.clone(),
                title: video.title.clone(),
                description: video.description.clone(),
                chapters: video.chapters,
                seconds: said.starts().end,
                link: link.clone(),
                still: still_url(&project.address, video),
            });
        }
        if !videos.is_empty() {
            series.push(ListedSeries {
                title: one.title.clone(),
                description: one.description.clone(),
                link: has_pages.then(|| playlist_href(&project.address, None, &one.id)),
                videos,
            });
        }
    }
    Ok(ListedProject { address, name, kind: kind_of(&files.site), series })
}
