//! The home page, and the page of a project: the published videos.

use std::io;

use aula_cloud_build::Root;
use aula_cloud_contract::{
    ProjectErrors, Published, RepositoryPath, RepositoryProps, RepositoryRow, Series, SiteRoot,
    VideosProps,
};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{Project, View};
use crate::records::{Build, current};
use crate::server::Server;

pub async fn videos(app: WebApp, request: Request, (): (), (): ()) -> Result<VideosProps, Reply> {
    let view = View::of(&app, &request).await?;
    videos_page(&view, ProjectErrors::default()).await
}

/// The home page. `errors` say why a new project is refused.
pub async fn videos_page(view: &View, errors: ProjectErrors) -> Result<VideosProps, Reply> {
    let mut repositories = Vec::new();
    for id in &view.projects {
        let project = view.project(id.as_str())?;
        repositories.push(RepositoryRow {
            published: published(&view.server, &project).await?,
            repository: project.id,
            name: project.name,
        });
    }
    let (bar, app) = (view.bar_of_home(), view.server.settings.app.url.clone());
    Ok(VideosProps { bar, app, repositories, errors })
}

pub async fn repository(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<RepositoryProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let Published { kind, series } = published(&app.server, &project).await?;
    Ok(RepositoryProps {
        bar: view.bar_of_project(&project.id),
        connector: format!("{}/mcp", app.server.settings.app.url),
        has_draft: project.refs.branches().any(|(branch, _)| branch != "main"),
        repository: project.id,
        repository_name: project.name,
        kind,
        series,
    })
}

/// The videos of the current build of `main`, by series.
async fn published(server: &Server, project: &Project) -> Result<Published, Reply> {
    let builds = match project.refs.main() {
        Some(main) => server.builds_of(&project.id, main.as_str()).await?,
        None => Vec::new(),
    };
    Ok(match current(&builds) {
        Some(build) => series_of(server, build)?,
        None => Published { kind: SiteRoot::Series, series: Vec::new() },
    })
}

fn series_of(server: &Server, build: &Build) -> io::Result<Published> {
    let videos = server.videos(Some(build), None)?;
    let site = server.site(build)?;
    let site = site.ok_or_else(|| io::Error::other(format!("{} has no site", build.id)))?.site;
    let series = site.series.into_iter().map(|series| Series {
        title: series.title,
        videos: series
            .videos
            .iter()
            .filter_map(|id| videos.iter().find(|video| video.video == *id).cloned())
            .collect(),
    });
    Ok(Published {
        kind: match site.root {
            Root::Video => SiteRoot::Video,
            Root::Series => SiteRoot::Series,
            Root::Library => SiteRoot::Library,
        },
        series: series.filter(|series| !series.videos.is_empty()).collect(),
    })
}
