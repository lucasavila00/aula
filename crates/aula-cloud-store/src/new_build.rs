//! A new build, with its job, and the hourly limit of a person. The queue then finds the job, and each side can write one.
//! `docs/adr/39-cloud-build-states.md` has the states.

use std::num::NonZeroU32;

use aula_cloud_contract::BuildState;
use aula_cloud_s2s_contract::CommitId;
use aula_contract::Finding;
use chrono::TimeDelta;
use sqlx::PgConnection;

use crate::activity::{Action, Actor, Draft, record};
use crate::bucket::Bucket;
use crate::jobs::{JobId, JobKind, tell_end};
use crate::log::{self, Log, QUEUE};
use crate::people::PersonId;
use crate::projects::ProjectId;
use crate::stored::{BuildResult, StepTime};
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
    /// The bucket lost the site of the build before it. No person asks: it does not count for the hour of the person of
    /// that build, and it is not in the activity.
    Repaired,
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
    /// The id of the build, and of its job.
    pub fn id(&self) -> JobId {
        JobId::of_build(&self.project, self.commit.as_str(), self.n)
    }
}

/// What a new build does.
pub enum Queued {
    /// The queue starts it.
    Waits,
    /// The person is over the hourly limit.
    Refused(BuildResult),
}

/// Writes the rows of the build in its own transaction (`insert`). `most` is `buildsPerPersonPerHour`. Gives whether the build has its rows.
pub async fn start(
    store: &Store,
    order: Order,
    subject: &str,
    by: Actor<'_>,
    cause: Cause,
    most: NonZeroU32,
) -> Result<bool, Failure> {
    let id = order.id();
    let mut change = store.database.begin().await?;
    let Some(queued) = insert(&store.bucket, &mut change, order, subject, by, cause, most).await?
    else {
        return Ok(false);
    };
    change.commit().await?;
    if let Queued::Refused(refused) = queued {
        tell_end(JobKind::Build, &id, BuildState::Refused, &refused.errors, &refused.steps);
    }
    Ok(true)
}

/// Writes the rows of the build, when it is the next build of its commit and each other one is ended. Over the
/// hourly limit `most` of the person who asks, it ends as refused. `None`: the build has no rows. `subject` is the first
/// line of the message of the commit.
pub async fn insert(
    bucket: &Bucket,
    change: &mut PgConnection,
    order: Order,
    subject: &str,
    by: Actor<'_>,
    cause: Cause,
    most: NonZeroU32,
) -> Result<Option<Queued>, Failure> {
    let id = order.id();
    let (commit, platform) = (order.commit.as_str(), by.column());
    let by_queue = cause == Cause::Repaired;
    let refused = if by_queue { None } else { over_limit(change, by.person, most).await? };
    let state = if refused.is_some() { "refused" } else { "queued" };
    let error = refused.as_ref().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let mut log = Log::new();
    log.step(QUEUE);
    let refused = refused.map(|error| {
        log.errors(&error.to_string());
        let steps = vec![StepTime { step: QUEUE.to_owned(), ms: 0 }];
        BuildResult { errors: vec![error], warnings: Vec::new(), steps }
    });
    let result = match &refused {
        Some(refused) => Some(refused.keep(bucket).await?),
        None => None,
    };
    let inserted = sqlx::query!(
        r#"INSERT INTO jobs (id, kind, project, asked_by, platform, state, error, created_at, queued_at, ended_at, by_queue)
           SELECT $1, $2, $3, $4, $5, $6, $7, now(),
             CASE $6 WHEN 'queued' THEN now() END, CASE $6 WHEN 'refused' THEN now() END, $10
           WHERE $9 = 1 + (SELECT COALESCE(MAX(n), 0) FROM builds JOIN jobs ON jobs.id = job
               WHERE project = $3 AND "commit" = $8)
             AND NOT EXISTS (SELECT 1 FROM builds JOIN jobs ON jobs.id = job
               WHERE project = $3 AND "commit" = $8 AND state IN ('queued', 'running'))
           ON CONFLICT DO NOTHING"#,
        id.key(),
        JobKind::Build as JobKind,
        order.project.key(),
        by.person.key(),
        platform,
        state,
        error,
        commit,
        order.n,
        by_queue,
    )
    .execute(&mut *change)
    .await?;
    if inserted.rows_affected() == 0 {
        return Ok(None);
    }
    sqlx::query!(
        r#"INSERT INTO builds (job, branch, "commit", subject, n, result)
           VALUES ($1, $2, $3, $4, $5, $6)"#,
        id.key(),
        order.branch,
        commit,
        subject,
        order.n,
        result,
    )
    .execute(&mut *change)
    .await?;
    let draft = Draft::of(&mut *change, &order.project, &order.branch).await?;
    let action = match cause {
        Cause::Retried => Some(Action::BuildRetried(draft)),
        Cause::Created => Some(Action::DraftCreated(draft)),
        Cause::Moved => Some(Action::DraftPushed(draft)),
        Cause::Repaired => None,
    };
    if let Some(action) = action {
        record(change, by, &action).await?;
    }
    log::write(change, &id, log.news().lines()).await?;
    Ok(Some(refused.map_or(Queued::Waits, Queued::Refused)))
}

/// Why the person `person` can start no build now, if they started `most` builds in this hour. A build that
/// the server made does not count.
async fn over_limit(
    change: &mut PgConnection,
    person: &PersonId,
    most: NonZeroU32,
) -> Result<Option<Finding>, Failure> {
    // Two starts at the same time do not count the same builds. `NO KEY`: a new row that names the person does not wait.
    let email = sqlx::query_scalar!(
        "SELECT email FROM people WHERE id = $1 FOR NO KEY UPDATE",
        person.key(),
    )
    .fetch_one(&mut *change)
    .await?;
    let hour = sqlx::query!(
        r#"SELECT COUNT(*) AS "started!", MIN(queued_at) AS oldest
           FROM jobs WHERE kind = 'build' AND asked_by = $1 AND NOT by_queue
             AND queued_at >= now() - interval '1 hour'"#,
        person.key(),
    )
    .fetch_one(change)
    .await?;
    if hour.started < i64::from(most.get()) {
        return Ok(None);
    }
    let after =
        hour.oldest.map(|oldest| (oldest + TimeDelta::hours(1)).format("%H:%M").to_string());
    let builds = if most == NonZeroU32::MIN { "build" } else { "builds" };
    Ok(Some(Finding::text(format!(
        "Build limit reached: {most} {builds} in one hour (buildsPerPersonPerHour) for {}.\n\
         The build did not start. Retry it after {} UTC.",
        email,
        after.unwrap_or_default(),
    ))))
}
