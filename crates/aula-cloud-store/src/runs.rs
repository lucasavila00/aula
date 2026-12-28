//! The runs: a run is one try to do a task. The rows are the queue of the git + build server, and each run that ended. A row of
//! `runs` says who asked, its place, its state, its times and its report. It knows only its task: `tasks.rs` has what the task
//! wants. `docs/adr/39-cloud-build-states.md` has the states.
//!
//! Each side starts, stops, restarts and moves a run with the functions of this file: they only write rows, and the queue finds
//! them.

use std::fmt::{self, Display, Formatter};
use std::num::NonZeroU32;

use aula_cloud_contract::RunState;
use aula_contract::Finding;
use chrono::{DateTime, TimeDelta, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{PgConnection, Result};

use crate::activity::{Action, Actor, OnRun, record};
use crate::bucket::Bucket;
use crate::log::{self, Log, QUEUE};
use crate::people::PersonId;
use crate::projects::{Project, Unarchived};
use crate::records::StateColumn;
use crate::stored::{RunReport, StepTime};
use crate::tasks::{Task, TaskId, TaskKind, one_at_a_time};
use crate::{Failure, Store};

/// The number of a run: 1234. The database, the pages, the agents and the log of the server have this one form.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, sqlx::Type)]
#[serde(transparent)]
#[sqlx(transparent)]
pub struct RunId(i64);

impl RunId {
    /// The id with the number `number`, which a person or an agent wrote. There can be no such run.
    pub const fn of(number: i64) -> Self {
        Self(number)
    }

    /// The number.
    pub const fn key(self) -> i64 {
        self.0
    }
}

impl Display for RunId {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        self.0.fmt(text)
    }
}

/// A run.
pub struct Run {
    /// Its number.
    pub id: RunId,
    /// The build or the download that it makes.
    pub task: Task,
    /// Its state.
    pub state: RunState,
    /// The step that runs, or the last one.
    pub step: Option<String>,
    /// How much of its work is done, from 0 to 100. `None`: the run does not say it.
    pub percent: Option<i64>,
    /// The place of a run that waits: 1 for the next one that starts. It counts the runs of all the projects.
    pub place: Option<i64>,
    /// The hash of its report. `None`: the run did not end.
    pub report: Option<String>,
    /// When it got its row.
    pub created_at: DateTime<Utc>,
    /// When it got a place to run.
    pub started_at: Option<DateTime<Utc>>,
    /// When it ended.
    pub ended_at: Option<DateTime<Utc>>,
    /// The next run of the task.
    pub next: Option<RunId>,
    /// Whether the server made `next`.
    pub next_by_server: bool,
    /// The email of the person who asked.
    pub person: String,
    asked_by: PersonId,
    platform: String,
    error: Option<String>,
    stopped_by: Option<String>,
}

/// Why a run did not pass, in one line: `stopped_by` is the email of the person who stopped it, and `error` the first line of its
/// error.
pub fn why(stopped_by: Option<&str>, error: Option<&str>) -> Option<String> {
    let stopped = stopped_by.map(|person| format!("stopped by {person}"));
    stopped.or_else(|| error.map(str::to_owned))
}

impl Run {
    /// The run `id`.
    async fn read(database: &mut PgConnection, id: RunId) -> Result<Option<Self>, Failure> {
        let row = sqlx::query!(
            r#"SELECT runs.task AS "task: TaskId", state AS "state: StateColumn", step, percent, error, report,
                 (SELECT place FROM queue WHERE run = runs.id) AS place, created_at, started_at, ended_at,
                 asked_by AS "asked_by: PersonId", platform,
                 (SELECT email FROM people WHERE people.id = asked_by) AS "person!",
                 (SELECT email FROM people WHERE people.id = stopped_by) AS stopped_by,
                 next.id AS "next?: RunId", next.by_server AS "next_by_server?"
               FROM runs LEFT JOIN LATERAL (SELECT id, by_server FROM runs AS later
                 WHERE later.task = runs.task AND later.id > runs.id ORDER BY id LIMIT 1) AS next ON TRUE
               WHERE runs.id = $1"#,
            id.key(),
        );
        let Some(row) = row.fetch_optional(&mut *database).await? else { return Ok(None) };
        let task = Task::read(database, row.task).await?;
        Ok(Some(Self {
            id,
            task: task.ok_or_else(|| format!("the run {id} has no task"))?,
            state: row.state.into(),
            step: row.step,
            percent: row.percent,
            place: row.place,
            report: row.report,
            created_at: row.created_at,
            started_at: row.started_at,
            ended_at: row.ended_at,
            next: row.next,
            next_by_server: row.next_by_server.unwrap_or_default(),
            person: row.person,
            asked_by: row.asked_by,
            platform: row.platform,
            error: row.error,
            stopped_by: row.stopped_by,
        }))
    }

    /// The newest run of the task `task`.
    pub(crate) async fn newest(
        change: &mut PgConnection,
        task: TaskId,
    ) -> Result<Option<Self>, Failure> {
        let id = sqlx::query_scalar!(
            r#"SELECT id AS "id: RunId" FROM runs WHERE task = $1 ORDER BY id DESC LIMIT 1"#,
            task.key(),
        );
        match id.fetch_optional(&mut *change).await? {
            Some(id) => Self::read(change, id).await,
            None => Ok(None),
        }
    }

    /// Why it did not pass, in one line.
    pub fn why(&self) -> Option<String> {
        why(self.stopped_by.as_deref(), self.error.as_deref())
    }

    /// Ends the run, which `by` stops, when it waits or runs. The first end stays: with an ended run, it writes nothing and
    /// gives `None`. The queue sees it, and ends the task of the run.
    async fn stop(
        &self,
        change: &mut PgConnection,
        bucket: &Bucket,
        by: Actor<'_>,
    ) -> Result<Option<RunReport>, Failure> {
        let errors = vec![Finding::text("a person stopped the run")];
        let error = errors[0].to_string();
        let report = RunReport { errors, warnings: Vec::new(), steps: Vec::new() };
        let kept = report.keep(bucket).await?;
        let stopped = sqlx::query!(
            "UPDATE runs SET state = 'stopped', stopped_by = $1, error = $2, report = $3, ended_at = now()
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
        let on = OnRun::of(&mut *change, self).await?;
        record(change, by, &Action::RunStopped(on)).await?;
        Ok(Some(report))
    }

    /// Starts the next run of its task at the top of the queue, after a stop of the server ended this one. `stalled` is how many
    /// runs of the task before it the server lost.
    pub async fn again_by_server(&self, change: &mut PgConnection, stalled: i64) -> Result<()> {
        let mut log = Log::new();
        log.step(QUEUE);
        let by = (&self.asked_by, &*self.platform);
        insert(change, self.task.id, by, New::ByServer { stalled }, &log).await?;
        Ok(())
    }

    /// Tells the log of the server that the run ended with `state`.
    pub fn tell_end(&self, state: RunState, errors: &[Finding], steps: &[StepTime]) {
        tell_end(self.id, self.task.id, state, errors, steps);
    }
}

fn tell_end(id: RunId, task: TaskId, state: RunState, errors: &[Finding], steps: &[StepTime]) {
    let log = json!({
        "message": "aula-cloud run ended",
        "run": id,
        "task": task,
        "state": state,
        "errors": errors,
        "steps": steps,
    });
    println!("{log}");
}

/// A run that a request started.
pub struct Started {
    /// Its number.
    pub id: RunId,
    task: TaskId,
    /// Its report, when it is over the hourly limit of the person: it ended as refused.
    refused: Option<RunReport>,
}

impl Started {
    /// Tells the log of the server when the run is refused. The caller calls it after the end of its transaction.
    pub fn tell(&self) {
        if let Some(RunReport { errors, steps, .. }) = &self.refused {
            tell_end(self.id, self.task, RunState::Refused, errors, steps);
        }
    }
}

/// Starts a run of the task `task`, which has no run that is not ended. Over the hourly limit `most` of the person, it ends as
/// refused.
pub(crate) async fn start(
    change: &mut PgConnection,
    bucket: &Bucket,
    task: TaskId,
    kind: &TaskKind,
    by: Actor<'_>,
    most: NonZeroU32,
) -> Result<Started, Failure> {
    let mut log = Log::new();
    log.step(QUEUE);
    let refused = kind.limit(change, by.person, most).await?.map(|error| {
        log.errors(&error.to_string());
        let steps = vec![StepTime { step: QUEUE.to_owned(), ms: 0 }];
        RunReport { errors: vec![error], warnings: Vec::new(), steps }
    });
    let new = match &refused {
        Some(report) => {
            New::Refused { error: report.first_line(), report: report.keep(bucket).await? }
        }
        None => New::Waits,
    };
    let id = insert(change, task, (by.person, by.column()), new, &log).await?;
    Ok(Started { id, task, refused })
}

/// How a new run starts.
enum New {
    /// It waits in the queue.
    Waits,
    /// It waits at the top of the queue: the server made it, after a stop of the server ended the one before.
    ByServer { stalled: i64 },
    /// It is over a limit, so it ended.
    Refused { error: Option<String>, report: String },
}

/// Writes the row of a new run of the task `task`, with the lines of `log`. `by` is the person and the column `platform`.
async fn insert(
    change: &mut PgConnection,
    task: TaskId,
    (person, platform): (&PersonId, &str),
    new: New,
    log: &Log,
) -> Result<RunId> {
    let (state, by_server, stalled, error, report) = match new {
        New::Waits => ("queued", false, 0, None, None),
        New::ByServer { stalled } => ("queued", true, stalled, None, None),
        New::Refused { error, report } => ("refused", false, 0, error, Some(report)),
    };
    let id = sqlx::query_scalar!(
        r#"INSERT INTO runs (task, asked_by, platform, state, by_server, stalled, error, report,
             created_at, queued_at, moved_at, ended_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(),
             CASE $4 WHEN 'queued' THEN now() END, CASE WHEN $5 THEN now() END, CASE $4 WHEN 'refused' THEN now() END)
           RETURNING id AS "id: RunId""#,
        task.key(),
        person.key(),
        platform,
        state,
        by_server,
        stalled,
        error,
        report,
    )
    .fetch_one(&mut *change)
    .await?;
    log::write(change, id, log.news().lines()).await?;
    Ok(id)
}

/// Why the person `person` can start no run of a build now, if they started `most` of them in this hour. A run that the server
/// made does not count.
pub(crate) async fn builds_of_hour(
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
           FROM runs JOIN tasks ON tasks.id = task WHERE kind = 'build' AND asked_by = $1 AND NOT by_server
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

/// What a person or an agent does with a run. The caller found it with a check of the person.
impl Store {
    /// The run `id`, with no question about who asks.
    pub async fn run(&self, id: RunId) -> Result<Option<Run>, Failure> {
        Run::read(&mut *self.database.acquire().await?, id).await
    }

    /// The newest run of the task `task`.
    pub async fn newest_run(&self, task: TaskId) -> Result<Option<Run>, Failure> {
        Run::newest(&mut *self.database.acquire().await?, task).await
    }

    /// Stops `run`, when it waits or runs. It gives whether it did: an ended run does not change.
    pub async fn stop(&self, run: &Run, by: Actor<'_>) -> Result<bool, Failure> {
        let mut change = self.database.begin().await?;
        let Some(report) = run.stop(&mut change, &self.bucket, by).await? else {
            return Ok(false);
        };
        change.commit().await?;
        run.tell_end(RunState::Stopped, &report.errors, &report.steps);
        Ok(true)
    }

    /// Puts `run` at the top of the queue, when it waits.
    pub async fn move_to_top(&self, run: &Run, by: Actor<'_>) -> Result<(), Failure> {
        let mut change = self.database.begin().await?;
        let moved = sqlx::query!(
            "UPDATE runs SET moved_at = now() WHERE id = $1 AND state = 'queued'",
            run.id.key(),
        );
        if moved.execute(&mut *change).await?.rows_affected() == 1 {
            let on = OnRun::of(&mut *change, run).await?;
            record(&mut change, by, &Action::RunMovedToTop(on)).await?;
            change.commit().await?;
        }
        Ok(())
    }

    /// Stops `run` of `project`, when it waits or runs, and starts a new run of its task: the new run, or why nothing changed. A run
    /// of a build counts for the hour of the person.
    pub async fn restart(
        &self,
        project: &Unarchived<Project>,
        run: &Run,
        by: Actor<'_>,
        most: NonZeroU32,
    ) -> Result<Result<RunId, String>, Failure> {
        let mut change = self.database.begin().await?;
        one_at_a_time(&mut change, &project.id).await?;
        let Some(report) = run.stop(&mut change, &self.bucket, by).await? else {
            return Ok(Err(format!("run {} ended: load its page again", run.id)));
        };
        let next = run.task.again(&mut change, &self.bucket, by, most).await?;
        if let Some(refused) = &next.refused {
            let why = refused.errors.first().map(ToString::to_string).unwrap_or_default();
            return Ok(Err(format!("{why}\nRun {} continues.", run.id)));
        }
        change.commit().await?;
        run.tell_end(RunState::Stopped, &report.errors, &report.steps);
        Ok(Ok(next.id))
    }
}
