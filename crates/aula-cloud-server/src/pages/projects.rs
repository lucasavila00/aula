//! The home page, and the page of a project: the published videos.

use std::collections::HashMap;

use aula_cloud_contract::{
    ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow, ProjectSettingsProps,
    Published, PublishedVideo, Series, SiteRoot, VideosProps, WelcomeProps,
};
use aula_contract::{BuildRoot, BuildSite};
use aula_inertia::{Reply, Request, failure, page_here};
use axum::http::{HeaderMap, StatusCode};

use super::WebApp;
use super::listed::{home_page, project_page};
use super::playlist::{playlist_href, playlists, share_of_page};
use super::view::{Passed, Project, SIGN_IN, View, project_href};
use crate::answer::Failure;
use crate::comments::{ClosedOf, ClosedPage};
use crate::media::UNLISTED;
use crate::server::Server;
use crate::stored::Said;

pub async fn videos(app: WebApp, request: Request, (): (), (): ()) -> Result<VideosProps, Reply> {
    let Some(person) = app.visitor(&request).await? else {
        return Err(match home_page(&app.server, None).await? {
            Some(listed) => page_here(&request, &listed, HeaderMap::new()),
            None => {
                let props = WelcomeProps { sign_in: SIGN_IN };
                page_here(&request, &props, HeaderMap::from_iter([UNLISTED]))
            }
        });
    };
    let view = View { server: app.server.clone(), person };
    let mut projects = Vec::new();
    for row in app.server.readable_projects(view.person.in_web_app()).await? {
        let Some(project) = app.server.open_project(row)? else { continue };
        let published = app.server.published(&project).await?;
        let said = app.server.said_of(published.as_ref().map(|published| &published.build))?;
        projects.push(ProjectRow {
            published: series_of(&app.server, &project, published.as_ref(), said.as_ref()).await?,
            open_drafts: project.open_drafts(),
            address: project.address.to_string(),
            name: project.name,
            archived: project.archived,
        });
    }
    let (bar, app) = (view.bar_of_home(), app.server.settings.app.url.clone());
    Ok(VideosProps { bar, app, connector: view.connector(), projects })
}

pub async fn project(
    app: WebApp,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectProps, Reply> {
    if app.visitor(&request).await?.is_none() {
        let project = app.server.listed(&path.address).await?;
        let project = project.ok_or_else(|| app.sign_in(&request))?;
        return Err(page_here(
            &request,
            &project_page(&app.server, &project).await?,
            HeaderMap::new(),
        ));
    }
    videos_page(&View::of(&app, &request).await?, &path, None).await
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
    let said = server.said_of(published.as_ref().map(|published| &published.build))?;
    let Published { kind, series } =
        series_of(server, &project, published.as_ref(), said.as_ref()).await?;
    let closed =
        server.closed_comments(&project, ClosedOf::DeletedVideos, said.as_ref(), shown).await?;
    let closed = closed.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        project: head_of(server, &project, published.as_ref()),
        connector: view.connector(),
        kind,
        series,
        comments: server.comments_of_deleted_videos(&project.id, said.as_ref()).await?,
        closed,
    })
}

/// The settings of a project. Each action checks the level of the person. Each control of the page writes, so an
/// archived project has no such page.
pub async fn settings(
    app: WebApp,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectSettingsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.unarchived(&path.address).await?;
    Ok(ProjectSettingsProps {
        bar: view.bar_of_project(&project),
        project: view.head_of(&project).await?,
        app: app.server.settings.app.url.clone(),
    })
}

/// The head of a tab of a project. `published` is its published version.
pub fn head_of(server: &Server, project: &Project, published: Option<&Passed>) -> ProjectHead {
    let series: Vec<_> =
        published.into_iter().flat_map(|published| published.site.series()).collect();
    let kind = published.map_or(SiteRoot::Series, |published| kind_of(&published.site.site));
    let playlists = (kind != SiteRoot::Video).then_some(series.len());
    let videos = series.iter().map(|(_, videos)| videos.len()).sum();
    ProjectHead {
        address: project.address.to_string(),
        name: project.name.clone(),
        visibility: project.visibility,
        share: share_of_page(server, project, &project_href(&project.address)),
        counts: ProjectCounts { playlists, videos },
        open_drafts: project.open_drafts(),
    }
}

/// What the root of `site` is.
pub const fn kind_of(site: &BuildSite) -> SiteRoot {
    match site.root {
        BuildRoot::Video => SiteRoot::Video,
        BuildRoot::Series => SiteRoot::Series,
        BuildRoot::Library => SiteRoot::Library,
    }
}

/// The videos of the published version `published`, by series. `said` is what they say.
async fn series_of(
    server: &Server,
    project: &Project,
    published: Option<&Passed>,
    said: Option<&Said>,
) -> Result<Published, Failure> {
    let Some(Passed { site, .. }) = published else {
        return Ok(Published { kind: SiteRoot::Series, series: Vec::new() });
    };
    let lost = match said {
        Some(said) => server.lost_comments(&project.id, &said.snapshot).await?,
        None => HashMap::new(),
    };
    let has_pages = !playlists(&site.site).is_empty();
    let series = site.series().map(|(series, videos)| Series {
        title: series.title.clone(),
        link: has_pages.then(|| playlist_href(&project.address, None, &series.id)),
        videos: server
            .videos(&project.address, videos, None)
            .into_iter()
            .map(|video| PublishedVideo {
                lost_comments: lost.get(&video.video).copied().unwrap_or_default(),
                video,
            })
            .collect(),
    });
    Ok(Published { kind: kind_of(&site.site), series: series.collect() })
}
