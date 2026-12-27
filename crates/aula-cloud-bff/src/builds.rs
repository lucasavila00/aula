//! What a person or an agent does with a build: Retry, Stop, Restart and Move to top. Each one only writes rows, and the
//! queue of the git + build server reads them. `docs/adr/39-cloud-build-states.md` has the states.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::time::Duration;

use aula_cloud_contract::{BuildState, Page, WarningCount};
use aula_cloud_s2s_contract::{CommitId, NoBuild};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::log::{self, Log};
use aula_cloud_store::new_build::{Cause, Order, Queued, insert, start, tell_end};
use aula_cloud_store::projects::{Project, Unarchived};
use aula_cloud_store::records::{Build, BuildId, newest};
use aula_cloud_store::stored::BuildResult;
use aula_contract::Finding;
use sqlx::PgConnection;
use tokio::time::sleep;

use crate::answer::Failure;
use crate::levels::Reader;
use crate::paging::page;
use crate::projects::Closed;
use crate::server::Server;

/// The time between two looks at a build that did not end.
const LOOK: Duration = Duration::from_secs(1);

/// The build `<address>@<commit>/<n>` that an agent names, with its project, or why there is none for `reader`.
pub async fn known(
    server: &Server,
    name: &str,
    reader: Reader,
) -> Result<Result<(Project, Build), String>, Failure> {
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

/// Why the build with the result `result` has no site. A build that did not end has no error.
pub fn errors(result: Option<&BuildResult>) -> &[Finding] {
    result.map_or(&[], |result| &result.errors)
}

/// Starts the next build of the commit `commit` of a project, when its newest build is ended, or the first one of
/// the head of a branch: the id of the new build, or why there is none. `by` retries, and the build counts for the
/// hour of the person.
pub async fn retry(
    server: &Server,
    project: &Unarchived<Project>,
    commit: &str,
    by: Actor<'_>,
) -> Result<Result<BuildId, NoBuild>, Failure> {
    let address = &project.address;
    let old = || {
        let why = "has a newer build: call list, and retry its newest build";
        Ok(Err(NoBuild::Old(format!("{address}@{commit} {why}"))))
    };
    let builds = server.store.builds_of(&project.id, commit).await?;
    let Some(newest) = newest(&builds) else {
        return match server.git.build_head(&project.id, commit, by).await? {
            Ok(true) => Ok(Ok(BuildId::of(&project.id, commit, 1))),
            Ok(false) => old(),
            Err(refused) => Ok(Err(refused)),
        };
    };
    if newest.is_active() {
        return Ok(Err(NoBuild::Old(format!(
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
    let most = server.settings.limits.builds_per_person_per_hour;
    let started = start(&server.store, order, &newest.subject, by, Cause::Retried, most).await?;
    if started { Ok(Ok(next)) } else { old() }
}

/// Stops `build`, when it waits or runs.
pub async fn stop(server: &Server, build: &Build, by: Actor<'_>) -> Result<(), Failure> {
    let result = stopped_result();
    let kept = result.keep(&server.store.bucket).await?;
    let mut change = server.store.database.begin().await?;
    if stop_row(&mut change, build, by, &result, &kept).await? {
        change.commit().await?;
        tell_end(&build.id, BuildState::Stopped, &result);
    }
    Ok(())
}

/// Stops `build` of `project`, when it waits or runs, and starts the next one: its id, or why nothing changed. The next one
/// counts for the hour of the person.
pub async fn restart(
    server: &Server,
    project: &Unarchived<Project>,
    build: &Build,
    by: Actor<'_>,
) -> Result<Result<BuildId, String>, Failure> {
    let result = stopped_result();
    let kept = result.keep(&server.store.bucket).await?;
    let mut change = server.store.database.begin().await?;
    if !stop_row(&mut change, build, by, &result, &kept).await? {
        return Ok(Err("this build ended: load its page again".to_owned()));
    }
    let order = Order {
        project: project.id.clone(),
        branch: build.branch.clone(),
        commit: CommitId::parse(&build.commit).ok_or("a build has a wrong commit")?,
        n: build.n + 1,
    };
    let next = order.id();
    let most = server.settings.limits.builds_per_person_per_hour;
    let bucket = &server.store.bucket;
    let queued =
        insert(bucket, &mut change, order, &build.subject, by, Cause::Retried, most).await?;
    let refused = match queued {
        Some(Queued::Waits) => None,
        Some(Queued::Refused(refused)) => refused.errors.first().map(ToString::to_string),
        None => return Err(format!("the build {} has a newer one", build.id.key()).into()),
    };
    if let Some(why) = refused {
        return Ok(Err(format!("{why}\nBuild {} continues.", build.n)));
    }
    change.commit().await?;
    tell_end(&build.id, BuildState::Stopped, &result);
    Ok(Ok(next))
}

/// The result of a build that a person stops.
fn stopped_result() -> BuildResult {
    let why = Finding::text("a person stopped the build");
    BuildResult { errors: vec![why], warnings: Vec::new(), steps: Vec::new() }
}

/// Ends `build`, which `by` stops, when it waits or runs. `result` is its result, with the file `kept`. The first end stays:
/// with an ended build, it writes nothing and gives `false`. The queue sees it, and ends the task of the build.
async fn stop_row(
    change: &mut PgConnection,
    Build { id, project, branch, .. }: &Build,
    by: Actor<'_>,
    result: &BuildResult,
    kept: &str,
) -> Result<bool, Failure> {
    let error = result.errors[0].to_string();
    let stopped = sqlx::query!(
        "UPDATE builds SET state = 'stopped', stopped_by = $1, error = $2, result = $3, ended_at = now()
         WHERE id = $4 AND state IN ('queued', 'running')",
        by.person.key(),
        error,
        kept,
        id.key(),
    );
    if stopped.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(false);
    }
    let mut log = Log::open(&mut *change, id).await?;
    log.errors(&error);
    log::write(change, id, log.news().lines()).await?;
    let draft = Draft::of(&mut *change, project, branch).await?;
    record(change, by, &Action::BuildStopped(draft)).await?;
    Ok(true)
}

/// Puts `build` at the top of the queue, when it waits.
pub async fn move_to_top(server: &Server, build: &Build, by: Actor<'_>) -> Result<(), Failure> {
    let mut change = server.store.database.begin().await?;
    let moved = sqlx::query!(
        "UPDATE builds SET moved_at = now() WHERE id = $1 AND state = 'queued'",
        build.id.key(),
    );
    if moved.execute(&mut *change).await?.rows_affected() == 1 {
        let draft = Draft::of(&mut *change, &build.project, &build.branch).await?;
        record(&mut change, by, &Action::BuildMovedToTop(draft)).await?;
        change.commit().await?;
    }
    Ok(())
}

/// The build `id` when it is ended. When this server stops, a build that did not end comes as it is.
pub async fn ended(server: &Server, id: &BuildId) -> Result<Build, Failure> {
    let stopping = server.stopping.subscribe();
    loop {
        let stops = *stopping.borrow();
        let build = server.store.build(id).await?;
        let build = build.ok_or_else(|| format!("there is no build {}", id.key()))?;
        if stops || !build.is_active() {
            return Ok(build);
        }
        sleep(LOOK).await;
    }
}

#[cfg(test)]
pub mod tests;
