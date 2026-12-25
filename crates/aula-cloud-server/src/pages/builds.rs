//! The lists of the builds, and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BUILD_LOG, BuildDetail, BuildPath, BuildProps, BuildQueue, BuildState, BuildsProps, BuiltVideo,
    DraftState, ListedBuild, NewestBuild, PROJECT_BUILDS, Page, ProjectBuildsProps, ProjectPath,
    QueuedBuild, RAW_BUILD_LOG, ShownWarnings, TabVideo, TabVideos, TopBarData, TopBarLevel,
};
use aula_contract::Finding;
use aula_git_server::{CommitId, Version};
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::drafts::{draft_of, level_of, whole};
use super::view::{
    Project, View, head, info, milliseconds_of, missing, path_of, reading, subject_and_body,
};
use crate::answer::Failure;
use crate::builds::{errors, summary_of};
use crate::paging::page;
use crate::queue;
use crate::records::{Build, BuildId, newest};
use crate::server::Server;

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
            Some(shown) => QueuedBuild::Shown {
                build: Box::new(shown),
                archived: projects
                    .get(&build.project)
                    .is_some_and(|(project, _)| project.archived.is_some()),
            },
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
        queue: BuildQueue { places, in_use, paused: queue::paused(server).await?, builds },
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
pub fn listed(
    project: &Project,
    versions: &[Version],
    build: &Build,
) -> Result<ListedBuild, Failure> {
    Ok(ListedBuild {
        build: View::row_of(&project.address, &project.name, build, versions),
        subject: subject_of(project, &build.commit)?,
    })
}

/// The first line of the message of the commit of a build.
fn subject_of(project: &Project, commit: &str) -> Result<String, Failure> {
    let none = || format!("git has no commit {commit} of a build");
    let id = CommitId::parse(commit).ok_or_else(none)?;
    let commit = reading(|| project.commit(&id))?.ok_or_else(none)?;
    Ok(subject_and_body(&commit.message).0)
}

/// A video of the page of its build.
fn built_video(TabVideo { id, title, link, chapters, seconds, .. }: TabVideo) -> BuiltVideo {
    BuiltVideo { video: id, title, link, chapters: chapters.len(), seconds }
}

pub async fn build(
    _: WebApp,
    view: View,
    _: Request,
    path: BuildPath,
    (): (),
) -> Result<BuildProps, Reply> {
    build_page(&view, &path, 0, None).await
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
/// The most warnings that the page of a build shows with no groups.
const FEW_WARNINGS: usize = 5;

/// The page at `cursor` of the group `group` of the warnings `all`.
fn shown_warnings(
    all: &[Finding],
    group: usize,
    cursor: Option<&str>,
) -> Result<ShownWarnings, String> {
    let groups = if all.len() > FEW_WARNINGS { summary_of(all) } else { Vec::new() };
    let of = groups.get(group);
    if of.is_none() && group > 0 {
        return Err(format!("the build has no group {group} of warnings"));
    }
    let of_group =
        |one: &&Finding| of.is_none_or(|of| one.video == of.video && one.rule == of.rule);
    let kept: Vec<_> = all.iter().filter(of_group).cloned().collect();
    let page = page(cursor, WARNINGS_OF_PAGE, kept.len(), |range| kept[range].to_vec())?;
    Ok(ShownWarnings { groups, group, page })
}

/// The newest build of the newest commit of the draft of `build`, or else of its own commit, when it is not `build`.
/// `all` are the builds of its commit.
async fn newer(
    server: &Server,
    project: &Project,
    build: &Build,
    all: &[Build],
) -> Result<Option<NewestBuild>, Failure> {
    let head = project.refs.branch(&build.branch).filter(|_| build.branch != "main");
    let of_head = match head {
        Some(head) if head.as_str() != build.commit => {
            server.builds_of(&project.id, head.as_str()).await?
        }
        _ => Vec::new(),
    };
    let found = newest(&of_head).or_else(|| newest(all)).filter(|found| found.id != build.id);
    let newest = found.map(|Build { commit, n, state, .. }| -> Result<_, Failure> {
        let subject = subject_of(project, commit)?;
        Ok(NewestBuild { commit: commit.clone(), n: *n, state: *state, subject })
    });
    newest.transpose()
}

/// One build: its state, its errors, the page at `cursor` of the group `group` of its warnings, and its videos. The page
/// asks for its log (`build_log.rs`).
pub async fn build_page(
    view: &View,
    path: &BuildPath,
    group: usize,
    cursor: Option<&str>,
) -> Result<BuildProps, Reply> {
    let (server, commit) = (&view.server, &path.commit);
    let (project, build) = at(view, path).await?;
    let paused = match build.state {
        BuildState::Queued => queue::paused(server).await?,
        _ => None,
    };
    let versions = project.versions()?;
    let all = server.builds_of(&project.id, commit).await?;
    let result = server.result(&build).await?;
    let passed = server.passed(Some(&build)).await?;
    let warnings = result.as_ref().map_or(&[][..], |result| &result.warnings);
    let warnings = shown_warnings(warnings, group, cursor)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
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
    let errors = errors(result.as_ref()).to_vec();
    let videos = match (&passed, result.and_then(|result| result.end.said())) {
        (Some(passed), Some(said)) => {
            let TabVideos { videos, .. } = server.tab_videos(&project.address, passed, &said)?;
            videos.into_iter().map(built_video).collect()
        }
        _ => Vec::new(),
    };
    // With code mode off, the way up is the draft.
    let reviewed = passed.is_some() && view.person.code_mode;
    let draft = draft_of(&project, &build.branch)
        .filter(|draft| reviewed && matches!(draft.state, DraftState::Open));
    Ok(BuildProps {
        bar: TopBarData { draft, ..view.bar_in_level(&project, level) },
        head: head(&[&title, &project.name]),
        name,
        subject: subject_of(&project, commit)?,
        attempts: View::rows_of(&project, &all, &versions),
        newest: newer(server, &project, &build, &all).await?,
        info: passed.as_ref().map(|passed| info(&passed.site)),
        warnings,
        paused,
        retryable: project.archived.is_none()
            && newest(&all).is_none_or(|build| !build.is_active()),
        build: BuildDetail {
            build: row,
            errors,
            stopped_by: build.stopped_by,
            log: BUILD_LOG.href(path),
            raw_log: RAW_BUILD_LOG.href(path),
            videos,
        },
    })
}
