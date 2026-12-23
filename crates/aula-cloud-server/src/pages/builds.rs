//! The lists of the builds and of the deployments (the builds of `main`), and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BuildDetail, BuildPath, BuildProps, BuildRow, BuildsProps, BuildsQuery, DeploymentRow,
    DeploymentsProps, RepositoryBuildsProps, RepositoryDeploymentsProps, RepositoryPath,
};
use aula_git_server::{CommitId, RepositoryId, Version};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::drafts::whole;
use super::view::{View, links_of, missing, relative_time};
use crate::records::{Build, newest};
use crate::stored::{BuildResult, End, text_of};

/// The builds of a list, with the versions of each project that has a build of `main` in it.
async fn list(
    view: &View,
    repository: Option<&str>,
    branch: Option<&str>,
    query: &BuildsQuery,
) -> Result<(Vec<Build>, HashMap<String, Vec<Version>>), Reply> {
    let before = query.before.as_deref().filter(|before| !before.is_empty());
    let mut builds = view.server.builds(repository, branch, before).await?;
    builds.retain(|build| !view.is_archived(&build.repository));
    let mut versions = HashMap::new();
    for build in builds.iter().filter(|build| build.branch == "main") {
        if !versions.contains_key(&build.repository) {
            let project = view.project(&build.repository)?;
            versions.insert(build.repository.clone(), project.versions()?);
        }
    }
    Ok((builds, versions))
}

async fn build_rows(
    view: &View,
    repository: Option<&str>,
    query: &BuildsQuery,
) -> Result<Vec<BuildRow>, Reply> {
    let (builds, versions) = list(view, repository, None, query).await?;
    let rows = builds.iter().map(|build| {
        let versions = versions.get(&build.repository).map_or(&[][..], Vec::as_slice);
        view.row_of(build, versions)
    });
    Ok(rows.collect())
}

async fn deployment_rows(
    view: &View,
    repository: Option<&str>,
    query: &BuildsQuery,
) -> Result<Vec<DeploymentRow>, Reply> {
    let (builds, versions) = list(view, repository, Some("main"), query).await?;
    let rows = builds.iter().map(|build| {
        let versions = versions.get(&build.repository).map_or(&[][..], Vec::as_slice);
        let version = versions.iter().find(|version| version.commit.as_str() == build.commit);
        let draft = version.map_or(&build.branch, |version| &version.draft).clone();
        DeploymentRow { build: view.row_of(build, versions), draft }
    });
    Ok(rows.collect())
}

pub async fn builds(
    app: WebApp,
    request: Request,
    (): (),
    query: BuildsQuery,
) -> Result<BuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let builds = build_rows(&view, None, &query).await?;
    Ok(BuildsProps { bar: view.bar_of_home(), repository: None, builds })
}

pub async fn deployments(
    app: WebApp,
    request: Request,
    (): (),
    query: BuildsQuery,
) -> Result<DeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let deployments = deployment_rows(&view, None, &query).await?;
    Ok(DeploymentsProps { bar: view.bar_of_home(), repository: None, deployments })
}

pub async fn repository_builds(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    query: BuildsQuery,
) -> Result<RepositoryBuildsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    Ok(RepositoryBuildsProps {
        bar: view.bar_of_project(&project.id),
        builds: build_rows(&view, Some(&project.id), &query).await?,
        repository: project.id,
        repository_name: project.name,
    })
}

pub async fn repository_deployments(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    query: BuildsQuery,
) -> Result<RepositoryDeploymentsProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    Ok(RepositoryDeploymentsProps {
        bar: view.bar_of_project(&project.id),
        deployments: deployment_rows(&view, Some(&project.id), &query).await?,
        repository: project.id,
        repository_name: project.name,
    })
}

/// One build: its state, its errors, the time of its steps and its videos.
pub async fn build(
    app: WebApp,
    request: Request,
    path: BuildPath,
    (): (),
) -> Result<BuildProps, Reply> {
    let BuildPath { repository, commit, n } = &path;
    let not_found = || missing("not found");
    let view = View::of(&app, &request).await?;
    let known = RepositoryId::parse(repository).is_some() && CommitId::parse(commit).is_some();
    let n = whole(*n).filter(|_| known && !view.is_archived(repository)).ok_or_else(not_found)?;
    let build = app.server.build(&format!("{repository}@{commit}/{n}")).await?;
    let build = build.ok_or_else(not_found)?;
    let versions = view.project(repository)?.versions()?;
    let all = app.server.builds_of(repository, commit).await?;
    let result = app.server.result(&build)?;
    let errors = result.as_ref().and_then(|result| result.end.errors()).or(build.error.as_deref());
    Ok(BuildProps {
        bar: view.bar_of_project(repository),
        name: app.server.branch_name(repository, &build.branch).await?,
        retryable: newest(&all).is_none_or(|build| !build.is_active()),
        build: BuildDetail {
            build: view.row_of(&build, &versions),
            ended_time: build.ended_at.as_deref().map(relative_time),
            errors: errors.map(ToOwned::to_owned),
            warnings: result.as_ref().map(|result| text_of(&result.warnings)).unwrap_or_default(),
            videos: links_of(app.server.videos(Some(&build), Some(commit))?),
            steps: result.as_ref().map(|result| result.steps.clone()),
            picks: match result {
                Some(BuildResult { end: End::Passed { narrators, .. }, .. }) => Some(narrators),
                _ => None,
            },
        },
    })
}
