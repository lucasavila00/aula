//! The Issues tab of a project: the issues on all its videos. And that of the home page: the open issues of all the projects.

use aula_cloud_contract::{
    ISSUES, IssueView, IssuesProps, ORG_ISSUES, OrgIssuesProps, OrgPath, ProjectPath, SearchQuery,
    ShowIssues,
};
use aula_inertia::{Reply, Request, failure, page_at};
use axum::http::StatusCode;

use super::WebApp;
use super::projects::head_of;
use super::view::{View, page_head};
use crate::issues::IssueList;
use crate::search::words_of;

pub async fn issues(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    query: SearchQuery,
) -> Result<IssuesProps, Reply> {
    issues_page(&view, &path, &query, IssueView::Open, None).await
}

/// The page at `cursor` of the open or of the closed issues of a project that `query` keeps.
async fn issues_page(
    view: &View,
    path: &ProjectPath,
    query: &SearchQuery,
    shown: IssueView,
    cursor: Option<&str>,
) -> Result<IssuesProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let published = server.published(&project.id).await?;
    let site = published.as_ref().map(|published| &published.site);
    let words = words_of(query.q.as_deref());
    let issues = server.listed_issues(&[(&project, site)], false, &words, shown, cursor).await?;
    let IssueList { open, closed, page } =
        issues.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(IssuesProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Issues", &project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        open,
        closed,
        view: shown,
        issues: page,
    })
}

pub async fn org_issues(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    query: SearchQuery,
) -> Result<OrgIssuesProps, Reply> {
    org_issues_page(&view, &query, None).await
}

/// The page at `cursor` of the open issues of all the projects that `query` keeps. No issue is of an archived project: nobody
/// can close it.
async fn org_issues_page(
    view: &View,
    query: &SearchQuery,
    cursor: Option<&str>,
) -> Result<OrgIssuesProps, Reply> {
    let server = &view.server;
    let mut projects = Vec::new();
    for project in server.unarchived_projects(&view.member.org.id).await? {
        let published = server.published(&project.id).await?;
        projects.push((project, published.map(|published| published.site)));
    }
    let projects: Vec<_> =
        projects.iter().map(|(project, site)| (&**project, site.as_ref())).collect();
    let words = words_of(query.q.as_deref());
    let issues = server.listed_issues(&projects, true, &words, IssueView::Open, cursor).await?;
    let issues = issues.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(OrgIssuesProps {
        bar: view.bar_of_home(),
        head: page_head(&["Issues"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        issues: issues.page,
    })
}

/// The tab, with its open or its closed issues, or with another page of them.
pub async fn show(_: WebApp, view: View, _: Request, body: ShowIssues) -> Result<Reply, Reply> {
    let ShowIssues { address, view: shown, query, cursor } = body;
    let Some(address) = address else {
        if shown == IssueView::Closed {
            let why = "the list of all the projects has only the open issues";
            return Err(failure(StatusCode::BAD_REQUEST, why));
        }
        let page = org_issues_page(&view, &query, cursor.as_deref()).await?;
        return Ok(page_at(&ORG_ISSUES, &view.org(), &query, &page));
    };
    let path = ProjectPath { org: view.org().org, address };
    let page = issues_page(&view, &path, &query, shown, cursor.as_deref()).await?;
    Ok(page_at(&ISSUES, &path, &query, &page))
}
