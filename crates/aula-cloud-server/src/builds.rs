//! The queue of the builds: it writes the rows of `builds` and runs each build.
//! `docs/adr/39-cloud-build-states.md` has the states.
//!
//! `follow` gives a new commit its first build. `retry` gives a commit its next one.
//!
//! The rows are the state, and each change of a state says from which state it goes: a late change
//! does nothing. The result file is written before the row ends, one time. A server that stops leaves
//! rows that are not ended: the next start ends them, and a person retries.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{State, text};
use aula_cloud_contract::{Page, WarningCount};
use aula_contract::Finding;
use aula_git_server::{CommitId, Version};
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, watch};
use tokio::time::{sleep, timeout};

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::comments::close_fixed;
use crate::levels::Reader;
use crate::log::Log;
use crate::making::make;
use crate::pages::view::{Project, reading};
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{Closed, ProjectId, ProjectRow, Unarchived};
use crate::records::{Build, BuildId, current, newest};
use crate::server::Server;
use crate::steps::{QUEUE, Steps};
use crate::stored::{BuildResult, End};
use crate::strangers::make_keys;

/// The time between two looks at the queue.
const LOOK: Duration = Duration::from_secs(2);
/// The most time that a build waits for a slot of `buildsAtOnce`.
const QUEUED: Duration = Duration::from_secs(60 * 60);
/// The most time of the site and its audio.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// What starts a build. The activity says it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Cause {
    /// A push or a publish: a branch has a new commit.
    Moved,
    /// A person or an agent asks for the build.
    Retried,
}

/// Why Retry makes no build.
#[derive(Debug)]
pub enum Refused {
    /// The caller read an old list of the builds.
    Old(String),
    /// The commit is of `main`, and the build of its draft must come first.
    Draft(String),
}

impl Refused {
    /// The text for the agent.
    pub fn why(self) -> String {
        let (Self::Old(why) | Self::Draft(why)) = self;
        why
    }
}

/// A build to run.
pub struct Order {
    pub project: ProjectId,
    pub branch: String,
    pub commit: CommitId,
    /// 1 for the first build of the commit, then one more for each retry.
    pub n: i64,
}

impl Order {
    /// The id of the build.
    pub fn id(&self) -> BuildId {
        BuildId::of(&self.project, self.commit.as_str(), self.n)
    }
}

/// Does what follows a push or a publish for the head of `branch`, when the head has no build. For a draft: its
/// name and the start of its build. For `main`: the copy of the build of the draft, the closed comments and the
/// keys of the videos. It gives whether it did it, or why it cannot. It does not wait for the build.
///
/// All its rows and the row of the activity are in one transaction with the row of the build. So a head with a
/// build has all of them, and a head with no build has none: a second call, also at the same time, does nothing.
pub async fn follow(
    server: &Arc<Server>,
    project: &Unarchived<Project>,
    branch: &str,
    by: Actor<'_>,
    cause: Cause,
) -> Result<Result<bool, String>, Failure> {
    let head = project.refs.branch(branch).ok_or_else(|| format!("there is no branch {branch}"))?;
    if !server.builds_of(&project.id, head.as_str()).await?.is_empty() {
        return Ok(Ok(false));
    }
    if branch == "main" {
        let versions = project.versions()?;
        let version = versions.first().ok_or("main has a commit and no version")?;
        return copy_to_main(server, &project.id, version, by, cause).await;
    }
    let named = server.draft_names(&project.id).await?.contains_key(branch);
    let name = if named { None } else { Some(first_name(project, branch)?) };
    let order = Order {
        project: project.id.clone(),
        branch: branch.to_owned(),
        commit: head.clone(),
        n: 1,
    };
    Ok(Ok(start(server, order, by, cause, name.as_deref()).await?))
}

/// The name of a new draft: the subject of its first new commit, which is the oldest commit on its first parents
/// that no other branch has.
fn first_name(project: &Project, draft: &str) -> Result<String, Failure> {
    let first = reading(|| project.first_new(draft))?;
    let subject = first.as_ref().and_then(|first| first.message.lines().next());
    let name = subject.map(str::trim).filter(|name| !name.is_empty());
    Ok(name.unwrap_or(draft).to_owned())
}

/// The build `<address>@<commit>/<n>` that an agent names, with its project, or why there is none for `reader`.
pub async fn known(
    server: &Server,
    name: &str,
    reader: Reader,
) -> Result<Result<(ProjectRow, Build), String>, Failure> {
    let none = || Ok(Err(format!("there is no build {name}")));
    let Some((address, commit, n)) = parts(name) else { return none() };
    let Some(project) = server.readable(address, reader).await? else {
        return Ok(Err(Closed::Missing.why(address)));
    };
    let Some(build) = server.build_at(address, commit, n).await? else { return none() };
    Ok(Ok((project, build)))
}

/// The address, the commit and the number of the name of a build.
pub fn parts(name: &str) -> Option<(&str, &str, i64)> {
    let (address, rest) = name.split_once('@')?;
    let (commit, n) = rest.split_once('/')?;
    Some((address, commit, n.parse().ok()?))
}

/// The page at `cursor` of the warnings that have this video and this rule: `None` keeps each one.
pub fn warnings(
    warnings: &[Finding],
    video: Option<&str>,
    rule: Option<&str>,
    cursor: Option<&str>,
    size: usize,
) -> Result<Page<Finding>, String> {
    let kept = warnings.iter().filter(|one| {
        (video.is_none() || one.video.as_deref() == video)
            && (rule.is_none() || one.rule.as_deref() == rule)
    });
    page(cursor, size, kept.clone().count(), |range| {
        kept.skip(range.start).take(range.len()).cloned().collect()
    })
}

/// How many warnings have each video and rule, most first.
pub fn summary_of(warnings: &[Finding]) -> Vec<WarningCount> {
    let mut counts = BTreeMap::new();
    for Finding { video, rule, .. } in warnings {
        *counts.entry((video, rule)).or_default() += 1;
    }
    let mut summary: Vec<_> = counts
        .into_iter()
        .map(|((video, rule), count)| WarningCount {
            video: video.clone(),
            rule: rule.clone(),
            count,
        })
        .collect();
    summary.sort_by_key(|one| Reverse(one.count));
    summary
}

/// Why the ended build `build` with the result `result` has no site ([`End::errors`]). A build with no result has the
/// text of its row.
pub fn errors(build: &Build, result: Option<&BuildResult>) -> Vec<Finding> {
    result.map_or_else(
        || build.error.iter().map(Finding::text).collect(),
        |result| result.end.errors().to_vec(),
    )
}

/// Starts the next build of the commit `commit` of a project, when its newest build is ended, or the first one of
/// the head of a branch: the id of the new build, or why there is none. `by` retries, and the build counts for the
/// hour of the person.
pub async fn retry(
    server: &Arc<Server>,
    project: &Unarchived<Project>,
    commit: &str,
    by: Actor<'_>,
) -> Result<Result<BuildId, Refused>, Failure> {
    let address = &project.address;
    let old = || {
        let why = "has a newer build: call list, and retry its newest build";
        Ok(Err(Refused::Old(format!("{address}@{commit} {why}"))))
    };
    let builds = server.builds_of(&project.id, commit).await?;
    let Some(newest) = newest(&builds) else {
        let Some(branch) = project.branch_at(commit) else {
            return Ok(Err(Refused::Old(format!(
                "{address}@{commit} has no build, and only the newest commit of a draft or of main gets one"
            ))));
        };
        return match follow(server, project, branch, by, Cause::Retried).await? {
            Ok(true) => Ok(Ok(BuildId::of(&project.id, commit, 1))),
            Ok(false) => old(),
            Err(why) => Ok(Err(Refused::Draft(why))),
        };
    };
    if newest.is_active() {
        return Ok(Err(Refused::Old(format!(
            "{address}@{commit} has a build that is not ended (build {} is {}): retry it when it ends",
            newest.n,
            serde_json::to_value(newest.state)?.as_str().unwrap_or_default(),
        ))));
    }
    let order = Order {
        project: project.id.clone(),
        commit: CommitId::parse(commit).ok_or("a build has a wrong commit")?,
        branch: newest.branch.clone(),
        n: newest.n + 1,
    };
    let next = order.id();
    if start(server, order, by, Cause::Retried, None).await? { Ok(Ok(next)) } else { old() }
}

/// Gives the commit of `main` of `version` the build of the draft that it published: the two commits have the same
/// tree. The same transaction closes the comments that the draft fixes, and makes the keys of the videos.
async fn copy_to_main(
    server: &Server,
    project: &ProjectId,
    version: &Version,
    by: Actor<'_>,
    cause: Cause,
) -> Result<Result<bool, String>, Failure> {
    let Version { source, commit: main, draft, .. } = version;
    let builds = server.builds_of(project, source.as_str()).await?;
    let Some(build) = current(&builds) else {
        let name = server.branch_name(project, draft).await?;
        return Ok(Err(format!(
            "version {} needs the build of its draft \"{name}\", and no build of the draft is there: retry the build of the draft first",
            version.number,
        )));
    };
    let result = server.result(build)?;
    let result = result.ok_or_else(|| format!("the build {} has no result", build.id.key()))?;
    let id =
        Order { project: project.clone(), branch: "main".to_owned(), commit: main.clone(), n: 1 }
            .id();
    let result = BuildResult { steps: Vec::new(), ..result };
    // A call that wrote no row can have kept the result of an older build of the draft.
    let result = reading(|| server.files.keep_result(&id, result))?;
    let End::Passed { site, .. } = &result.end else {
        return Err(format!("the result of {} did not pass", id.key()).into());
    };
    let warnings = i64::try_from(result.warnings.len())?;
    let (main, platform) = (main.as_str(), by.column());
    let mut change = server.database.begin().await?;
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, site, warnings, pushed_by, platform, created_at, ended_at)
           SELECT ?1, ?2, 'main', ?3, 1, 'passed', ?4, ?5, ?6, ?7, now.at, now.at
           FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS at) AS now
           WHERE TRUE ON CONFLICT DO NOTHING"#,
        id,
        project,
        main,
        site,
        warnings,
        by.person,
        platform,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(Ok(false));
    }
    let action = match cause {
        Cause::Moved => Action::DraftPublished(Draft::of(&mut *change, project, draft).await?),
        Cause::Retried => Action::BuildRetried(Draft::of(&mut *change, project, "main").await?),
    };
    record(&mut change, by, &action).await?;
    close_fixed(&mut change, project, draft, main).await?;
    make_keys(&mut change, project, &result.end).await?;
    change.commit().await?;
    Ok(Ok(true))
}

/// The build `id` when it is ended.
pub async fn ended(server: &Server, id: &BuildId) -> Result<Build, Failure> {
    loop {
        let mut change = pin!(server.ended.notified());
        change.as_mut().enable();
        let build = server.build(id).await?;
        let build = build.ok_or_else(|| format!("there is no build {}", id.key()))?;
        if !build.is_active() {
            return Ok(build);
        }
        change.await;
    }
}

/// Inserts the build `accepted` and runs it, when it is the next build of its commit and each other
/// one is ended. Gives whether it did. A new draft gets the name `name` with it.
async fn start(
    server: &Arc<Server>,
    order: Order,
    by: Actor<'_>,
    cause: Cause,
    name: Option<&str>,
) -> Result<bool, Failure> {
    let id = order.id();
    let (commit, platform) = (order.commit.as_str(), by.column());
    let mut change = server.database.begin().await?;
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, platform, created_at)
           SELECT ?1, ?2, ?3, ?4, ?5, 'accepted', ?6, ?7, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE ?5 = 1 + (SELECT COALESCE(MAX(n), 0) FROM builds
               WHERE project = ?2 AND "commit" = ?4)
             AND NOT EXISTS (SELECT 1 FROM builds WHERE project = ?2 AND "commit" = ?4
               AND state IN ('accepted', 'queued', 'running'))
           ON CONFLICT DO NOTHING"#,
        id,
        order.project,
        order.branch,
        commit,
        order.n,
        by.person,
        platform,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(false);
    }
    if let Some(name) = name {
        sqlx::query!(
            "INSERT INTO drafts (project, branch, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
            order.project,
            order.branch,
            name,
        )
        .execute(&mut *change)
        .await?;
    }
    let draft = Draft::of(&mut *change, &order.project, &order.branch).await?;
    let action = match cause {
        Cause::Retried => Action::BuildRetried(draft),
        Cause::Moved if name.is_some() => Action::DraftCreated(draft),
        Cause::Moved => Action::DraftPushed(draft),
    };
    record(&mut change, by, &action).await?;
    change.commit().await?;
    tokio::spawn(run(server.clone(), order, by.person.clone()));
    Ok(true)
}

/// Ends the builds that ran when the server stopped, and stops each build that passed and whose files
/// are gone (a lost volume `builds`). Call it before the server takes a push.
pub async fn stop_unfinished(server: &Server) -> Result<(), Failure> {
    let ids = sqlx::query_scalar!(
        r#"SELECT id AS "id: BuildId" FROM builds WHERE state IN ('accepted', 'queued', 'running')"#
    )
    .fetch_all(&server.database)
    .await?;
    for id in ids {
        let why = "the build stopped before it ended: the server stopped (for example in a deploy). Retry the build.";
        let steps = Steps::new(Log::open(&server.files, &id)?);
        end(server, &id, stopped(why), Vec::new(), steps).await?;
    }
    let passed = sqlx::query!(
        r#"SELECT id AS "id: BuildId", site AS "site!" FROM builds WHERE state = 'passed'"#
    )
    .fetch_all(&server.database)
    .await?;
    for build in passed {
        if server.files.has_build(&build.id, &build.site) {
            continue;
        }
        sqlx::query!(
            "UPDATE builds SET state = 'stopped', site = NULL, error = 'the files of this build are gone'
             WHERE id = ? AND state = 'passed'",
            build.id,
        )
        .execute(&server.database)
        .await?;
    }
    Ok(())
}

/// Runs an accepted build to its end.
async fn run(server: Arc<Server>, order: Order, person: PersonId) {
    let id = order.id();
    let log = match Log::open(&server.files, &id) {
        Ok(log) => log,
        Err(error) => Log::lost(&id, &error),
    };
    let mut steps = Steps::new(log);
    steps.next(QUEUE);
    let mut warnings = Vec::new();
    // The slot is free after the row ended.
    let (ended, _slot) = match slot(&server, &order, &person, &mut steps.log).await {
        Ok(Ok(slot)) => (work(&server, &order, &mut steps, &mut warnings).await, Some(slot)),
        Ok(Err(refused)) => (refused, None),
        Err(error) => (stopped(format!("the build stopped: {error}")), None),
    };
    if let Err(error) = end(&server, &id, ended, warnings, steps).await {
        eprintln!("aula-cloud error: the build {} has no end: {error}", id.key());
    }
}

/// `accepted` → `queued` → `running`: the slot of the build, or why it does not run.
async fn slot(
    server: &Server,
    order: &Order,
    person: &PersonId,
    log: &mut Log,
) -> Result<Result<OwnedSemaphorePermit, End>, Failure> {
    let id = order.id();
    let most = server.settings.limits.builds_per_person_per_hour.get();
    let queued = sqlx::query!(
        "UPDATE builds SET state = 'queued', queued_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1 AND state = 'accepted' AND ?3 > (SELECT COUNT(*) FROM builds
           WHERE pushed_by = ?2 AND queued_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour'))",
        id,
        person,
        most,
    )
    .execute(&server.database)
    .await?;
    if queued.rows_affected() == 0 {
        let after = sqlx::query_scalar!(
            r#"SELECT strftime('%H:%M', MIN(queued_at), '+1 hour') AS "after: String" FROM builds
               WHERE pushed_by = ? AND queued_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')"#,
            person,
        )
        .fetch_one(&server.database)
        .await?;
        let builds = if most == 1 { "build" } else { "builds" };
        let errors = format!(
            "Build limit reached: {most} {builds} in one hour (buildsPerPersonPerHour) for {}.\n\
             The build did not start. Retry it after {} UTC.",
            server.email_of(person).await?,
            after.unwrap_or_default(),
        );
        return Ok(Err(End::Refused { errors: vec![Finding::text(errors)] }));
    }
    // First in, first out.
    let mut turn = pin!(timeout(QUEUED, server.slots.clone().acquire_owned()));
    let mut said = None;
    let slot = loop {
        tokio::select! {
            biased;
            slot = &mut turn => break slot,
            build = server.build(&id) => {
                let before = build?.and_then(|build| build.place).map_or(0, |place| place - 1);
                if said != Some(before) {
                    let running = server.settings.limits.builds_at_once;
                    log.line(&format!(
                        "waits for a free place (buildsAtOnce: {running}). Builds before this one: {before}"
                    ));
                    said = Some(before);
                }
            }
        }
        tokio::select! {
            biased;
            slot = &mut turn => break slot,
            () = sleep(LOOK) => {}
        }
    };
    let Ok(slot) = slot else {
        return Ok(Err(stopped(
            "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.",
        )));
    };
    let slot = slot?;
    log.line("the build has a place to run");
    sqlx::query!(
        "UPDATE builds SET state = 'running', started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND state = 'queued'",
        id,
    )
    .execute(&server.database)
    .await?;
    Ok(Ok(slot))
}

/// Makes the site and the audio of a running build. The row shows each step.
async fn work(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> End {
    let id = order.id();
    let (step, mut now) = watch::channel("");
    steps.show(step);
    let shown = async {
        while now.changed().await.is_ok() {
            let step = *now.borrow_and_update();
            let update = sqlx::query!(
                "UPDATE builds SET step = ? WHERE id = ? AND state = 'running'",
                step,
                id,
            );
            if let Err(error) = update.execute(&server.database).await {
                eprintln!("aula-cloud error: the step {step} of {}: {error}", id.key());
            }
        }
    };
    let made = async {
        let made = timeout(RUNNING, make(server, order, steps, warnings)).await;
        steps.hide();
        made
    };
    match tokio::join!(made, shown).0 {
        Ok(Ok(passed)) => passed,
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            match failure.state {
                State::Failed => End::Failed { errors: failure.errors },
                State::Stopped => End::Stopped { errors: failure.errors },
            }
        }
        Err(_) => stopped("the build stopped: it ran for more than 60 minutes. Retry the build."),
    }
}

/// Ends the build `id`: the result file, the errors in its log, then the row. A result that is already there is the
/// end.
async fn end(
    server: &Server,
    id: &BuildId,
    end: End,
    warnings: Vec<Finding>,
    mut steps: Steps,
) -> Result<(), Failure> {
    steps.close();
    let Steps { mut log, printed, times, .. } = steps;
    let result = BuildResult { end, warnings, steps: times };
    let result = server.files.keep_result(id, result)?;
    let errors = result.end.errors();
    // The log is complete before the row says that the build ended.
    if !printed {
        if matches!(result.end, End::Failed { .. }) {
            log.failed();
        }
        log.errors(&text(errors));
    }
    let (state, site) = match &result.end {
        End::Passed { site, .. } => ("passed", Some(site)),
        End::Failed { .. } => ("failed", None),
        End::Refused { .. } => ("refused", None),
        End::Stopped { .. } => ("stopped", None),
    };
    let error = errors.first().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let warnings = i64::try_from(result.warnings.len())?;
    sqlx::query!(
        "UPDATE builds SET state = ?1, site = ?2, error = ?3, warnings = ?5,
           step = CASE ?1 WHEN 'passed' THEN NULL ELSE step END,
           ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?4 AND state IN ('accepted', 'queued', 'running')",
        state,
        site,
        error,
        id,
        warnings,
    )
    .execute(&server.database)
    .await?;
    server.ended.notify_waiters();
    let log = json!({
        "message": "aula-cloud build ended",
        "build": id.key(),
        "result": state,
        "errors": errors,
        "steps": result.steps,
    });
    println!("{log}");
    Ok(())
}

fn stopped(why: impl Into<String>) -> End {
    End::Stopped { errors: vec![Finding::text(why)] }
}

#[cfg(test)]
mod tests;
