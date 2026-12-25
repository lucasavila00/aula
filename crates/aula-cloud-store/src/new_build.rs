//! A new row of `builds`, and the hourly limit of a person. The queue then finds the row, and each side can write one.
//! `docs/adr/39-cloud-build-states.md` has the states.

use std::num::NonZeroU32;

use aula_contract::Finding;
use aula_git_server::CommitId;
use chrono::TimeDelta;
use serde_json::json;
use sqlx::PgConnection;

use crate::activity::{Action, Actor, Draft, record};
use crate::log::{self, Log, QUEUE};
use crate::people::PersonId;
use crate::projects::ProjectId;
use crate::records::BuildId;
use crate::stored::{BuildResult, End, StepTime};
use crate::{Failure, Store};

/// What starts a build. The activity says it.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Cause {
    /// The first push of a draft.
    Created,
    /// A later push, or a publish: a branch has a new commit.
    Moved,
    /// A person or an agent asks for the build.
    Retried,
}

/// Why a commit gets no new build.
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
    /// Its project.
    pub project: ProjectId,
    /// The branch of its draft, or `main`.
    pub branch: String,
    /// Its commit.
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

/// What a new build does.
pub enum Queued {
    /// The queue starts it.
    Waits,
    /// The person is over the hourly limit.
    Refused(BuildResult),
}

/// Writes the row of the build in its own transaction (`insert`). Gives whether the build has its row. A person starts at
/// most `most` builds in one hour.
pub async fn start(
    store: &Store,
    most: NonZeroU32,
    order: Order,
    subject: &str,
    by: Actor<'_>,
    cause: Cause,
) -> Result<bool, Failure> {
    let id = order.id();
    let mut change = store.database.begin().await?;
    let Some(queued) = insert(&mut change, most, order, subject, by, cause).await? else {
        return Ok(false);
    };
    change.commit().await?;
    if let Queued::Refused(refused) = queued {
        tell_end(&id, &refused);
    }
    Ok(true)
}

/// Writes the row of the build, when it is the next build of its commit and each other one is ended. Over the
/// hourly limit of the person, it ends as refused. `None`: the build has no row. `subject` is the first
/// line of the message of the commit.
pub async fn insert(
    change: &mut PgConnection,
    most: NonZeroU32,
    order: Order,
    subject: &str,
    by: Actor<'_>,
    cause: Cause,
) -> Result<Option<Queued>, Failure> {
    let id = order.id();
    let (commit, platform) = (order.commit.as_str(), by.column());
    let refused = over_limit(change, most, by.person).await?;
    let state = if refused.is_some() { "refused" } else { "queued" };
    let error = refused.as_ref().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let mut log = Log::new();
    log.step(QUEUE);
    let refused = refused.map(|error| {
        log.errors(&error.to_string());
        let steps = vec![StepTime { step: QUEUE.to_owned(), ms: 0.0 }];
        BuildResult { end: End::Refused { errors: vec![error] }, warnings: Vec::new(), steps }
    });
    let inserted = sqlx::query!(
        r#"INSERT INTO builds (id, project, branch, "commit", n, state, error, result, pushed_by, platform, subject, created_at, queued_at, ended_at)
           SELECT $1, $2, $3, $4, $5, $6, $7, $8::TEXT::JSON, $9, $10, $11, now(),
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
        subject,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(None);
    }
    let draft = Draft::of(&mut *change, &order.project, &order.branch).await?;
    let action = match cause {
        Cause::Retried => Action::BuildRetried(draft),
        Cause::Created => Action::DraftCreated(draft),
        Cause::Moved => Action::DraftPushed(draft),
    };
    record(change, by, &action).await?;
    log::write(change, &id, log.news().lines()).await?;
    Ok(Some(refused.map_or(Queued::Waits, Queued::Refused)))
}

/// Why the person `person` can start no build now, if they started `most` (`buildsPerPersonPerHour`) in this hour. A build that
/// the queue made does not count.
async fn over_limit(
    change: &mut PgConnection,
    most: NonZeroU32,
    person: &PersonId,
) -> Result<Option<Finding>, Failure> {
    let most = most.get();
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

/// Tells the log of the server that the row of the build `id` ended.
pub fn tell_end(id: &BuildId, result: &BuildResult) {
    let log = json!({
        "message": "aula-cloud build ended",
        "build": id.key(),
        "result": state_of(&result.end),
        "errors": result.end.errors(),
        "steps": result.steps,
    });
    println!("{log}");
}

/// The column `state` of a build with this end.
pub fn state_of(end: &End) -> &'static str {
    match end {
        End::Passed { .. } => "passed",
        End::Failed { .. } => "failed",
        End::Refused { .. } => "refused",
        End::Stopped { .. } => "stopped",
    }
}
