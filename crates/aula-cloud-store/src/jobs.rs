//! The jobs: the queue of the git + build server, and each job that ended. A row of `jobs` says who asked for a job, what it
//! makes, its place, its state, its times and its result. The table of its kind has the rest: `builds` for a build, and `exports`
//! for an export. `docs/adr/39-cloud-build-states.md` has the states.
//!
//! Each side asks, stops, retries and moves a job with the functions of this file: they only write rows, and the queue finds
//! them. A kind matters only in the `match`es on [`JobKind`] here and in `jobs.rs` of the git + build server.

use std::fmt::{self, Display, Formatter};
use std::num::NonZeroU32;

use aula_cloud_contract::BuildState;
use aula_cloud_s2s_contract::CommitId;
use aula_contract::Finding;
use chrono::TimeDelta;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{PgConnection, Result};

use crate::activity::{Action, Actor, OnJob, record};
use crate::bucket::Bucket;
use crate::exports::{self, Options};
use crate::log::{self, Log, QUEUE};
use crate::people::PersonId;
use crate::projects::{Project, ProjectId, Unarchived};
use crate::records::{CommitColumn, StateColumn};
use crate::stored::{BuildResult, StepTime};
use crate::{Failure, Store};

/// The number of a job: 1234. The database, the pages, the agents and the log of the server have this one form.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
#[serde(transparent)]
#[sqlx(transparent)]
pub struct JobId(i64);

impl JobId {
    /// The id with the number `number`, which a person or an agent wrote. There can be no such job.
    pub const fn of(number: i64) -> Self {
        Self(number)
    }

    /// The number.
    pub const fn key(self) -> i64 {
        self.0
    }
}

impl Display for JobId {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        self.0.fmt(text)
    }
}

/// A job.
pub struct Job {
    /// Its number.
    pub id: JobId,
    /// Its project.
    pub project: ProjectId,
    /// What it makes.
    pub kind: JobKind,
    /// What it makes, for a person: `Build of 3f2a9c1`, or `MP4 file of Bonds, v12, George, 1080p, 60 fps`.
    pub title: String,
    /// Its state.
    pub state: BuildState,
    /// The step that runs, or the last one.
    pub step: Option<String>,
    /// The first line of its error.
    pub error: Option<String>,
    /// The hash of its result file. `None`: the job did not end.
    pub result: Option<String>,
    /// The email of the person who stopped it.
    pub stopped_by: Option<String>,
    /// The job that does the work of this one again, after a stop of the server.
    pub next: Option<JobId>,
}

/// What a job makes, with all that its work needs.
pub enum JobKind {
    /// The site of a commit: a row of `builds`.
    Build(BuildWork),
    /// The MP4 file of a video: a row of `exports`.
    Export(ExportWork),
}

/// What a build needs.
pub struct BuildWork {
    /// The branch of its draft, or `main`.
    pub branch: String,
    /// The commit that it builds.
    pub commit: CommitId,
    /// The first line of the message of the commit.
    pub subject: String,
}

/// What an export needs.
pub struct ExportWork {
    /// The build that has the video: a build that passed.
    pub build: JobId,
    /// The id of the video.
    pub video: String,
    /// The title of the video in that build.
    pub title: String,
    /// The options of the file.
    pub options: Options,
    /// The hash of the project and of all that decides the bytes of the file.
    pub content: String,
}

impl JobKind {
    /// The column `kind`.
    const fn column(&self) -> &'static str {
        match self {
            Self::Build(_) => "build",
            Self::Export(_) => "export",
        }
    }

    /// The column `makes`: two jobs with the same text make the same thing, so they never wait or run at the same time.
    pub fn makes(&self, project: &ProjectId) -> String {
        match self {
            Self::Build(build) => format!("{}@{}", project.key(), build.commit),
            Self::Export(export) => export.content.clone(),
        }
    }

    /// Reads the row of the job `id` in the table of its kind `kind`: what it makes, and its title.
    async fn read(
        database: &mut PgConnection,
        id: JobId,
        kind: &str,
        makes: String,
    ) -> Result<(Self, String), Failure> {
        match kind {
            "build" => {
                let row = sqlx::query!(
                    r#"SELECT branch, "commit" AS "commit: CommitColumn", subject FROM builds WHERE job = $1"#,
                    id.key(),
                );
                let row = row.fetch_one(database).await?;
                let commit = CommitId::from(row.commit);
                let title = format!("Build of {}", &commit.as_str()[..7]);
                Ok((
                    Self::Build(BuildWork { branch: row.branch, commit, subject: row.subject }),
                    title,
                ))
            }
            "export" => {
                let row = sqlx::query!(
                    r#"SELECT build AS "build: JobId", video, title, narrator, height, fps, captions, COALESCE(
                         (SELECT 'v' || number FROM versions WHERE versions.project = jobs.project
                           AND versions."commit" = builds."commit" AND builds.branch = 'main'),
                         (SELECT name FROM drafts WHERE drafts.project = jobs.project AND drafts.branch = builds.branch),
                         builds.branch) AS "version!"
                       FROM exports JOIN builds ON builds.job = build JOIN jobs ON jobs.id = build WHERE exports.job = $1"#,
                    id.key(),
                );
                let row = row.fetch_one(database).await?;
                let options = Options {
                    narrator: row.narrator,
                    height: row.height,
                    fps: row.fps,
                    captions: exports::captions(&row.captions),
                };
                let title =
                    format!("MP4 file of {}, {}, {}", row.title, row.version, options.text());
                let work = ExportWork {
                    build: row.build,
                    video: row.video,
                    title: row.title,
                    options,
                    content: makes,
                };
                Ok((Self::Export(work), title))
            }
            _ => Err(format!("the job {id} has the kind {kind}").into()),
        }
    }

    /// Writes the row of the new job `id` in the table of its kind.
    async fn write(&self, change: &mut PgConnection, project: &ProjectId, id: JobId) -> Result<()> {
        match self {
            Self::Build(BuildWork { branch, commit, subject }) => {
                sqlx::query!(
                    r#"INSERT INTO builds (job, branch, "commit", subject, n)
                       SELECT $1, $2, $3, $4, 1 + COALESCE(MAX(n), 0)
                       FROM builds JOIN jobs ON jobs.id = job WHERE project = $5 AND "commit" = $3"#,
                    id.key(),
                    branch,
                    commit.as_str(),
                    subject,
                    project.key(),
                )
                .execute(change)
                .await?;
            }
            Self::Export(ExportWork { build, video, title, options, .. }) => {
                sqlx::query!(
                    "INSERT INTO exports (job, build, video, title, narrator, height, fps, captions)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                    id.key(),
                    build.key(),
                    video,
                    title,
                    options.narrator,
                    options.height,
                    options.fps,
                    exports::column(options.captions),
                )
                .execute(change)
                .await?;
            }
        }
        Ok(())
    }

    /// Whether the job `id`, which passed, still has what it made.
    async fn is_there(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        id: JobId,
    ) -> Result<bool, Failure> {
        match self {
            // A site has no end.
            Self::Build(_) => Ok(true),
            Self::Export(_) => {
                let there = sqlx::query_scalar!(
                    r#"SELECT expires_at > now() AS "there!" FROM exports WHERE job = $1"#,
                    id.key(),
                );
                // The bucket deletes the file, and its clock is not the clock of the database.
                Ok(there.fetch_one(change).await? && bucket.has(&exports::file(id)).await?)
            }
        }
    }

    /// Whether a new request finds its answer in `newest`, the newest job that makes the same.
    async fn answers(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        newest: &Job,
    ) -> Result<bool, Failure> {
        match self {
            // After its first build, a commit gets a build only with Retry.
            Self::Build(_) => Ok(true),
            Self::Export(_) => Ok(newest.is_active() || newest.has_result(change, bucket).await?),
        }
    }

    /// Why `person` can start no such job now.
    async fn limit(
        &self,
        change: &mut PgConnection,
        person: &PersonId,
        most: NonZeroU32,
    ) -> Result<Option<Finding>, Failure> {
        match self {
            Self::Build(_) => over_limit(change, person, most).await,
            Self::Export(_) => Ok(None),
        }
    }
}

impl Job {
    /// The job `id`.
    pub async fn read(database: &mut PgConnection, id: JobId) -> Result<Option<Self>, Failure> {
        let row = sqlx::query!(
            r#"SELECT project AS "project: ProjectId", kind, makes, state AS "state: StateColumn", step, error, result,
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by,
                 (SELECT next.id FROM jobs AS next WHERE next.retry_of = jobs.id AND next.by_queue) AS "next: JobId"
               FROM jobs WHERE id = $1"#,
            id.key(),
        );
        let Some(row) = row.fetch_optional(&mut *database).await? else { return Ok(None) };
        let (kind, title) = JobKind::read(database, id, &row.kind, row.makes).await?;
        Ok(Some(Self {
            id,
            project: row.project,
            kind,
            title,
            state: row.state.into(),
            step: row.step,
            error: row.error,
            result: row.result,
            stopped_by: row.stopped_by,
            next: row.next,
        }))
    }

    /// The newest job that makes `makes`.
    async fn newest(change: &mut PgConnection, makes: &str) -> Result<Option<Self>, Failure> {
        let id = sqlx::query_scalar!(
            r#"SELECT id AS "id: JobId" FROM jobs WHERE makes = $1 ORDER BY id DESC LIMIT 1"#,
            makes,
        );
        match id.fetch_optional(&mut *change).await? {
            Some(id) => Self::read(change, id).await,
            None => Ok(None),
        }
    }

    /// Whether it is not ended.
    pub const fn is_active(&self) -> bool {
        matches!(self.state, BuildState::Queued | BuildState::Running)
    }

    /// Whether it passed, and what it made is still there.
    async fn has_result(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
    ) -> Result<bool, Failure> {
        Ok(self.state == BuildState::Passed && self.kind.is_there(change, bucket, self.id).await?)
    }

    /// Why Retry does not work now. `None`: it works.
    async fn no_retry(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
    ) -> Result<Option<String>, Failure> {
        let id = self.id;
        let newest = Self::newest(change, &self.kind.makes(&self.project)).await?;
        let newest = newest.ok_or_else(|| format!("there is no job {id}"))?;
        Ok(if newest.id != id {
            Some(format!("job {} does the work of job {id} again", newest.id))
        } else if newest.is_active() {
            Some(format!("job {id} is not ended: retry it when it ends"))
        } else if newest.has_result(change, bucket).await? {
            Some(format!("job {id} passed, and what it made is there"))
        } else {
            None
        })
    }

    /// Ends the job, which `by` stops, when it waits or runs. The first end stays: with an ended job, it writes nothing and
    /// gives `None`. The queue sees it, and ends the task of the job.
    async fn stop(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        by: Actor<'_>,
    ) -> Result<Option<BuildResult>, Failure> {
        let errors = vec![Finding::text("a person stopped the job")];
        let error = errors[0].to_string();
        let result = BuildResult { errors, warnings: Vec::new(), steps: Vec::new() };
        let kept = result.keep(bucket).await?;
        let stopped = sqlx::query!(
            "UPDATE jobs SET state = 'stopped', stopped_by = $1, error = $2, result = $3, ended_at = now()
             WHERE id = $4 AND state IN ('queued', 'running')",
            by.person.key(),
            error,
            kept,
            self.id.key(),
        );
        if stopped.execute(&mut *change).await?.rows_affected() == 0 {
            return Ok(None);
        }
        let mut log = Log::open(&mut *change, self.id).await?;
        log.errors(&error);
        log::write(change, self.id, log.news().lines()).await?;
        let on = OnJob::of(&mut *change, self).await?;
        record(change, by, &Action::JobStopped(on)).await?;
        Ok(Some(result))
    }

    /// Writes the job of `by` that does the work of this one again.
    async fn again(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        by: Actor<'_>,
        most: NonZeroU32,
    ) -> Result<Asked, Failure> {
        let asked =
            insert(change, bucket, &self.project, &self.kind, by, Some(self.id), most).await?;
        let on = OnJob::of(&mut *change, self).await?;
        record(change, by, &Action::JobRetried(on)).await?;
        Ok(asked)
    }

    /// Writes the job that does the work of this one again at the top of the queue, after a stop of the server ended this one.
    /// `stalled` is how many jobs before it lost their task.
    pub async fn again_by_queue(
        &self,
        change: &mut PgConnection,
        stalled: i64,
    ) -> Result<(), Failure> {
        let next = sqlx::query_scalar!(
            r#"INSERT INTO jobs (kind, project, makes, asked_by, platform, state, created_at, queued_at, moved_at, stalled, by_queue, retry_of)
               SELECT kind, project, makes, asked_by, platform, 'queued', now(), now(), now(), $2, TRUE, id
               FROM jobs WHERE id = $1 RETURNING id AS "id: JobId""#,
            self.id.key(),
            stalled,
        )
        .fetch_one(&mut *change)
        .await?;
        self.kind.write(change, &self.project, next).await?;
        let mut log = Log::new();
        log.step(QUEUE);
        log::write(change, next, log.news().lines()).await?;
        Ok(())
    }

    /// Tells the log of the server that the job ended with `state`.
    pub fn tell_end(&self, state: BuildState, errors: &[Finding], steps: &[StepTime]) {
        tell_end(self.id, self.kind.column(), state, errors, steps);
    }
}

fn tell_end(id: JobId, kind: &str, state: BuildState, errors: &[Finding], steps: &[StepTime]) {
    let log = json!({
        "message": "aula-cloud job ended",
        "job": id,
        "kind": kind,
        "result": state,
        "errors": errors,
        "steps": steps,
    });
    println!("{log}");
}

/// The answer to a request.
pub struct Asked {
    /// The job that does the work, or did it.
    pub id: JobId,
    /// Whether the request made it.
    pub new: bool,
    /// The result of a new job that is over the hourly limit of the person: it ended as refused.
    refused: Option<(&'static str, BuildResult)>,
}

impl Asked {
    /// Tells the log of the server when the job is refused. The caller calls it after the end of its transaction.
    pub fn tell(&self) {
        if let Some((kind, refused)) = &self.refused {
            tell_end(self.id, kind, BuildState::Refused, &refused.errors, &refused.steps);
        }
    }
}

/// Asks for what `kind` says: a job that makes it already, or a new one. `most` is `buildsPerPersonPerHour`. The caller
/// writes the action of the activity in the same transaction.
pub async fn ask(
    change: &mut PgConnection,
    bucket: &Bucket,
    project: &Unarchived<Project>,
    kind: &JobKind,
    by: Actor<'_>,
    most: NonZeroU32,
) -> Result<Asked, Failure> {
    one_at_a_time(change, &project.id).await?;
    if let Some(newest) = Job::newest(change, &kind.makes(&project.id)).await?
        && kind.answers(change, bucket, &newest).await?
    {
        return Ok(Asked { id: newest.id, new: false, refused: None });
    }
    insert(change, bucket, &project.id, kind, by, None, most).await
}

/// Waits for each other transaction that calls it for the project, and lets the next one go at the end of this one. So two equal
/// requests at the same time make one job.
pub async fn one_at_a_time(change: &mut PgConnection, project: &ProjectId) -> Result<()> {
    // `NO KEY`: a new row that names the project does not wait.
    sqlx::query!("SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE", project.key())
        .fetch_optional(change)
        .await?;
    Ok(())
}

/// Writes the rows of a new job. Over the hourly limit `most` of the person, it ends as refused.
async fn insert(
    change: &mut PgConnection,
    bucket: &Bucket,
    project: &ProjectId,
    kind: &JobKind,
    by: Actor<'_>,
    retry_of: Option<JobId>,
    most: NonZeroU32,
) -> Result<Asked, Failure> {
    let refused = kind.limit(change, by.person, most).await?;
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
    let id = sqlx::query_scalar!(
        r#"INSERT INTO jobs (kind, project, makes, asked_by, platform, state, error, result, retry_of, created_at, queued_at, ended_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(),
             CASE $6 WHEN 'queued' THEN now() END, CASE $6 WHEN 'refused' THEN now() END)
           RETURNING id AS "id: JobId""#,
        kind.column(),
        project.key(),
        kind.makes(project),
        by.person.key(),
        by.column(),
        state,
        error,
        result,
        retry_of.map(JobId::key),
    )
    .fetch_one(&mut *change)
    .await?;
    kind.write(change, project, id).await?;
    log::write(change, id, log.news().lines()).await?;
    Ok(Asked { id, new: true, refused: refused.map(|refused| (kind.column(), refused)) })
}

/// Why the person `person` can start no build now, if they started `most` builds in this hour. A build that
/// the queue made does not count.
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

/// What a person or an agent does with a job. The caller found it with a check of the person.
impl Store {
    /// The job `id`, with no question about who asks.
    pub async fn job(&self, id: JobId) -> Result<Option<Job>, Failure> {
        Job::read(&mut *self.database.acquire().await?, id).await
    }

    /// Stops `job`, when it waits or runs. It gives whether it did: an ended job does not change.
    pub async fn stop(&self, job: &Job, by: Actor<'_>) -> Result<bool, Failure> {
        let mut change = self.database.begin().await?;
        let Some(result) = job.stop(&mut change, &self.bucket, by).await? else {
            return Ok(false);
        };
        change.commit().await?;
        job.tell_end(BuildState::Stopped, &result.errors, &result.steps);
        Ok(true)
    }

    /// Puts `job` at the top of the queue, when it waits.
    pub async fn move_to_top(&self, job: &Job, by: Actor<'_>) -> Result<(), Failure> {
        let mut change = self.database.begin().await?;
        let moved = sqlx::query!(
            "UPDATE jobs SET moved_at = now() WHERE id = $1 AND state = 'queued'",
            job.id.key(),
        );
        if moved.execute(&mut *change).await?.rows_affected() == 1 {
            let on = OnJob::of(&mut *change, job).await?;
            record(&mut change, by, &Action::JobMovedToTop(on)).await?;
            change.commit().await?;
        }
        Ok(())
    }

    /// Does the work of `job` of `project` again: the new job, or why there is none. The job is the newest one that makes the
    /// same, it is ended, and what it made is not there. A build counts for the hour of the person.
    pub async fn retry(
        &self,
        project: &Unarchived<Project>,
        job: &Job,
        by: Actor<'_>,
        most: NonZeroU32,
    ) -> Result<Result<JobId, String>, Failure> {
        let mut change = self.database.begin().await?;
        one_at_a_time(&mut change, &project.id).await?;
        if let Some(why) = job.no_retry(&mut change, &self.bucket).await? {
            return Ok(Err(why));
        }
        let next = job.again(&mut change, &self.bucket, by, most).await?;
        change.commit().await?;
        next.tell();
        Ok(Ok(next.id))
    }

    /// Stops `job` of `project`, when it waits or runs, and does its work again: the new job, or why nothing changed. A build
    /// counts for the hour of the person.
    pub async fn restart(
        &self,
        project: &Unarchived<Project>,
        job: &Job,
        by: Actor<'_>,
        most: NonZeroU32,
    ) -> Result<Result<JobId, String>, Failure> {
        let mut change = self.database.begin().await?;
        one_at_a_time(&mut change, &project.id).await?;
        let Some(result) = job.stop(&mut change, &self.bucket, by).await? else {
            return Ok(Err(format!("job {} ended: load its page again", job.id)));
        };
        let next = job.again(&mut change, &self.bucket, by, most).await?;
        if let Some((_, refused)) = &next.refused {
            let why = refused.errors.first().map(ToString::to_string).unwrap_or_default();
            return Ok(Err(format!("{why}\nJob {} continues.", job.id)));
        }
        change.commit().await?;
        job.tell_end(BuildState::Stopped, &result.errors, &result.steps);
        Ok(Ok(next.id))
    }
}
