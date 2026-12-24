//! The home page, and the page of a project: the published videos.

use std::collections::HashMap;
use std::io;

use aula_cloud_contract::{
    ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow, Published, PublishedVideo,
    Series, SiteRoot, VideosProps,
};
use aula_contract::BuildRoot;
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::playlist::{playlist_href, playlists, videos_of};
use super::view::{Project, View};
use crate::answer::Failure;
use crate::records::{Build, current};
use crate::server::Server;
use crate::sign_in::Person;

pub async fn videos(app: WebApp, request: Request, (): (), (): ()) -> Result<VideosProps, Reply> {
    let view = View::of(&app, &request).await?;
    let mut projects = Vec::new();
    for row in app.server.projects().await? {
        let Some(project) = app.server.open_project(row)? else { continue };
        projects.push(ProjectRow {
            published: published(&app.server, &project, Some(&view.person)).await?,
            open_drafts: project.open_drafts(),
            address: project.address.to_string(),
            name: project.name,
            public: project.public,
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
    let view = View::open(&app, &request).await?;
    let person = view.person.as_ref();
    let project = view.project(&path.address).await?;
    let published = published(&app.server, &project, person).await?;
    let comments = match person {
        Some(_) => app.server.comments_of_deleted_videos(&project).await?,
        None => Vec::new(),
    };
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        project: head_of(&app.server, &project, &published, person),
        connector: person.map(|_| view.connector()),
        kind: published.kind,
        series: published.series,
        comments,
    })
}

/// The head of a tab of a project, from what `published` gives. `person` is `None` for a reader.
pub fn head_of(
    server: &Server,
    project: &Project,
    published: &Published,
    person: Option<&Person>,
) -> ProjectHead {
    let videos = published.series.iter().map(|series| series.videos.len()).sum();
    let playlists = (published.kind != SiteRoot::Video).then_some(published.series.len());
    ProjectHead {
        app: server.settings.app.url.clone(),
        address: project.address.to_string(),
        name: project.name.clone(),
        counts: ProjectCounts { playlists, videos },
        public: project.public,
        open_drafts: person.map(|_| project.open_drafts()),
    }
}

/// The videos of the current build of `main`, by series. `person` is `None` for a reader, who gets no number of
/// comments.
pub async fn published(
    server: &Server,
    project: &Project,
    person: Option<&Person>,
) -> Result<Published, Reply> {
    let builds = match project.refs.main() {
        Some(main) => server.builds_of(&project.id, main.as_str()).await?,
        None => Vec::new(),
    };
    Ok(match current(&builds) {
        Some(build) => series_of(server, project, build, person).await?,
        None => Published { kind: SiteRoot::Series, series: Vec::new() },
    })
}

async fn series_of(
    server: &Server,
    project: &Project,
    build: &Build,
    person: Option<&Person>,
) -> Result<Published, Failure> {
    let said = match person {
        Some(_) => server.said(&project.id, &build.commit).await?,
        None => None,
    };
    let lost = match said {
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
        kind: match site.root {
            BuildRoot::Video => SiteRoot::Video,
            BuildRoot::Series => SiteRoot::Series,
            BuildRoot::Library => SiteRoot::Library,
        },
        series: series.filter(|series| !series.videos.is_empty()).collect(),
    })
}
