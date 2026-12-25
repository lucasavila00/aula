//! The home page, and the page of a project: the published videos.

use std::collections::HashMap;

use aula_cloud_contract::{
    LOGIN, Playlist, ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow,
    ProjectSettingsProps, Published, PublishedVideo, SiteRoot, VideosProps, WelcomeProps,
};
use aula_cloud_store::projects::Project;
use aula_cloud_store::stored::Said;
use aula_contract::{BuildRoot, BuildSite};
use aula_inertia::{Reply, Request, failure, page_here};
use axum::http::{HeaderMap, StatusCode};

use super::listed::{home_page, project_page};
use super::playlist::{playlist_href, playlists, share_of_page};
use super::view::{Passed, View, head, project_href, published_videos};
use super::{Visitor, WebApp};
use crate::answer::Failure;
use crate::comments::{ClosedOf, ClosedPage};
use crate::media::UNLISTED;
use crate::server::Server;

pub async fn videos(
    app: WebApp,
    visitor: Visitor,
    request: Request,
    (): (),
    (): (),
) -> Result<VideosProps, Reply> {
    let view = match visitor {
        Visitor::Person(view) => view,
        Visitor::Stranger(()) => {
            let listed = app.server.listed_projects().await?;
            return Err(if listed.is_empty() {
                let props = WelcomeProps { sign_in: LOGIN.href(&()) };
                page_here(&request, &props, HeaderMap::from_iter([UNLISTED]))
            } else {
                let page = home_page(&app.server, listed, None).await?;
                page_here(&request, &page, HeaderMap::new())
            });
        }
    };
    let mut projects = Vec::new();
    for project in app.server.readable_projects(view.person.in_web_app()).await? {
        let published = app.server.published(&project).await?;
        let said = app.server.said_of(published.as_ref().map(|published| &published.build)).await?;
        projects.push(ProjectRow {
            published: playlists_of(&app.server, &project, published.as_ref(), said.as_ref())
                .await?,
            open_drafts: app.server.open_drafts(&project.id).await?,
            address: project.address.to_string(),
            name: project.name,
            archived: project.archived,
        });
    }
    let (bar, app) = (view.bar_of_home(), app.server.settings.app_url.url.clone());
    Ok(VideosProps { bar, head: head(&[]), app, connector: view.connector(), projects })
}

pub async fn project(
    app: WebApp,
    visitor: Visitor<Project>,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectProps, Reply> {
    match visitor {
        Visitor::Stranger(project) => {
            let page = project_page(&app.server, &project).await?;
            Err(page_here(&request, &page, HeaderMap::new()))
        }
        Visitor::Person(view) => videos_page(&view, &path, None).await,
    }
}

/// The page of a project, with the page `shown` of the closed comments of its deleted videos.
pub async fn videos_page(
    view: &View,
    path: &ProjectPath,
    shown: Option<ClosedPage<'_>>,
) -> Result<ProjectProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    let published = server.published(&project).await?;
    let said = server.said_of(published.as_ref().map(|published| &published.build)).await?;
    let Published { kind, playlists } =
        playlists_of(server, &project, published.as_ref(), said.as_ref()).await?;
    let closed =
        server.closed_comments(&project, ClosedOf::DeletedVideos, said.as_ref(), shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        head: head(&[&project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        connector: view.connector(),
        kind,
        playlists,
        comments: server.comments_of_deleted_videos(&project.id, said.as_ref()).await?,
        closed,
    })
}

/// The settings of a project. Each action checks the level of the person. Each control of the page writes, so an
/// archived project has no such page.
pub async fn settings(
    app: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectSettingsProps, Reply> {
    let project = view.unarchived(&path.address).await?;
    Ok(ProjectSettingsProps {
        bar: view.bar_of_project(&project),
        head: head(&["Settings", &project.name]),
        project: view.head_of(&project).await?,
        app: app.server.settings.app_url.url.clone(),
    })
}

/// The head of a tab of a project. `published` is its published version.
pub async fn head_of(
    server: &Server,
    project: &Project,
    published: Option<&Passed>,
) -> sqlx::Result<ProjectHead> {
    let listed: Vec<_> =
        published.into_iter().flat_map(|published| published.site.playlists()).collect();
    let kind = published.map_or(SiteRoot::Playlist, |published| kind_of(&published.site.site));
    let playlists = (kind != SiteRoot::Video).then_some(listed.len());
    let videos = listed.iter().map(|(_, videos)| videos.len()).sum();
    Ok(ProjectHead {
        address: project.address.to_string(),
        name: project.name.clone(),
        visibility: project.visibility,
        visibility_set: project.visibility_set.clone(),
        archived: project.archived.clone(),
        share: share_of_page(server, project, &project_href(&project.address)),
        counts: ProjectCounts { playlists, videos },
        open_drafts: server.open_drafts(&project.id).await?,
    })
}

/// What the root of `site` is.
pub const fn kind_of(site: &BuildSite) -> SiteRoot {
    match site.root {
        BuildRoot::Video => SiteRoot::Video,
        BuildRoot::Playlist => SiteRoot::Playlist,
        BuildRoot::Library => SiteRoot::Library,
    }
}

/// The videos of the published version `published`, by playlist. `said` is what they say.
async fn playlists_of(
    server: &Server,
    project: &Project,
    published: Option<&Passed>,
    said: Option<&Said>,
) -> Result<Published, Failure> {
    let Some(Passed { site, .. }) = published else {
        return Ok(Published { kind: SiteRoot::Playlist, playlists: Vec::new() });
    };
    let lost = match said {
        Some(said) => server.lost_comments(&project.id, &said.snapshot).await?,
        None => HashMap::new(),
    };
    let has_pages = !playlists(&site.site).is_empty();
    let links = server.links_of(&project.id).await?;
    let mut shown = Vec::new();
    for (playlist, videos) in site.playlists() {
        let videos = published_videos(&project.address, videos, &links)?.into_iter();
        let videos = videos.map(|video| PublishedVideo {
            lost_comments: lost.get(&video.video).copied().unwrap_or_default(),
            video,
        });
        shown.push(Playlist {
            title: playlist.title.clone(),
            link: has_pages.then(|| playlist_href(&project.address, None, &playlist.id)),
            videos: videos.collect(),
        });
    }
    Ok(Published { kind: kind_of(&site.site), playlists: shown })
}
