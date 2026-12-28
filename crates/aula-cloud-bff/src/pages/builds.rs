//! The lists of the builds, and the page of a build.

use std::collections::HashMap;

use aula_cloud_contract::{
    BUILD_LOG, BuildDetail, BuildPath, BuildProps, BuildQueue, BuildsProps, DraftState,
    ListedBuild, NewestBuild, OrgPath, PROJECT_BUILDS, ProjectBuildsProps, ProjectPath,
    QueuedBuild, RAW_BUILD_LOG, ShownWarnings, TopBarData, TopBarLevel,
};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::{Build, newest};
use aula_contract::Finding;
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;

use super::WebApp;
use super::drafts::{draft_of, level_of};
use super::view::{View, info, milliseconds_of, missing, page_head, path_of};
use crate::builds::{errors, summary_of};
use crate::paging::page;
use crate::server::Server;

/// The builds of all the projects of the organization.
pub async fn builds(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    (): (),
) -> Result<BuildsProps, Reply> {
    builds_page(&view, None).await
}

/// The page at `cursor` of the builds of all the projects of the organization. The builds of the other organizations are in the same queue, and the page does
/// not show them: it counts them only in `in_use`.
pub async fn builds_page(view: &View, cursor: Option<&str>) -> Result<BuildsProps, Reply> {
    let (server, org) = (&view.server, &view.member.org.id);
    let mut queue = server.queue().await?;
    let of_org = server.store.projects(org).await?;
    queue.retain(|build| of_org.iter().any(|project| project.id == build.project));
    let page = server.builds(org, None, cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let mut projects = HashMap::new();
    for project in server.readable_projects(&view.member.in_web_app()).await? {
        if !queue.iter().chain(&page.items).any(|build| build.project == project.id) {
            continue;
        }
        projects.insert(project.id.clone(), project);
    }
    let row = |build: &Build| Some(listed(projects.get(&build.project)?, build));
    let places = server.settings.limits.builds_at_once.get();
    let in_use = server.running_runs().await?;
    let mut builds = Vec::new();
    for build in &queue {
        builds.push(match row(build) {
            Some(shown) => QueuedBuild::Shown {
                build: Box::new(shown),
                archived: projects
                    .get(&build.project)
                    .is_some_and(|project| project.archived.is_some()),
            },
            None => QueuedBuild::Hidden {
                state: build.state,
                place: build.place,
                milliseconds: milliseconds_of(build),
            },
        });
    }
    // `row` gives none for a build whose project was archived after the read of the builds.
    let builds_of_page = page.map(|builds| builds.iter().filter_map(row).collect());
    Ok(BuildsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Builds"]),
        org: view.org().org,
        queue: BuildQueue { places, in_use, builds },
        builds: builds_of_page,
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
    let page = view.server.builds(&view.member.org.id, Some(&project.id), cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ProjectBuildsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Builds", &project.name]),
        project: view.head_of(&project).await?,
        builds: page.map(|builds| builds.iter().map(|build| listed(&project, build)).collect()),
    })
}

/// The row of a build of a project, with the subject of its commit.
pub fn listed(project: &Project, build: &Build) -> ListedBuild {
    ListedBuild { build: View::row_of(project, build), subject: build.subject.clone() }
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
    let project = view.project(&path.address).await?;
    let builds = view.server.store.builds_of(&project.id, &path.commit).await?;
    let build = builds.into_iter().find(|build| build.n == path.n);
    Ok((project, build.ok_or_else(|| missing("not found"))?))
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
) -> sqlx::Result<Option<NewestBuild>> {
    let of_head = match server.store.draft(&project.id, &build.branch).await? {
        Some(draft) if draft.head.as_str() != build.commit => {
            server.store.builds_of(&project.id, draft.head.as_str()).await?
        }
        _ => Vec::new(),
    };
    let found = newest(&of_head).or_else(|| newest(all)).filter(|found| found.run != build.run);
    Ok(found.map(|Build { commit, subject, n, state, .. }| {
        let (commit, subject) = (commit.clone(), subject.clone());
        NewestBuild { commit, n: *n, state: *state, subject }
    }))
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
    let all = server.store.builds_of(&project.id, commit).await?;
    let report = server.report(build.report.as_deref()).await?;
    let passed = server.passed(Some(&build)).await?;
    let warnings = report.as_ref().map_or(&[][..], |report| &report.warnings);
    let warnings = shown_warnings(warnings, group, cursor)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let row = View::row_of(&project, &build);
    let name = server.store.branch_name(&project.id, &build.branch).await?;
    let title = match row.version {
        Some(version) => format!("Build of version {version}"),
        None => format!("Build of {name}"),
    };
    // Only code mode has the tab Builds.
    let level = if view.member.person.code_mode {
        let href = PROJECT_BUILDS.href(&path_of(&project), &());
        TopBarLevel { title: "Builds".to_owned(), href }
    } else {
        level_of(&project, &build.branch, &name)
    };
    let errors = errors(report.as_ref()).to_vec();
    let videos =
        passed.as_ref().map(|passed| server.commit_videos(&project, passed, &passed.site.videos));
    // With code mode off, the way up is the draft.
    let reviewed = passed.is_some() && view.member.person.code_mode;
    let draft = draft_of(server, &project, &build.branch).await?;
    let draft = draft.filter(|draft| reviewed && matches!(draft.state, DraftState::Open));
    Ok(BuildProps {
        bar: TopBarData { draft, ..view.bar_in_level(&project, level) },
        head: page_head(&[&title, &project.name]),
        name,
        subject: build.subject.clone(),
        attempts: View::rows_of(&project, &all),
        newest: newer(server, &project, &build, &all).await?,
        info: passed.as_ref().map(|passed| info(&passed.site)),
        warnings,
        new_sentences: build.new_sentences,
        new_characters: build.new_characters,
        retry_run: server.retry_run(&project, &all).await?,
        build: BuildDetail {
            build: row,
            errors,
            stopped_by: build.stopped_by,
            log: BUILD_LOG.href(path),
            raw_log: RAW_BUILD_LOG.href(path),
            videos: videos.unwrap_or_default(),
        },
    })
}
