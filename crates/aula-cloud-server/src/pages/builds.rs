//! The lists of the builds and of the deployments (the builds of `main`), and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BuildDetail, BuildPath, BuildProps, BuildRow, BuildsProps, DeploymentRow, DeploymentsProps,
    ProjectHead, RepositoryBuildsProps, RepositoryDeploymentsProps, RepositoryPath,
};
use aula_git_server::{CommitId, RepositoryId, Version};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::drafts::whole;
use super::view::{View, links_of, missing, project_href, relative_time};
use crate::builds::warnings as warnings_page;
use crate::records::{Build, newest};
use crate::stored::{BuildResult, End};

/// The versions of each project that has a row in a list.
type Versions = HashMap<String, Vec<Version>>;

/// The builds of all the projects, with the versions of each project that has a build of `main` in it.
async fn list(view: &View, branch: Option<&str>) -> Result<(Vec<Build>, Versions), Reply> {
    let builds = view.server.builds(None, branch).await?;
    let mut versions = HashMap::new();
    for build in builds.iter().filter(|build| build.branch == "main") {
        if !versions.contains_key(&build.repository) {
            let project = view.project(&build.repository)?;
            versions.insert(build.repository.clone(), project.versions()?);
        }
    }
    Ok((builds, versions))
}

/// The head of a tab of the project `id`, its builds, and its versions.
async fn tab(
    view: &View,
    id: &str,
    branch: Option<&str>,
) -> Result<(ProjectHead, Vec<Build>, Versions), Reply> {
    let project = view.project(id)?;
    let versions = project.versions()?;
    let head = view.head_of(&project, &versions).await?;
    let builds = view.server.builds(Some(&project.id), branch).await?;
    Ok((head, builds, HashMap::from([(project.id, versions)])))
}

fn versions_of<'a>(versions: &'a Versions, build: &Build) -> &'a [Version] {
    versions.get(&build.repository).map_or(&[], Vec::as_slice)
}

fn build_rows(view: &View, builds: &[Build], versions: &Versions) -> Vec<BuildRow> {
    builds.iter().map(|build| view.row_of(build, versions_of(versions, build))).collect()
}

fn deployment_rows(view: &View, builds: &[Build], versions: &Versions) -> Vec<DeploymentRow> {
    let rows = builds.iter().map(|build| {
        let versions = versions_of(versions, build);
        let version = versions.iter().find(|version| version.commit.as_str() == build.commit);
        let draft = version.map_or(&build.branch, |version| &version.draft).clone();
        DeploymentRow { build: view.row_of(build, versions), draft }
    });
    rows.collect()
}

pub async fn builds(app: WebApp, request: Request, (): (), (): ()) -> Result<BuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (builds, versions) = list(&view, None).await?;
    let builds = build_rows(&view, &builds, &versions);
    Ok(BuildsProps { bar: view.bar_of_home(), repository: None, builds })
}

pub async fn deployments(
    app: WebApp,
    request: Request,
    (): (),
    (): (),
) -> Result<DeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (builds, versions) = list(&view, Some("main")).await?;
    let deployments = deployment_rows(&view, &builds, &versions);
    Ok(DeploymentsProps { bar: view.bar_of_home(), repository: None, deployments })
}

pub async fn repository_builds(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<RepositoryBuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (project, builds, versions) = tab(&view, &path.repository, None).await?;
    let builds = build_rows(&view, &builds, &versions);
    Ok(RepositoryBuildsProps { bar: view.bar_of_project(), project, builds })
}

pub async fn repository_deployments(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<RepositoryDeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let (project, builds, versions) = tab(&view, &path.repository, Some("main")).await?;
    let deployments = deployment_rows(&view, &builds, &versions);
    Ok(RepositoryDeploymentsProps { bar: view.bar_of_project(), project, deployments })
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
    let BuildPath { repository, commit, n } = path;
    let server = &view.server;
    let not_found = || missing("not found");
    let known = RepositoryId::parse(repository).is_some() && CommitId::parse(commit).is_some();
    let n = whole(*n).filter(|_| known && !view.is_archived(repository)).ok_or_else(not_found)?;
    let build = server.build(&format!("{repository}@{commit}/{n}")).await?;
    let build = build.ok_or_else(not_found)?;
    let versions = view.project(repository)?.versions()?;
    let all = server.builds_of(repository, commit).await?;
    let result = server.result(&build)?;
    let errors = result.as_ref().and_then(|result| result.end.errors()).or(build.error.as_deref());
    let warnings = result.as_ref().map_or(&[][..], |result| &result.warnings);
    let warnings = warnings_page(warnings, None, None, cursor, WARNINGS_OF_PAGE)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(BuildProps {
        bar: view.bar_in_project(repository, project_href(repository)),
        name: server.branch_name(repository, &build.branch).await?,
        warnings,
        retryable: newest(&all).is_none_or(|build| !build.is_active()),
        build: BuildDetail {
            build: view.row_of(&build, &versions),
            ended_time: build.ended_at.as_deref().map(relative_time),
            errors: errors.map(ToOwned::to_owned),
            videos: links_of(server.videos(Some(&build), Some(commit))?),
            steps: result.as_ref().map(|result| result.steps.clone()).unwrap_or_default(),
            picks: match result {
                Some(BuildResult { end: End::Passed { narrators, .. }, .. }) => Some(narrators),
                _ => None,
            },
        },
    })
}
