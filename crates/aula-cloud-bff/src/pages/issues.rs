//! The Issues tab of a project: the issues on all its videos.

use aula_cloud_contract::{ISSUES, IssueView, IssuesProps, ProjectPath, ShowIssues};
use aula_inertia::{Reply, Request, failure, page_at};
use axum::http::StatusCode;

use super::WebApp;
use super::projects::head_of;
use super::view::{View, page_head};

pub async fn issues(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<IssuesProps, Reply> {
    issues_page(&view, &path, IssueView::Open, None).await
}

/// The page at `cursor` of the open or of the closed issues of a project.
async fn issues_page(
    view: &View,
    path: &ProjectPath,
    shown: IssueView,
    cursor: Option<&str>,
) -> Result<IssuesProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let published = server.published(&project.id).await?;
    let site = published.as_ref().map(|published| &published.site);
    let issues = server.issues_of_project(&project, site, shown, cursor).await?;
    Ok(IssuesProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Issues", &project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        closed: server.closed_issue_count(&project.id, None).await?,
        view: shown,
        issues: issues.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?,
    })
}

/// The tab, with its open or its closed issues, or with another page of them.
pub async fn show(_: WebApp, view: View, _: Request, body: ShowIssues) -> Result<Reply, Reply> {
    let ShowIssues { address, view: shown, cursor } = body;
    let path = ProjectPath { space: view.space().space, address };
    let page = issues_page(&view, &path, shown, cursor.as_deref()).await?;
    Ok(page_at(&ISSUES, &path, &(), &page))
}
