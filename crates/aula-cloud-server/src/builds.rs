//! The builds of a commit: what makes a row of `builds`. `queue.rs` runs the builds.
//! `docs/adr/39-cloud-build-states.md` has the states.
//!
//! `follow` gives a new commit its first build. `retry` gives a commit its next one. `stop` ends a build, and `restart`
//! does the two.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_contract::{BuildState, Page, WarningCount};
use aula_contract::Finding;
use aula_git_server::{CommitId, Version};
use chrono::TimeDelta;
use sqlx::PgConnection;
use tokio::time::sleep;

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::comments::close_fixed;
use crate::levels::Reader;
use crate::log::{self, Log};
use crate::pages::view::{Project, reading};
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{Closed, ProjectId, ProjectRow, Unarchived};
use crate::queue;
use crate::records::{Build, BuildId, current, newest};
use crate::server::Server;
use crate::steps::{QUEUE, Steps};
use crate::stored::{BuildResult, End};
use crate::strangers::make_keys;

/// The time between two looks at a build that did not end.
const LOOK: Duration = Duration::from_secs(1);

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

/// Why the build with the result `result` has no site ([`End::errors`]). A build that did not end has no error.
pub fn errors(result: Option<&BuildResult>) -> &[Finding] {
    result.map_or(&[], |result| result.end.errors())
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

/// Stops `build`, when it waits or runs.
pub async fn stop(server: &Server, build: &Build, by: Actor<'_>) -> Result<(), Failure> {
    let mut change = server.database.begin().await?;
    if let Some(result) = queue::stop(&mut change, build, by).await? {
        change.commit().await?;
        queue::tell_end(&build.id, &result);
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
    let mut change = server.database.begin().await?;
    let Some(result) = queue::stop(&mut change, build, by).await? else {
        return Ok(Err("this build ended: load its page again".to_owned()));
    };
    let order = Order {
        project: project.id.clone(),
        branch: build.branch.clone(),
        commit: CommitId::parse(&build.commit).ok_or("a build has a wrong commit")?,
        n: build.n + 1,
    };
    let next = order.id();
    let refused = match insert(server, &mut change, order, by, Cause::Retried, None).await? {
        Some(Queued::Waits) => None,
        Some(Queued::Refused(refused)) => refused.end.errors().first().map(ToString::to_string),
        None => return Err(format!("the build {} has a newer one", build.id.key()).into()),
    };
    if let Some(why) = refused {
        return Ok(Err(format!("{why}\nBuild {} continues.", build.n)));
    }
    change.commit().await?;
    queue::tell_end(&build.id, &result);
    server.queue.notify_one();
    Ok(Ok(next))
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
    let result = server.result(build).await?;
    let result = result.ok_or_else(|| format!("the build {} has no result", build.id.key()))?;
    let id =
        Order { project: project.clone(), branch: "main".to_owned(), commit: main.clone(), n: 1 }
            .id();
    let result = BuildResult { steps: Vec::new(), ..result };
    let End::Passed { site, .. } = &result.end else {
        return Err(format!("the result of {} did not pass", build.id.key()).into());
    };
    let warnings = i64::try_from(result.warnings.len())?;
    let (main, platform) = (main.as_str(), by.column());
    let mut change = server.database.begin().await?;
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, site, warnings, result, pushed_by, platform, created_at, ended_at)
           VALUES ($1, $2, 'main', $3, 1, 'passed', $4, $5, $6::TEXT::JSON, $7, $8, now(), now()) ON CONFLICT DO NOTHING"#,
        id.key(),
        project.key(),
        main,
        site,
        warnings,
        serde_json::to_string(&result)?,
        by.person.key(),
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

/// The build `id` when it is ended. When the server stops or the queue is paused, a build that waits comes as it is.
pub async fn ended(server: &Server, id: &BuildId) -> Result<Build, Failure> {
    let stopping = server.stopping.subscribe();
    loop {
        let stops = *stopping.borrow();
        let build = server.build(id).await?;
        let build = build.ok_or_else(|| format!("there is no build {}", id.key()))?;
        let waits = build.state == BuildState::Queued;
        if !build.is_active() || waits && (stops || queue::paused(server).await?.is_some()) {
            return Ok(build);
        }
        sleep(LOOK).await;
    }
}

/// What a new build does.
enum Queued {
    Waits,
    /// The person is over the hourly limit.
    Refused(BuildResult),
}

/// Puts the build in the queue (`insert`). Gives whether the build has its row.
async fn start(
    server: &Server,
    order: Order,
    by: Actor<'_>,
    cause: Cause,
    name: Option<&str>,
) -> Result<bool, Failure> {
    let id = order.id();
    let mut change = server.database.begin().await?;
    let Some(queued) = insert(server, &mut change, order, by, cause, name).await? else {
        return Ok(false);
    };
    change.commit().await?;
    match queued {
        Queued::Refused(refused) => queue::tell_end(&id, &refused),
        Queued::Waits => server.queue.notify_one(),
    }
    Ok(true)
}

/// Writes the row of the build, when it is the next build of its commit and each other one is ended. Over the
/// hourly limit of the person, it ends as refused. `None`: the build has no row. A new draft gets the name
/// `name` with it.
async fn insert(
    server: &Server,
    change: &mut PgConnection,
    order: Order,
    by: Actor<'_>,
    cause: Cause,
    name: Option<&str>,
) -> Result<Option<Queued>, Failure> {
    let id = order.id();
    let (commit, platform) = (order.commit.as_str(), by.column());
    let refused = over_limit(server, change, by.person).await?;
    let state = if refused.is_some() { "refused" } else { "queued" };
    let error = refused.as_ref().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let mut steps = Steps::new(Log::new());
    let news = steps.log.news();
    steps.next(QUEUE);
    let refused =
        refused.map(|error| steps.end(End::Refused { errors: vec![error] }, Vec::new()).0);
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, error, result, pushed_by, platform, created_at, queued_at, ended_at)
           SELECT $1, $2, $3, $4, $5, $6, $7, $8::TEXT::JSON, $9, $10, now(),
             CASE $6 WHEN 'queued' THEN now() END, CASE $6 WHEN 'refused' THEN now() END
           WHERE $5 = 1 + (SELECT COALESCE(MAX(n), 0) FROM builds
               WHERE project = $2 AND "commit" = $4)
             AND NOT EXISTS (SELECT 1 FROM builds WHERE project = $2 AND "commit" = $4
               AND state IN ('queued', 'running'))
           ON CONFLICT DO NOTHING"#,
        id.key(),
        order.project.key(),
        order.branch,
        commit,
        order.n,
        state,
        error,
        refused.as_ref().map(serde_json::to_string).transpose()?,
        by.person.key(),
        platform,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(None);
    }
    if let Some(name) = name {
        sqlx::query!(
            "INSERT INTO drafts (project, branch, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            order.project.key(),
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
    record(change, by, &action).await?;
    log::write(change, &id, news.lines()).await?;
    Ok(Some(refused.map_or(Queued::Waits, Queued::Refused)))
}

/// Why the person `person` can start no build now, if they started `buildsPerPersonPerHour` in this hour. A build that
/// the queue made does not count.
async fn over_limit(
    server: &Server,
    change: &mut PgConnection,
    person: &PersonId,
) -> Result<Option<Finding>, Failure> {
    let most = server.settings.limits.builds_per_person_per_hour.get();
    // Two starts at the same time do not count the same builds. `NO KEY`: a new row that names the person does not wait.
    let email = sqlx::query_scalar!(
        "SELECT email FROM people WHERE id = $1 FOR NO KEY UPDATE",
        person.key(),
    )
    .fetch_one(&mut *change)
    .await?;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "started!", MIN(queued_at) AS oldest
           FROM builds WHERE pushed_by = $1 AND NOT by_queue
             AND queued_at >= now() - interval '1 hour'"#,
        person.key(),
    )
    .fetch_one(change)
    .await?;
    if hour.started < i64::from(most) {
        return Ok(None);
    }
    let after =
        hour.oldest.map(|oldest| (oldest + TimeDelta::hours(1)).format("%H:%M").to_string());
    let builds = if most == 1 { "build" } else { "builds" };
    Ok(Some(Finding::text(format!(
        "Build limit reached: {most} {builds} in one hour (buildsPerPersonPerHour) for {}.\n\
         The build did not start. Retry it after {} UTC.",
        email,
        after.unwrap_or_default(),
    ))))
}

#[cfg(test)]
pub mod tests;
