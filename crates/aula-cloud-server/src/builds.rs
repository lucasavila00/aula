//! The queue of the builds: it writes the rows of `builds` and runs each build.
//! `docs/adr/39-cloud-build-states.md` has the states.
//!
//! The rows are the state, and each change of a state says from which state it goes: a late change
//! does nothing. The result file is written before the row ends, one time. A server that stops leaves
//! rows that are not ended: the next start ends them, and a person retries.

use std::fmt::Display;
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::State;
use aula_cloud_contract::{Page, Warning};
use aula_contract::Finding;
use aula_git_server::CommitId;
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, watch};
use tokio::time::timeout;

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::comments::close_fixed;
use crate::making::make;
use crate::pages::view::reading;
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{ProjectId, ProjectRow};
use crate::records::{Build, BuildId, current, newest};
use crate::server::Server;
use crate::steps::Steps;
use crate::stored::{BuildResult, End};
use crate::strangers::make_keys;

/// The most time that a build waits for a slot of `buildsAtOnce`.
const QUEUED: Duration = Duration::from_secs(60 * 60);
/// The most time of the site and its audio.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// A push that moved a draft.
pub struct Pushed {
    pub project: ProjectId,
    /// The draft, with no `refs/heads/`.
    pub branch: String,
    pub commit: CommitId,
    /// The person who pushed.
    pub person: PersonId,
    /// Whether it is the first push of the draft.
    pub first: bool,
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

/// Starts the first build of the commit of a push. It does not wait for the build. A second call for
/// the same commit does nothing.
pub async fn accept(server: &Arc<Server>, pushed: Pushed) -> Result<(), Failure> {
    let Pushed { project, branch, commit, person, first } = pushed;
    let draft = Draft::of(&server.database, &project, &branch).await?;
    // The tool `remote` gave the token of the push.
    let action = if first { Action::DraftCreated(draft) } else { Action::DraftPushed(draft) };
    start(server, Order { project, branch, commit, n: 1 }, Actor::agent(&person), &action).await?;
    Ok(())
}

/// The build `<address>@<commit>/<n>` that an agent names, with its project, or why there is none for it.
pub async fn known(
    server: &Server,
    name: &str,
) -> Result<Result<(ProjectRow, Build), String>, Failure> {
    let none = || Ok(Err(format!("there is no build {name}")));
    let Some((address, commit, n)) = parts(name) else { return none() };
    let Some(project) = server.project_at(address).await? else { return none() };
    let build = server.build(&BuildId::of(&project.id, commit, n)).await?;
    let Some(build) = build else { return none() };
    if project.archived {
        return Ok(Err(format!("the project {address} is archived")));
    }
    Ok(Ok((project, build)))
}

/// The address, the commit and the number of the name of a build.
fn parts(name: &str) -> Option<(&str, &str, i64)> {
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
) -> Result<Page<Warning>, String> {
    let has = |value: &Option<String>, wanted: Option<&str>| {
        wanted.is_none() || value.as_deref() == wanted
    };
    let kept = warnings.iter().filter(|one| has(&one.video, video) && has(&one.rule, rule));
    page(cursor, size, kept.clone().count(), |range| {
        let shown = kept.skip(range.start).take(range.len());
        shown.cloned().map(warning).collect()
    })
}

fn warning(Finding { video, chapter_number, message, fix, rule }: Finding) -> Warning {
    // A finding with no fix can have an empty text.
    Warning { video, chapter_number, message, fix: fix.filter(|fix| !fix.is_empty()), rule }
}

/// Starts the next build of the commit `commit` of a project, when its newest build is ended: the id of
/// the new build, or why there is none. `by` retries, and the build counts for the hour of the person.
pub async fn retry(
    server: &Arc<Server>,
    project: &ProjectRow,
    commit: &str,
    by: Actor<'_>,
) -> Result<Result<BuildId, String>, Failure> {
    let address = &project.address;
    if project.archived {
        return Ok(Err(format!("the project {address} is archived")));
    }
    let builds = server.builds_of(&project.id, commit).await?;
    let Some(newest) = newest(&builds) else {
        return Ok(Err(format!("{address}@{commit} has no build")));
    };
    if newest.is_active() {
        return Ok(Err(format!(
            "{address}@{commit} has a build that is not ended (build {} is {}): retry it when it ends",
            newest.n,
            serde_json::to_value(newest.state)?.as_str().unwrap_or_default(),
        )));
    }
    let order = Order {
        project: project.id.clone(),
        commit: CommitId::parse(commit).ok_or("a build has a wrong commit")?,
        branch: newest.branch.clone(),
        n: newest.n + 1,
    };
    let next = order.id();
    let draft = Draft::of(&server.database, &order.project, &order.branch).await?;
    if start(server, order, by, &Action::BuildRetried(draft)).await? {
        return Ok(Ok(next));
    }
    Ok(Err(format!("{address}@{commit} has a newer build: call list, and retry its newest build")))
}

/// Gives the commit of `main` that published `source` the build of `source`: the two have the same tree.
/// Nothing when it has a build. `person` published the draft `draft`. The same transaction closes the
/// comments that the draft fixes: a server that stops before it leaves no build, and the next start does all.
pub async fn copy_to_main(
    server: &Server,
    project: &ProjectId,
    source: &CommitId,
    main: &CommitId,
    draft: &str,
    person: &PersonId,
) -> Result<(), Failure> {
    let builds = server.builds_of(project, source.as_str()).await?;
    let build = current(&builds).ok_or_else(|| format!("{source} has no build that passed"))?;
    let result = server.result(build)?;
    let result = result.ok_or_else(|| format!("the build {} has no result", build.id.key()))?;
    let id =
        Order { project: project.clone(), branch: "main".to_owned(), commit: main.clone(), n: 1 }
            .id();
    let result = BuildResult { steps: Vec::new(), ..result };
    let result = reading(|| server.files.keep_result(&id, result))?;
    let main = main.as_str();
    let published = Action::DraftPublished(Draft::of(&server.database, project, draft).await?);
    let mut change = server.database.begin().await?;
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, site, warnings, created_at, queued_at, ended_at)
           SELECT ?1, ?2, 'main', ?3, 1, 'passed', ?4, ?5, now.at, now.at, now.at
           FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS at) AS now
           WHERE TRUE ON CONFLICT DO NOTHING"#,
        id,
        project,
        main,
        build.site,
        build.warnings,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() > 0 {
        record(&mut change, Actor::web(person), &published).await?;
        close_fixed(&mut change, project, draft, main).await?;
        make_keys(&mut change, project, &result.end).await?;
    }
    change.commit().await?;
    Ok(())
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
/// one is ended. Gives whether it did. `action` is what `by` did to start it.
async fn start(
    server: &Arc<Server>,
    order: Order,
    by: Actor<'_>,
    action: &Action,
) -> Result<bool, Failure> {
    let id = order.id();
    let commit = order.commit.as_str();
    let mut change = server.database.begin().await?;
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, pushed_by, created_at)
           SELECT ?1, ?2, ?3, ?4, ?5, 'accepted', ?6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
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
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(false);
    }
    record(&mut change, by, action).await?;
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
        end(server, &id, stopped(why), Vec::new(), Steps::default()).await?;
    }
    let passed = sqlx::query!(
        r#"SELECT id AS "id: BuildId", site AS "site!" FROM builds WHERE state = 'passed' AND site IS NOT NULL"#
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
    let mut steps = Steps::start("wait");
    let mut warnings = Vec::new();
    // The slot is free after the row ended.
    let (ended, _slot) = match slot(&server, &order, &person).await {
        Ok(Ok(slot)) => (work(&server, &order, &mut steps, &mut warnings).await, Some(slot)),
        Ok(Err(refused)) => (refused, None),
        Err(error) => (stopped(format!("the build stopped:\n{error}")), None),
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
             The commit {} was not built. After {}, push a new commit to build it:\n\
             git commit --allow-empty -m \"Build again\" && git push",
            server.email_of(person).await?,
            &order.commit.as_str()[..7],
            after.unwrap_or_default(),
        );
        return Ok(Err(End::Refused { errors }));
    }
    // First in, first out.
    let Ok(slot) = timeout(QUEUED, server.slots.clone().acquire_owned()).await else {
        return Ok(Err(stopped(
            "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.",
        )));
    };
    let slot = slot?;
    sqlx::query!("UPDATE builds SET state = 'running' WHERE id = ? AND state = 'queued'", id)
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
        Ok(Err(failure)) => match failure.state {
            State::Failed => End::Failed { errors: failure.errors },
            State::Stopped => stopped(failure.errors),
        },
        Err(_) => stopped("the build stopped: it ran for more than 60 minutes. Retry the build."),
    }
}

/// Ends the build `id`: the result file, then the row. A result that is already there is the end.
async fn end(
    server: &Server,
    id: &BuildId,
    end: End,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let result = BuildResult { end, warnings, steps: steps.end() };
    let result = server.files.keep_result(id, result)?;
    let (state, site) = match &result.end {
        End::Passed { site, .. } => ("passed", Some(site)),
        End::Failed { .. } => ("failed", None),
        End::Refused { .. } => ("refused", None),
        End::Stopped { .. } => ("stopped", None),
    };
    let error = result.end.errors().map(|errors| errors.lines().next().unwrap_or_default());
    let warnings = i64::try_from(result.warnings.len())?;
    let mut change = server.database.begin().await?;
    let version = sqlx::query_scalar!(
        r#"UPDATE builds SET state = ?1, site = ?2, error = ?3, warnings = ?5,
             step = CASE ?1 WHEN 'passed' THEN NULL ELSE step END,
             ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?4 AND state IN ('accepted', 'queued', 'running')
           RETURNING CASE branch WHEN 'main' THEN project END AS "project?: ProjectId""#,
        state,
        site,
        error,
        id,
        warnings,
    )
    .fetch_optional(&mut *change)
    .await?;
    if let Some(project) = version.flatten() {
        make_keys(&mut change, &project, &result.end).await?;
    }
    change.commit().await?;
    server.ended.notify_waiters();
    let log = json!({
        "message": "aula-cloud build ended",
        "build": id.key(),
        "result": state,
        "error": result.end.errors(),
        "steps": result.steps,
    });
    println!("{log}");
    Ok(())
}

fn stopped(errors: impl Display) -> End {
    End::Stopped { errors: errors.to_string() }
}

#[cfg(test)]
mod tests;
