//! The lists of the runs, and the page of a run. A run of a build and a run of a download have the same row and the same page.

use std::collections::HashMap;

use aula_cloud_contract::{
    COMMIT, CommitPath, OrgPath, PROJECT_RUNS, ProjectPath, ProjectRunsProps, QueuedRun,
    RAW_RUN_LOG, RUN_LOG, RunDetail, RunPath, RunProps, RunQueue, RunRow, RunsProps, SearchQuery,
    ShownWarnings, TaskKind, TopBarLevel,
};
use aula_cloud_store::activity::platform;
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use aula_cloud_store::runs::RunId;
use aula_contract::Finding;
use aula_inertia::{Reply, Request, failure};
use axum::http::StatusCode;
use chrono::Utc;

use super::WebApp;
use super::downloads::download_href;
use super::view::{View, missing, page_head, path_of};
use crate::builds::{errors, summary_of};
use crate::paging::page;
use crate::runs::ListedRun;
use crate::search::words_of;

/// The runs of all the projects of the organization.
pub async fn runs(
    _: WebApp,
    view: View,
    _: Request,
    _: OrgPath,
    query: SearchQuery,
) -> Result<RunsProps, Reply> {
    runs_page(&view, &query, None).await
}

/// The page at `cursor` of the runs of all the projects of the organization. The runs of the other organizations are in the
/// same queue, and the page does not show them: it counts them only in `running`. `query` keeps some of the runs that ended: the
/// browser searches the queue, which it has in full.
pub async fn runs_page(
    view: &View,
    query: &SearchQuery,
    cursor: Option<&str>,
) -> Result<RunsProps, Reply> {
    let (server, org) = (&view.server, &view.member.org.id);
    let mut queue = server.queue().await?;
    let of_org = server.store.projects(org).await?;
    queue.retain(|run| of_org.iter().any(|project| project.id == run.project));
    let page = server.ended_runs(org, None, &words_of(query.q.as_deref()), cursor).await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let mut projects = HashMap::new();
    for project in server.readable_projects(&view.member.reader()).await? {
        if queue.iter().chain(&page.items).any(|run| run.project == project.id) {
            projects.insert(project.id.clone(), project);
        }
    }
    let row = |run: &ListedRun| Some(row_of(projects.get(&run.project)?, run));
    let shown = queue.iter().map(|run| match row(run) {
        Some(shown) => QueuedRun::Shown { run: Box::new(shown) },
        None => QueuedRun::Hidden {
            state: run.state,
            place: run.place,
            milliseconds: milliseconds_of(run),
        },
    });
    Ok(RunsProps {
        bar: view.bar_of_home(),
        head: page_head(&["Runs"]),
        org: view.org().org,
        org_name: view.member.org.name.clone(),
        open_items: view.open_items().await?,
        queue: queue_with(view, shown.collect()).await?,
        // `row` gives none for a run whose project was archived after the read of the runs.
        runs: page.map(|runs| runs.iter().filter_map(row).collect()),
    })
}

/// The queue with the rows `runs`.
async fn queue_with(view: &View, runs: Vec<QueuedRun>) -> Result<RunQueue, Reply> {
    Ok(RunQueue { running: view.server.running_runs().await?, runs })
}

/// The runs of one project.
pub async fn project_runs(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    query: SearchQuery,
) -> Result<ProjectRunsProps, Reply> {
    project_runs_page(&view, &path, &query, None).await
}

/// The page at `cursor` of the runs of one project. `query` is as in [`runs_page`].
pub async fn project_runs_page(
    view: &View,
    path: &ProjectPath,
    query: &SearchQuery,
    cursor: Option<&str>,
) -> Result<ProjectRunsProps, Reply> {
    let (server, project) = (&view.server, view.project(&path.address).await?);
    let queue = server.queue().await?.into_iter().filter(|run| run.project == project.id);
    let queue = queue.map(|run| QueuedRun::Shown { run: Box::new(row_of(&project, &run)) });
    let page = server
        .ended_runs(&view.member.org.id, Some(&project.id), &words_of(query.q.as_deref()), cursor)
        .await?;
    let page = page.map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    Ok(ProjectRunsProps {
        bar: view.bar_of_project(&project),
        head: page_head(&["Runs", &project.name]),
        project: view.head_of(&project).await?,
        queue: queue_with(view, queue.collect()).await?,
        runs: page.map(|runs| rows_of(&project, &runs)),
    })
}

/// The rows of `runs`, which are of `project`.
pub fn rows_of(project: &Project, runs: &[ListedRun]) -> Vec<RunRow> {
    runs.iter().map(|run| row_of(project, run)).collect()
}

/// The page of the build or of the download of `run`: its commit, or its row in the tab Downloads.
pub fn task_href(project: &Project, run: &ListedRun) -> String {
    if run.file.is_some() {
        return download_href(project, run.task);
    }
    let ProjectPath { org, address } = path_of(project);
    COMMIT.href(&CommitPath { org, address, commit: run.commit.clone() }, &())
}

fn row_of(project: &Project, run: &ListedRun) -> RunRow {
    let Project { org, address, name, .. } = project;
    let (kind, detail) = match &run.file {
        Some(file) => (TaskKind::Download, file),
        None => (TaskKind::Build, &run.subject),
    };
    RunRow {
        org: org.to_string(),
        run: run.id.key(),
        address: address.to_string(),
        project_name: name.clone(),
        kind,
        id: run.task.key(),
        detail: detail.clone(),
        href: task_href(project, run),
        branch: run.branch.clone(),
        state: run.state,
        place: run.place,
        percent: run.percent,
        step: run.step.clone(),
        error: run.why.clone(),
        warning_count: run.warnings,
        person: run.person.clone(),
        platform: platform(&run.platform),
        milliseconds: milliseconds_of(run),
        created_at: iso(run.created_at),
        ended_at: run.ended_at.map(iso),
    }
}

/// How long a run took, or runs or waits until now.
fn milliseconds_of(run: &ListedRun) -> Option<i64> {
    let waits = run.place.is_some().then_some(run.created_at);
    let start = run.started_at.or(waits)?;
    let end = run.ended_at.unwrap_or_else(Utc::now);
    Some((end - start).num_milliseconds())
}

pub async fn run(
    _: WebApp,
    view: View,
    _: Request,
    path: RunPath,
    (): (),
) -> Result<RunProps, Reply> {
    run_page(&view, &path, 0, None).await
}

/// The project and the run at `path`, for a person who can open its page.
pub async fn at(view: &View, path: &RunPath) -> Result<(Project, ListedRun), Reply> {
    let project = view.project(&path.address).await?;
    let run = view.server.listed_run(&project.id, RunId::of(path.run)).await?;
    Ok((project, run.ok_or_else(|| missing("no run at this link"))?))
}

/// The most warnings that the page of a run shows at a time.
const WARNINGS_OF_PAGE: usize = 10;

/// The page at `cursor` of the group `group` of the warnings `all`.
fn shown_warnings(
    all: &[Finding],
    group: usize,
    cursor: Option<&str>,
) -> Result<ShownWarnings, String> {
    let groups = summary_of(all);
    let of = groups.get(group);
    if of.is_none() && group > 0 {
        return Err(format!("the run has no group {group} of warnings"));
    }
    let of_group =
        |one: &&Finding| of.is_none_or(|of| one.video == of.video && one.rule == of.rule);
    let kept: Vec<_> = all.iter().filter(of_group).cloned().collect();
    let page = page(cursor, WARNINGS_OF_PAGE, kept.len(), |range| kept[range].to_vec())?;
    Ok(ShownWarnings { groups, group, page })
}

/// One run: its state, its errors, and the page at `cursor` of the group `group` of its warnings. The page asks for its log
/// (`run_log.rs`).
pub async fn run_page(
    view: &View,
    path: &RunPath,
    group: usize,
    cursor: Option<&str>,
) -> Result<RunProps, Reply> {
    let server = &view.server;
    let (project, run) = at(view, path).await?;
    let report = server.report(run.report.as_deref()).await?;
    let warnings = report.as_ref().map_or(&[][..], |report| &report.warnings);
    let warnings = shown_warnings(warnings, group, cursor)
        .map_err(|why| failure(StatusCode::BAD_REQUEST, why))?;
    let level = TopBarLevel {
        title: "Runs".to_owned(),
        href: PROJECT_RUNS.href(&path_of(&project), &SearchQuery::default()),
    };
    Ok(RunProps {
        bar: view.bar_in_level(&project, level),
        head: page_head(&[&format!("Run {}", run.id), &project.name]),
        warnings,
        retryable: server.retryable(&project, run.id).await?,
        run: RunDetail {
            row: row_of(&project, &run),
            errors: errors(report.as_ref()).to_vec(),
            stopped_by: run.stopped_by,
            log: RUN_LOG.href(path),
            raw_log: RAW_RUN_LOG.href(path),
        },
        commit: run.commit,
    })
}
