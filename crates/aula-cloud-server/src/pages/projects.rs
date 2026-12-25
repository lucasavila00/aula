//! The home page, and the page of a project: the published videos.

use std::collections::HashMap;
use std::io;

use aula_cloud_contract::{
    ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow, ProjectSettingsProps,
    Published, PublishedVideo, Series, SiteRoot, VideosProps, WelcomeProps,
};
use aula_contract::{BuildRoot, BuildSite};
use aula_inertia::{Reply, Request, page_here};
use axum::http::HeaderMap;

use super::WebApp;
use super::listed::{home_page, project_page};
use super::playlist::{playlist_href, playlists, share_of_page, videos_of};
use super::view::{Project, SIGN_IN, View, project_href};
use crate::answer::Failure;
use crate::media::UNLISTED;
use crate::records::{Build, current};
use crate::server::Server;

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
        projects.push(ProjectRow {
            published: published(&app.server, &project).await?,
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
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.address).await?;
    let published = published(&app.server, &project).await?;
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        project: head_of(&app.server, &project, &published),
        connector: view.connector(),
        kind: published.kind,
        series: published.series,
        comments: app.server.comments_of_deleted_videos(&project).await?,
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

/// The head of a tab of a project, from what `published` gives.
pub fn head_of(server: &Server, project: &Project, published: &Published) -> ProjectHead {
    let videos = published.series.iter().map(|series| series.videos.len()).sum();
    let playlists = (published.kind != SiteRoot::Video).then_some(published.series.len());
    ProjectHead {
        address: project.address.to_string(),
        name: project.name.clone(),
        visibility: project.visibility,
        share: share_of_page(server, project, &project_href(&project.address)),
        counts: ProjectCounts { playlists, videos },
        open_drafts: project.open_drafts(),
    }
}

/// The videos of the current build of `main`, by series.
pub async fn published(server: &Server, project: &Project) -> Result<Published, Reply> {
    let builds = match project.refs.main() {
        Some(main) => server.builds_of(&project.id, main.as_str()).await?,
        None => Vec::new(),
    };
    Ok(match current(&builds) {
        Some(build) => series_of(server, project, build).await?,
        None => Published { kind: SiteRoot::Series, series: Vec::new() },
    })
}

/// What the root of `site` is.
pub const fn kind_of(site: &BuildSite) -> SiteRoot {
    match site.root {
        BuildRoot::Video => SiteRoot::Video,
        BuildRoot::Series => SiteRoot::Series,
        BuildRoot::Library => SiteRoot::Library,
    }
}

async fn series_of(
    server: &Server,
    project: &Project,
    build: &Build,
) -> Result<Published, Failure> {
    let lost = match server.said(&project.id, &build.commit).await? {
        Some(said) => server.lost_comments(&project.id, &said.snapshot).await?,
        None => HashMap::new(),
    };
    let videos = server.videos(&project.address, Some(build), None)?;
    let site = server.site(build)?;
    let site =
        site.ok_or_else(|| io::Error::other(format!("{} has no site", build.id.key())))?.site;
    let has_pages = !playlists(&site).is_empty();
    let series = site.series.iter().map(|series| Series {
        title: series.title.clone(),
        link: has_pages.then(|| playlist_href(&project.address, None, &series.id)),
        videos: videos_of(series, &videos)
            .into_iter()
            .map(|video| PublishedVideo {
                lost_comments: lost.get(&video.video).copied().unwrap_or_default(),
                video,
            })
            .collect(),
    });
    Ok(Published {
        kind: kind_of(&site),
        series: series.filter(|series| !series.videos.is_empty()).collect(),
    })
}
