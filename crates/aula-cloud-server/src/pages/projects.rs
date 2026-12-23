//! The home page, and the page of a project: the published videos.

use std::io;

use aula_cloud_contract::{
    ProjectCounts, ProjectErrors, ProjectHead, Published, RepositoryPath, RepositoryProps,
    RepositoryRow, Series, SiteRoot, VideosProps,
};
use aula_contract::BuildRoot;
use aula_git_server::Version;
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
            open_drafts: project.open_drafts(&project.versions()?),
            repository: project.id,
            name: project.name,
        });
    }
    let (bar, app) = (view.bar_of_home(), view.server.settings.app.url.clone());
    Ok(VideosProps { bar, app, connector: view.connector(), repositories, errors })
}

pub async fn repository(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<RepositoryProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let published = published(&app.server, &project).await?;
    Ok(RepositoryProps {
        bar: view.bar_of_project(),
        project: head_of(&project, &published, &project.versions()?),
        connector: view.connector(),
        kind: published.kind,
        series: published.series,
    })
}

/// The head of a tab of a project, from what `published` gives and the versions of the project.
pub fn head_of(project: &Project, published: &Published, versions: &[Version]) -> ProjectHead {
    let videos = published.series.iter().map(|series| series.videos.len()).sum();
    let playlists = (published.kind != SiteRoot::Video).then_some(published.series.len());
    ProjectHead {
        id: project.id.clone(),
        name: project.name.clone(),
        counts: (videos > 0 || project.has_draft()).then_some(ProjectCounts { playlists, videos }),
        open_drafts: project.open_drafts(versions),
    }
}

/// The videos of the current build of `main`, by series.
pub async fn published(server: &Server, project: &Project) -> Result<Published, Reply> {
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
            BuildRoot::Video => SiteRoot::Video,
            BuildRoot::Series => SiteRoot::Series,
            BuildRoot::Library => SiteRoot::Library,
        },
        series: series.filter(|series| !series.videos.is_empty()).collect(),
    })
}
