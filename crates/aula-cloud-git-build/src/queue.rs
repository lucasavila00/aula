//! The queue of the jobs: one task starts the jobs that wait, and ends those that lost their task.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the jobs that run. A server that stops, also in the
//! middle of a job, thus loses nothing: the queue of the next server finds the rows that run and have no task.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::State;
use aula_cloud_contract::BuildState;
use aula_cloud_store::Failure;
use aula_cloud_store::jobs::{JobId, JobKind, tell_end};
use aula_cloud_store::log::{self, LOGS, Log, News, QUEUE};
use aula_cloud_store::stored::StepTime;
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::PgConnection;
use tokio::task::{self, JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use crate::GitBuild;
use crate::jobs::Job;
use crate::steps::Steps;

/// The time between two writes of a job that runs: its step and the new lines of its log.
const SHOW: Duration = Duration::from_secs(1);
/// The time between two looks at the rows. The pages write a new job, and nothing else tells the queue of it.
const CHECK: Duration = Duration::from_secs(1);
/// How many times the queue makes a job again because it lost its task.
const STALLED: i64 = 1;

/// The most time of a job.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// How a job ends.
struct End {
    /// `Passed`, or `Failed` when what the person asked for is wrong, or `Stopped` when its server stopped, for example in a
    /// deploy or a crash, or when it came to a deadline.
    state: BuildState,
    errors: Vec<Finding>,
}

/// The jobs that run in this server.
#[derive(Default)]
struct Running {
    tasks: JoinSet<Result<(), Failure>>,
    jobs: HashMap<task::Id, JobId>,
    /// Whether a row can run with no task: one of a server before this one, or one whose task did not write its end.
    lost: bool,
}

/// Starts the queue of `server`: first it ends the jobs of the server before it. It ends when the server stops, after
/// the end of its jobs.
pub async fn start(server: &Arc<GitBuild>) -> JoinHandle<()> {
    let server = server.clone();
    let mut running = Running { lost: true, ..Running::default() };
    end_lost(&server, &mut running).await;
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        loop {
            end_lost(&server, &mut running).await;
            if let Err(error) = fill(&server, &mut running).await {
                eprintln!("aula-cloud error: the queue of the jobs: {}", causes(&*error));
                // Postgres can have the job that `take` got no answer for.
                running.lost = true;
            }
            if let Err(error) = keep_logs(&server).await {
                eprintln!("aula-cloud error: the logs of the jobs: {}", causes(&*error));
            }
            tokio::select! {
                biased;
                _ = stopping.wait_for(|stops| *stops) => break,
                Some(ended) = running.tasks.join_next_with_id() => running.ended(ended),
                () = sleep(CHECK) => {}
            }
        }
        while let Some(ended) = running.tasks.join_next_with_id().await {
            running.ended(ended);
        }
    })
}

impl Running {
    /// A task ends with an error, or with a panic, only when its row did not get its end.
    fn ended(&mut self, ended: Result<(task::Id, Result<(), Failure>), task::JoinError>) {
        let (task, error) = match ended {
            Ok((task, Ok(()))) => (task, None),
            Ok((task, Err(error))) => (task, Some(causes(&*error))),
            Err(error) => (error.id(), Some(error.to_string())),
        };
        let job = self.jobs.remove(&task);
        if let Some(error) = error {
            let job = job.as_ref().map_or("", JobId::key);
            eprintln!("aula-cloud error: the job {job} has no end: {error}");
            self.lost = true;
        }
    }
}

/// Starts the jobs that have a place.
async fn fill(server: &Arc<GitBuild>, running: &mut Running) -> Result<(), Failure> {
    // A task whose job stopped uses its place until its end.
    let places = usize::try_from(server.settings.limits.builds_at_once.get())?;
    while running.tasks.len() < places
        && let Some((id, kind, waited)) = take(server).await?
    {
        let task = running.tasks.spawn(run(server.clone(), id.clone(), kind, waited));
        running.jobs.insert(task.id(), id);
    }
    Ok(())
}

/// Takes the first job of the queue (the column `place` in `records.rs` has the same order), when fewer than
/// `buildsAtOnce` run: the job, its kind, and how long it waited, in milliseconds. Only the queue of the one server with the
/// lock of the folder `data` calls it, so no other one counts the jobs at the same time.
async fn take(server: &GitBuild) -> sqlx::Result<Option<(JobId, JobKind, i64)>> {
    let most = i64::from(server.settings.limits.builds_at_once.get());
    let taken = sqlx::query!(
        r#"UPDATE jobs SET state = 'running', started_at = now()
           WHERE id = (SELECT id FROM jobs WHERE state = 'queued'
               ORDER BY moved_at DESC NULLS LAST, queued_at, id LIMIT 1)
             AND state = 'queued'
             AND $1 > (SELECT COUNT(*) FROM jobs WHERE state = 'running')
           RETURNING id AS "id: JobId", kind AS "kind: JobKind",
             (EXTRACT(EPOCH FROM now() - queued_at) * 1000)::BIGINT AS "waited!""#,
        most,
    );
    let taken = taken.fetch_optional(&server.store.database).await?;
    Ok(taken.map(|taken| (taken.id, taken.kind, taken.waited)))
}

/// Runs a job to its end, or until its server stops or a person stops it. An error is a row that did not get its end.
async fn run(server: Arc<GitBuild>, id: JobId, kind: JobKind, waited: i64) -> Result<(), Failure> {
    let log = Log::open(&server.store.database, &id).await?;
    let news = log.news();
    let mut steps = Steps::new(log);
    steps.waited(waited);
    steps.log.line(&format!("the {} has a place to run", kind.noun()));
    let mut job = Job::open(&server.store.database, &id, kind).await?;
    let mut stopping = server.stopping.subscribe();
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &mut job, &mut steps) => Some(ended),
        _ = stopping.wait_for(|stops| *stops) => None,
        // The row has its end: there is nothing to write.
        () = show(&server, &id, &news) => return Ok(()),
    };
    match ended {
        Some(ended) if !*server.stopping.borrow() => end(&server, &id, job, ended, steps).await,
        _ => {
            steps.printed = false;
            end_stopped(&server, &id, job, Why::Server, steps).await
        }
    }
}

/// Shows a job that runs in the database, each second. It ends when a person ended the row.
async fn show(server: &GitBuild, id: &JobId, news: &News) {
    loop {
        match write(server, id, news).await {
            Ok(true) => {}
            Ok(false) => return,
            // The next write has the same lines.
            Err(error) => eprintln!("aula-cloud error: the step of {}: {error}", id.key()),
        }
        sleep(SHOW).await;
    }
}

/// Writes the step and the new lines of a job. It gives false, and writes nothing, when the job does not run.
async fn write(server: &GitBuild, id: &JobId, news: &News) -> sqlx::Result<bool> {
    let lines = news.lines();
    let count = lines.len();
    let mut change = server.store.database.begin().await?;
    let written = sqlx::query!(
        "UPDATE jobs SET step = $1, percent = $2 WHERE id = $3 AND state = 'running'",
        news.step(),
        news.percent(),
        id.key(),
    );
    if written.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(false);
    }
    log::write(&mut change, id, lines).await?;
    change.commit().await?;
    news.written(count);
    Ok(true)
}

/// Does the work of a job: its end.
async fn work(server: &Arc<GitBuild>, job: &mut Job, steps: &mut Steps) -> End {
    match timeout(RUNNING, job.work(server, steps)).await {
        Ok(Ok(())) => End { state: BuildState::Passed, errors: Vec::new() },
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            let state = match failure.state {
                State::Failed => BuildState::Failed,
                State::Stopped => BuildState::Stopped,
            };
            End { state, errors: failure.errors }
        }
        Err(_) => {
            let noun = job.kind().noun();
            let again = job.kind().again();
            stopped(format!("the {noun} stopped: it ran for more than 60 minutes. {again}"))
        }
    }
}

/// Ends the job `id`. When it does not run, its rows do not change.
async fn end(
    server: &GitBuild,
    id: &JobId,
    mut job: Job,
    mut end: End,
    steps: Steps,
) -> Result<(), Failure> {
    let mut change = server.store.database.begin().await?;
    if end.state == BuildState::Passed
        && let Err(errors) = job.take(&mut change).await?
    {
        // A job that fails takes nothing.
        change.rollback().await?;
        change = server.store.database.begin().await?;
        end = End { state: BuildState::Failed, errors };
    }
    let (times, news) = keep_end(server, &mut job, &end, steps).await?;
    if write_end(&mut change, id, &job, &end, &news).await? {
        change.commit().await?;
        tell_end(job.kind(), id, end.state, &end.errors, &times);
    }
    Ok(())
}

/// Moves the log of each job that ended from the table `job_log` to the bucket. No other code moves a log. After an
/// error or a stop of the server, the rows are still there: the next look moves the log, to the same object.
async fn keep_logs(server: &GitBuild) -> Result<(), Failure> {
    let ended = sqlx::query_scalar!(
        r#"SELECT id AS "id: JobId" FROM jobs
           WHERE state NOT IN ('queued', 'running') AND id IN (SELECT job FROM job_log)"#,
    );
    for id in ended.fetch_all(&server.store.database).await? {
        let mut text = Vec::new();
        for line in log::rows(&server.store.database, &id, 0).await? {
            serde_json::to_writer(&mut text, &line)?;
            text.push(b'\n');
        }
        let hash = server.store.bucket.keep(LOGS, text).await?;
        let mut change = server.store.database.begin().await?;
        let kept = sqlx::query!("UPDATE jobs SET log = $1 WHERE id = $2", hash, id.key());
        kept.execute(&mut *change).await?;
        let moved = sqlx::query!("DELETE FROM job_log WHERE job = $1", id.key());
        moved.execute(&mut *change).await?;
        change.commit().await?;
    }
    Ok(())
}

/// Ends each job that runs with no task, when there can be one. After an error, the next look at the rows tries again.
async fn end_lost(server: &GitBuild, running: &mut Running) {
    if !running.lost {
        return;
    }
    // The one that started first is the last one, so its next job is the first of the queue.
    let lost = async {
        let known: Vec<_> = running.jobs.values().map(|id| id.key().to_owned()).collect();
        sqlx::query!(
            r#"SELECT id AS "id: JobId", kind AS "kind: JobKind" FROM jobs
               WHERE state = 'running' AND id <> ALL($1)
               ORDER BY started_at DESC, id DESC"#,
            &known,
        )
        .fetch_all(&server.store.database)
        .await
    };
    let lost = match lost.await {
        Ok(lost) => lost,
        Err(error) => {
            eprintln!("aula-cloud error: the lost jobs: {}", causes(&error));
            return;
        }
    };
    running.lost = false;
    for row in lost {
        let ended = async {
            let job = Job::open(&server.store.database, &row.id, row.kind).await?;
            let steps = Steps::new(Log::open(&server.store.database, &row.id).await?);
            end_stopped(server, &row.id, job, Why::Lost, steps).await
        };
        if let Err(error) = ended.await {
            eprintln!("aula-cloud error: the lost job {}: {}", row.id.key(), causes(&*error));
            running.lost = true;
        }
    }
}

/// Why a job stopped before its end.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Why {
    /// It has no task.
    Lost,
    /// Its server stops.
    Server,
}

/// Ends the job `id` as stopped, and puts a job with the same work at the top of the queue. When it does not run, it writes
/// nothing.
async fn end_stopped(
    server: &GitBuild,
    id: &JobId,
    mut job: Job,
    why: Why,
    steps: Steps,
) -> Result<(), Failure> {
    let lost = why == Why::Lost;
    // `FOR UPDATE`: no person can stop the job between the read and the write.
    let mut change = server.store.database.begin().await?;
    let row = sqlx::query!(
        r#"SELECT stalled,
             EXISTS (SELECT 1 FROM projects WHERE projects.id = project AND archived_at IS NULL)
               AS "open!"
           FROM jobs WHERE id = $1 AND state = 'running'
           FOR UPDATE"#,
        id.key(),
    )
    .fetch_optional(&mut *change)
    .await?;
    let Some(row) = row else { return Ok(()) };
    let noun = job.kind().noun();
    let why = match why {
        Why::Lost => format!("the server stopped, or it lost the {noun}"),
        Why::Server => "the server stopped, for example in a deploy".to_owned(),
    };
    // A stop of the server is not a fault of the job, so it is not one of its `STALLED` times.
    let next = ((!lost || row.stalled < STALLED) && row.open).then(|| job.next());
    let says = match &next {
        Some((_, starts)) => starts.clone(),
        None => job.kind().again().to_owned(),
    };
    let end = stopped(format!("the {noun} stopped before it ended: {why}. {says}"));
    let (times, news) = keep_end(server, &mut job, &end, steps).await?;
    if !write_end(&mut change, id, &job, &end, &news).await? {
        return Err(format!("the {noun} does not run").into());
    }
    if let Some((next, _)) = next {
        sqlx::query!(
            "INSERT INTO jobs (id, kind, project, asked_by, platform, state, created_at, queued_at, moved_at, stalled, by_queue)
             SELECT $1, kind, project, asked_by, platform, 'queued', now(), now(), now(), $3, TRUE
             FROM jobs WHERE id = $2",
            next.key(),
            id.key(),
            row.stalled + i64::from(lost),
        )
        .execute(&mut *change)
        .await?;
        job.write_next(&mut change, id, &next).await?;
        let mut log = Log::new();
        log.step(QUEUE);
        log::write(&mut change, &next, log.news().lines()).await?;
    }
    change.commit().await?;
    tell_end(job.kind(), id, end.state, &end.errors, &times);
    Ok(())
}

/// Puts the files of the end of a job in the bucket: the times of its steps, and the last lines of its log.
async fn keep_end(
    server: &GitBuild,
    job: &mut Job,
    End { state, errors }: &End,
    steps: Steps,
) -> Result<(Vec<StepTime>, News), Failure> {
    let (times, log) = steps.end(*state == BuildState::Failed, errors);
    job.keep(&server.store.bucket, errors, &times).await?;
    Ok((times, log.news()))
}

/// Ends the rows of the job `id`, and writes the last lines of its log. When the job does not run, it writes nothing and
/// gives `false`, so the first end stays.
async fn write_end(
    change: &mut PgConnection,
    id: &JobId,
    job: &Job,
    End { state, errors }: &End,
    news: &News,
) -> Result<bool, Failure> {
    let column = serde_json::to_value(state)?;
    let error = errors.first().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next()).map(log::plain);
    // The step of a lost job is in its row.
    let ended = sqlx::query!(
        "UPDATE jobs SET state = $1, error = $2,
           step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($3, step) END,
           ended_at = now()
         WHERE id = $4 AND state = 'running'",
        column.as_str(),
        error,
        news.step(),
        id.key(),
    );
    if ended.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(false);
    }
    job.end(change, id, *state).await?;
    log::write(change, id, news.lines()).await?;
    Ok(true)
}

/// The end of a job that did not end its work.
fn stopped(why: impl Into<String>) -> End {
    End { state: BuildState::Stopped, errors: vec![Finding::text(why)] }
}
