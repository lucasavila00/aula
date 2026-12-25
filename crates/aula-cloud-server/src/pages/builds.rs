//! The lists of the builds, and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BUILD_LOG, BuildDetail, BuildPath, BuildProps, BuildQueue, BuildState, BuildsProps,
    ListedBuild, PROJECT_BUILDS, Page, ProjectBuildsProps, ProjectPath, QueuedBuild, RAW_BUILD_LOG,
    TopBarLevel,
};
use aula_git_server::{CommitId, Version};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::drafts::{level_of, whole};
use super::view::{
    Project, View, head, info, links_of, milliseconds_of, missing, path_of, reading, relative_time,
    subject_and_body,
};
use crate::answer::Failure;
use crate::builds::warnings as warnings_page;
use crate::records::{Build, BuildId, newest};

/// The builds of all the projects.
pub async fn builds(
    _: WebApp,
    view: View,
    _: Request,
    (): (),
    (): (),
) -> Result<BuildsProps, Reply> {
    builds_page(&view, None).await
}

/// The page at `cursor` of the builds of all the projects.
pub async fn builds_page(view: &View, cursor: Option<&str>) -> Result<BuildsProps, Reply> {
    let server = &view.server;
    let queue = server.queue().await?;
    let page = server.builds(None, cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let mut projects = HashMap::new();
    for project in server.readable_projects(view.person.in_web_app()).await? {
        if !queue.iter().chain(&page.items).any(|build| build.project == project.id) {
            continue;
        }
        if let Some(project) = server.open_project(project)? {
            let versions = project.versions()?;
            projects.insert(project.id.clone(), (project, versions));
        }
    }
    let row = |build: &Build| {
        let project = projects.get(&build.project);
        project.map(|(project, versions)| listed(project, versions, build)).transpose()
    };
    let places = server.settings.limits.builds_at_once.get();
    let in_use = queue.iter().filter(|build| build.state == BuildState::Running).count();
    let mut builds = Vec::new();
    for build in &queue {
        builds.push(match row(build)? {
            Some(build) => QueuedBuild::Shown { build: Box::new(build) },
            None => QueuedBuild::Hidden {
                state: build.state,
                place: build.place,
                milliseconds: milliseconds_of(build),
            },
        });
    }
    let mut items = Vec::new();
    for build in &page.items {
        // None: it was archived after the read of the builds.
        items.extend(row(build)?);
    }
    Ok(BuildsProps {
        bar: view.bar_of_home(),
        head: head(&["Builds"]),
        queue: BuildQueue { places, in_use, builds },
        builds: page_of(items, page),
    })
}

/// The builds of one project.
pub async fn project_builds(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<ProjectBuildsProps, Reply> {
    project_builds_page(&view, &path, None).await
}

/// The page at `cursor` of the builds of one project.
pub async fn project_builds_page(
    view: &View,
    path: &ProjectPath,
    cursor: Option<&str>,
) -> Result<ProjectBuildsProps, Reply> {
    let project = view.project(&path.address).await?;
    let page = view.server.builds(Some(&project.id), cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let versions = project.versions()?;
    let rows = page.items.iter().map(|build| listed(&project, &versions, build));
    let items = rows.collect::<Result<_, _>>()?;
    Ok(ProjectBuildsProps {
        bar: view.bar_of_project(&project),
        head: head(&["Builds", &project.name]),
        project: view.head_of(&project).await?,
        builds: page_of(items, page),
    })
}

/// The page with the rows `items` of the builds of `page`.
fn page_of(items: Vec<ListedBuild>, page: Page<Build>) -> Page<ListedBuild> {
    let Page { total, start, size, previous_cursor, next_cursor, .. } = page;
    Page { items, total, start, size, previous_cursor, next_cursor }
}

/// The row of a build of a project, with the subject of its commit.
fn listed(project: &Project, versions: &[Version], build: &Build) -> Result<ListedBuild, Failure> {
    let none = || format!("git has no commit {} of a build", build.commit);
    let id = CommitId::parse(&build.commit).ok_or_else(none)?;
    let commit = reading(|| project.commit(&id))?.ok_or_else(none)?;
    Ok(ListedBuild {
        build: View::row_of(&project.address, &project.name, build, versions),
        subject: subject_and_body(&commit.message).0,
    })
}

pub async fn build(
    _: WebApp,
    view: View,
    _: Request,
    path: BuildPath,
    (): (),
) -> Result<BuildProps, Reply> {
    build_page(&view, &path, None).await
}

/// The project and the build at `path`, for a person who can open its page.
pub async fn at(view: &View, path: &BuildPath) -> Result<(Project, Build), Reply> {
    let not_found = || missing("not found");
    let project = view.project(&path.address).await?;
    let n = whole(path.n).and_then(|n| i64::try_from(n).ok()).ok_or_else(not_found)?;
    let build = view.server.build(&BuildId::of(&project.id, &path.commit, n)).await?;
    Ok((project, build.ok_or_else(not_found)?))
}

/// The most warnings that the page of a build shows at a time.
const WARNINGS_OF_PAGE: usize = 10;

/// One build: its state, its errors, the page at `cursor` of its warnings and its videos. The page asks for its log
/// (`build_log.rs`).
pub async fn build_page(
    view: &View,
    path: &BuildPath,
    cursor: Option<&str>,
) -> Result<BuildProps, Reply> {
    let (server, commit) = (&view.server, &path.commit);
    let (project, build) = at(view, path).await?;
    let versions = project.versions()?;
    let all = server.builds_of(&project.id, commit).await?;
    let result = server.result(&build)?;
    let passed = server.passed(Some(&build))?;
    let errors = result.as_ref().and_then(|result| result.end.errors()).or(build.error.as_deref());
    let warnings = result.as_ref().map_or(&[][..], |result| &result.warnings);
    let warnings = warnings_page(warnings, None, None, cursor, WARNINGS_OF_PAGE)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let not_found = || missing("not found");
    let id = CommitId::parse(commit).ok_or_else(not_found)?;
    let of = reading(|| project.commit(&id))?.ok_or_else(not_found)?;
    let row = View::row_of(&project.address, &project.name, &build, &versions);
    let name = server.branch_name(&project.id, &build.branch).await?;
    let title = match row.version {
        Some(version) => format!("Build of version {version}"),
        None => format!("Build of {name}"),
    };
    // Only code mode has the tab Builds.
    let level = if view.person.code_mode {
        let href = PROJECT_BUILDS.href(&path_of(&project.address), &());
        TopBarLevel { title: "Builds".to_owned(), href }
    } else {
        level_of(&project, &build.branch, &name)
    };
    let videos = passed.iter().flat_map(|passed| &passed.site.videos);
    Ok(BuildProps {
        bar: view.bar_in_level(&project, level),
        head: head(&[&title, &project.name]),
        name,
        subject: subject_and_body(&of.message).0,
        attempts: View::rows_of(&project, &all, &versions),
        info: passed.as_ref().map(|passed| info(&passed.site)),
        warnings,
        retryable: project.archived.is_none()
            && newest(&all).is_none_or(|build| !build.is_active()),
        build: BuildDetail {
            build: row,
            ended_time: build.ended_at.as_deref().map(relative_time),
            errors: errors.map(ToOwned::to_owned),
            log: BUILD_LOG.href(path),
            raw_log: RAW_BUILD_LOG.href(path),
            videos: links_of(server.videos(&project.address, videos, Some(commit))),
        },
    })
}
