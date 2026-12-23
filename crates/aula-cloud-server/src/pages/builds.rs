//! The lists of the builds and of the deployments (the builds of `main`), and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BuildDetail, BuildPath, BuildProps, BuildRow, BuildsProps, DeploymentRow, DeploymentsProps,
    ProjectBuildsProps, ProjectDeploymentsProps, ProjectHead, ProjectPath,
};
use aula_git_server::Version;
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::drafts::whole;
use super::view::{View, links_of, missing, project_href, relative_time};
use crate::builds::warnings as warnings_page;
use crate::records::{Build, BuildId, newest};
use crate::stored::{BuildResult, End};

/// A list has the builds, or the builds of `main`.
const ALL: Option<&str> = None;
const PUBLISHED: Option<&str> = Some("main");

/// A build of a list, with its row and the draft that it published.
fn deployment(build: &Build, row: BuildRow, versions: &[Version]) -> DeploymentRow {
    let version = versions.iter().find(|version| version.commit.as_str() == build.commit);
    let draft = version.map_or(&build.branch, |version| &version.draft).clone();
    DeploymentRow { build: row, draft }
}

/// The builds of all the projects.
async fn list(view: &View, branch: Option<&str>) -> Result<Vec<DeploymentRow>, Reply> {
    let server = &view.server;
    let builds = server.builds(None, branch).await?;
    let rows = server.projects().await?.into_iter();
    let projects: HashMap<_, _> = rows.map(|project| (project.id.clone(), project)).collect();
    // The versions of each project that has a build of `main` in the list.
    let mut versions = HashMap::new();
    let mut list = Vec::new();
    for build in &builds {
        // It was archived after the read of the builds.
        let Some(project) = projects.get(&build.project) else { continue };
        if build.branch == "main" && !versions.contains_key(&project.id) {
            let opened = server.open_project(project.clone())?;
            let read = opened.map(|project| project.versions()).transpose()?;
            versions.insert(project.id.clone(), read.unwrap_or_default());
        }
        let versions = versions.get(&project.id).map_or(&[][..], Vec::as_slice);
        let row = View::row_of(&project.address, &project.name, build, versions);
        list.push(deployment(build, row, versions));
    }
    Ok(list)
}

/// The head of a tab of the project at `address`, and its builds.
async fn tab(
    view: &View,
    address: &str,
    branch: Option<&str>,
) -> Result<(ProjectHead, Vec<DeploymentRow>), Reply> {
    let project = view.project(address).await?;
    let versions = project.versions()?;
    let head = view.head_of(&project).await?;
    let builds = view.server.builds(Some(&project.id), branch).await?;
    let rows = View::rows_of(&project, &builds, &versions).into_iter().zip(&builds);
    Ok((head, rows.map(|(row, build)| deployment(build, row, &versions)).collect()))
}

fn rows(list: Vec<DeploymentRow>) -> Vec<BuildRow> {
    list.into_iter().map(|row| row.build).collect()
}

pub async fn builds(app: WebApp, request: Request, (): (), (): ()) -> Result<BuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    Ok(BuildsProps { bar: view.bar_of_home(), builds: rows(list(&view, ALL).await?) })
}

pub async fn deployments(
    app: WebApp,
    request: Request,
    (): (),
    (): (),
) -> Result<DeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    Ok(DeploymentsProps { bar: view.bar_of_home(), deployments: list(&view, PUBLISHED).await? })
}

pub async fn project_builds(
    app: WebApp,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectBuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (project, builds) = tab(&view, &path.address, ALL).await?;
    Ok(ProjectBuildsProps { bar: view.bar_of_project(), project, builds: rows(builds) })
}

pub async fn project_deployments(
    app: WebApp,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectDeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (project, deployments) = tab(&view, &path.address, PUBLISHED).await?;
    Ok(ProjectDeploymentsProps { bar: view.bar_of_project(), project, deployments })
}

pub async fn build(
    app: WebApp,
    request: Request,
    path: BuildPath,
    (): (),
) -> Result<BuildProps, Reply> {
    build_page(&View::of(&app, &request).await?, &path, None).await
}

/// The most warnings that the page of a build shows at a time.
const WARNINGS_OF_PAGE: usize = 10;

/// One build: its state, its errors, the page at `cursor` of its warnings, the time of its steps and its
/// videos.
pub async fn build_page(
    view: &View,
    path: &BuildPath,
    cursor: Option<&str>,
) -> Result<BuildProps, Reply> {
    let BuildPath { address, commit, n } = path;
    let server = &view.server;
    let not_found = || missing("not found");
    let project = view.project(address).await?;
    let n = whole(*n).and_then(|n| i64::try_from(n).ok()).ok_or_else(not_found)?;
    let build = server.build(&BuildId::of(&project.id, commit, n)).await?;
    let build = build.ok_or_else(not_found)?;
    let versions = project.versions()?;
    let all = server.builds_of(&project.id, commit).await?;
    let result = server.result(&build)?;
    let errors = result.as_ref().and_then(|result| result.end.errors()).or(build.error.as_deref());
    let warnings = result.as_ref().map_or(&[][..], |result| &result.warnings);
    let warnings = warnings_page(warnings, None, None, cursor, WARNINGS_OF_PAGE)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(BuildProps {
        bar: view.bar_in_project(&project, project_href(&project.address)),
        name: server.branch_name(&project.id, &build.branch).await?,
        warnings,
        retryable: newest(&all).is_none_or(|build| !build.is_active()),
        build: BuildDetail {
            build: View::row_of(&project.address, &project.name, &build, &versions),
            ended_time: build.ended_at.as_deref().map(relative_time),
            errors: errors.map(ToOwned::to_owned),
            videos: links_of(server.videos(&project.address, Some(&build), Some(commit))?),
            steps: result.as_ref().map(|result| result.steps.clone()).unwrap_or_default(),
            picks: match result {
                Some(BuildResult { end: End::Passed { narrators, .. }, .. }) => Some(narrators),
                _ => None,
            },
        },
    })
}
