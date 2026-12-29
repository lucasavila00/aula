//! The Issues tab of a project: the issues on all its videos. And that of the home page: the open issues of all the projects.

use aula_cloud_contract::{
    IssueView, IssuesProps, IssuesQuery, ListQuery, OrgIssuesProps, OrgPath, ProjectPath,
};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::projects::head_of;
use super::view::{View, page_head};
use crate::issues::IssueList;
use crate::paging::at_url;
use crate::search::words_of;

pub async fn issues(
    _: WebApp,
    view: View,
    request: Request,
    path: ProjectPath,
    IssuesQuery { q, view: shown, cursor }: IssuesQuery,
) -> Result<IssuesProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let published = server.published(&project.id).await?;
    let site = published.as_ref().map(|published| &published.site);
    let (words, shown) = (words_of(q.as_deref()), shown.unwrap_or(IssueView::Open));
    let of = &[(&project, site)];
    let issues = server.listed_issues(of, false, &words, shown, cursor.as_deref()).await?;
    let issues = at_url(&request, issues, |issues| issues.page.previous_cursor.as_ref())?;
    let IssueList { open, closed, page } = issues;
    Ok(IssuesProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Issues", &project.name]),
        project: head_of(server, &project, published.as_ref()).await?,
        open,
        closed,
        issues: page,
    })
}

/// The open issues of all the projects. No issue is of an archived project: nobody can close it.
pub async fn org_issues(
    _: WebApp,
    view: View,
    request: Request,
    _: OrgPath,
    ListQuery { q, cursor }: ListQuery,
) -> Result<OrgIssuesProps, Reply> {
    let server = &view.server;
    let mut projects = Vec::new();
    for project in server.unarchived_projects(&view.member.org.id).await? {
        let published = server.published(&project.id).await?;
        projects.push((project, published.map(|published| published.site)));
    }
    let projects: Vec<_> =
        projects.iter().map(|(project, site)| (&**project, site.as_ref())).collect();
    let words = words_of(q.as_deref());
    let issues =
        server.listed_issues(&projects, true, &words, IssueView::Open, cursor.as_deref()).await?;
    let issues = at_url(&request, issues, |issues| issues.page.previous_cursor.as_ref())?;
    Ok(OrgIssuesProps {
        bar: view.bar_of_home(),
        head: page_head(&["Issues"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        issues: issues.page,
    })
}
