//! The home page of a space, and the page of a project: the published videos.

use aula_cloud_contract::{
    LOGIN, Playlist, ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow,
    ProjectSettingsProps, Published, PublishedVideo, SpacePath, VideosProps, WelcomeProps,
};
use aula_cloud_store::projects::Project;
use aula_contract::BuildRoot;
use aula_inertia::{Reply, Request, page_here};
use axum::http::HeaderMap;

use super::listed::{home_page, project_page};
use super::playlist::{playlist_href, playlists, share_of_page};
use super::view::{Passed, View, page_head, path_of_space, project_href};
use super::{Visitor, WebApp};
use crate::answer::Failure;
use crate::media::UNLISTED;
use crate::server::Server;

pub async fn videos(
    app: WebApp,
    visitor: Visitor,
    request: Request,
    _: SpacePath,
    (): (),
) -> Result<VideosProps, Reply> {
    let view = match visitor {
        Visitor::Person(view) => view,
        Visitor::Stranger(space, ()) => {
            let listed = app.server.listed_projects(&space.id).await?;
            return Err(if listed.is_empty() {
                let props = WelcomeProps { sign_in: LOGIN.href(&path_of_space(&space.address)) };
                page_here(&request, &props, HeaderMap::from_iter([UNLISTED]))
            } else {
                let page = home_page(&app.server, &space, listed, None).await?;
                page_here(&request, &page, HeaderMap::new())
            });
        }
    };
    let mut projects = Vec::new();
    for project in app.server.readable_projects(&view.member.in_web_app()).await? {
        let published = app.server.published(&project.id).await?;
        projects.push(ProjectRow {
            published: playlists_of(&app.server, &project, published.as_ref()).await?,
            open_drafts: app.server.open_drafts(&project.id).await?,
            space: project.space.to_string(),
            address: project.address.to_string(),
            name: project.name,
            archived: project.archived,
        });
    }
    let (bar, app) = (view.bar_of_home(), view.url());
    Ok(VideosProps {
        bar,
        head: page_head(&[]),
        space: view.space().space,
        app,
        connector: view.connector(),
        projects,
    })
}

pub async fn project(
    app: WebApp,
    visitor: Visitor<Project>,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectProps, Reply> {
    match visitor {
        Visitor::Stranger(space, project) => {
            let page = project_page(&app.server, &space, &project).await?;
            Err(page_here(&request, &page, HeaderMap::new()))
        }
        Visitor::Person(view) => videos_page(&view, &path).await,
    }
}

/// The page of a project.
async fn videos_page(view: &View, path: &ProjectPath) -> Result<ProjectProps, Reply> {
    let server = &view.server;
    let project = view.project(&path.address).await?;
    let published = server.published(&project.id).await?;
    let Published { kind, playlists } = playlists_of(server, &project, published.as_ref()).await?;
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        head: page_head(&[&project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        connector: view.connector(),
        kind,
        playlists,
    })
}

/// The settings of a project. Each action checks the level of the person. Each control of the page writes, so an
/// archived project has no such page.
pub async fn settings(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectSettingsProps, Reply> {
    let project = view.unarchived(&path.address).await?;
    Ok(ProjectSettingsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Settings", &project.name]),
        project: view.head_of(&project).await?,
        app: view.url(),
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
    let kind = published.map_or(BuildRoot::Playlist, |published| published.site.site.root);
    let playlists = (kind != BuildRoot::Video).then_some(listed.len());
    let videos = listed.iter().map(|(_, videos)| videos.len()).sum();
    Ok(ProjectHead {
        space: project.space.to_string(),
        address: project.address.to_string(),
        name: project.name.clone(),
        visibility: project.visibility,
        visibility_set: project.visibility_set.clone(),
        archived: project.archived.clone(),
        share: share_of_page(server, project, &project_href(project)),
        counts: ProjectCounts { playlists, videos },
        open_drafts: server.open_drafts(&project.id).await?,
        open_issues: server.open_issue_count(&project.id).await?,
    })
}

/// The videos of the published version `published`, by playlist.
async fn playlists_of(
    server: &Server,
    project: &Project,
    published: Option<&Passed>,
) -> Result<Published, Failure> {
    let Some(published) = published else {
        return Ok(Published { kind: BuildRoot::Playlist, playlists: Vec::new() });
    };
    let site = &published.site;
    let lost = server.lost_issues(&project.id, site).await?;
    let has_pages = !playlists(&site.site).is_empty();
    let mut shown = Vec::new();
    for (playlist, videos) in site.playlists() {
        let videos = server.published_videos(project, published, videos).into_iter();
        let videos = videos.map(|video| PublishedVideo {
            lost_issues: lost.get(&video.video).copied().unwrap_or_default(),
            video,
        });
        shown.push(Playlist {
            title: playlist.title.clone(),
            link: has_pages.then(|| playlist_href(project, None, &playlist.id)),
            videos: videos.collect(),
        });
    }
    Ok(Published { kind: site.site.root, playlists: shown })
}
