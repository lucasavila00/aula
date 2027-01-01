//! The home page of an organization, and the page of a project: the published videos.

use crate::answer::Reply;
use aula_cloud_contract::{
    OrgPath, Playlist, ProjectCounts, ProjectHead, ProjectPath, ProjectProps, ProjectRow,
    ProjectSettingsProps, ProjectsQuery, PublishedVideo, Share, VideosProps,
};
use aula_cloud_rules::{Right, Visibility};
use aula_cloud_store::projects::Project;
use aula_inertia::{Request, page_here};
use axum::http::HeaderMap;

use super::listed::{home_page, project_page};
use super::view::{Passed, View, page_head, project_href};
use super::{Visitor, WebApp, closed_home};
use crate::answer::Failure;
use crate::roles::Allowed;
use crate::server::Server;

pub async fn videos(
    app: WebApp,
    visitor: Visitor,
    request: Request,
    _: OrgPath,
    query: ProjectsQuery,
) -> Result<VideosProps, Reply> {
    let view = match visitor {
        Visitor::Person(view) => view,
        Visitor::Stranger(stranger, ()) => {
            let listed = app.server.listed_projects(&stranger.org.id).await?;
            return Err(if listed.is_empty() {
                closed_home(stranger.person.as_ref(), &request)
            } else {
                let cursor = query.cursor.as_deref();
                let page = home_page(&app.server, &stranger, &request, listed, cursor).await?;
                page_here(&request, &page, HeaderMap::new())
            });
        }
    };
    let mut projects = Vec::new();
    let open = app.server.open_items(&view.member.org.id).await?;
    for project in app.server.readable_projects(&view.member.reader()).await? {
        let published = app.server.published(&project.id).await?;
        let items = open.of(&project.id);
        projects.push(ProjectRow {
            playlists: playlists_of(&app.server, &project, published.as_ref()).await?,
            open_drafts: items.drafts,
            open_issues: items.issues,
            org: project.org.to_string(),
            address: project.address.to_string(),
            name: project.name,
            visibility: project.visibility,
            archived: project.archived,
        });
    }
    let (bar, app) = (view.bar_of_home(), view.url());
    Ok(VideosProps {
        bar,
        head: page_head(&[]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: open.all(),
        app,
        connector: view.connector(),
        agent_setups: view.settings.agent_setups.clone(),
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
        Visitor::Stranger(stranger, project) => {
            let page = project_page(&app.server, &stranger, &project).await?;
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
    let playlists = playlists_of(server, &project, published.as_ref()).await?;
    Ok(ProjectProps {
        bar: view.bar_of_project(&project),
        head: page_head(&[&project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        connector: view.connector(),
        agent_setups: view.settings.agent_setups.clone(),
        playlists,
        failed_copies: server.failed_copies(&project.id).await?,
    })
}

/// The settings of a project. An archived project has no such page.
pub async fn settings(
    _: WebApp,
    (view, _): (View, Allowed),
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectSettingsProps, Reply> {
    let project = view.with_settings(&path.address).await?;
    Ok(ProjectSettingsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&[&project.name]),
        project: view.head_of(&project).await?,
        app: view.url(),
        copies: if view.member.role.has(Right::ChangeCopies) {
            Some(view.server.copies(&project.id).await?)
        } else {
            None
        },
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
    let videos = listed.iter().map(|(_, videos)| videos.len()).sum();
    Ok(ProjectHead {
        org: project.org.to_string(),
        address: project.address.to_string(),
        name: project.name.clone(),
        visibility: project.visibility,
        visibility_set: project.visibility_set.clone(),
        archived: project.archived.clone(),
        share: share_of(server, project),
        counts: ProjectCounts { playlists: listed.len(), videos },
        open_drafts: server.open_drafts(&project.id).await?,
        open_issues: server.open_issue_count(&project.id).await?,
    })
}

/// The link of the page of a listed project, for the dialog **Share**. With another visibility, or for an archived project, the page is not for anyone, and there is none.
fn share_of(server: &Server, project: &Project) -> Option<Share> {
    let visibility = project.visibility;
    let link = format!("{}{}", server.config.app_url.url, project_href(project));
    let open = visibility == Visibility::PublicListed && project.archived.is_none();
    open.then_some(Share { link, embed: None, visibility })
}

/// The videos of the published version `published`, by playlist.
async fn playlists_of(
    server: &Server,
    project: &Project,
    published: Option<&Passed>,
) -> Result<Vec<Playlist>, Failure> {
    let Some(published) = published else {
        return Ok(Vec::new());
    };
    let site = &published.site;
    let lost = server.lost_issues(&project.id, site).await?;
    let mut shown = Vec::new();
    for (playlist, videos) in site.playlists() {
        let lost = videos.iter().map(|video| lost.get(&video.link_id).copied().unwrap_or_default());
        let lost: Vec<_> = lost.collect();
        let videos = server.published_videos(project, &published.id, videos).into_iter().zip(lost);
        let videos = videos.map(|(video, lost_issues)| PublishedVideo { video, lost_issues });
        shown.push(Playlist { title: playlist.title.clone(), videos: videos.collect() });
    }
    Ok(shown)
}
