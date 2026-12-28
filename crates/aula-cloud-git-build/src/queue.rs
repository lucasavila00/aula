//! The queue of the runs: one task starts the runs that wait, and ends those that lost their task.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the runs that run. A server that stops, also in the
//! middle of a run, thus loses nothing: the queue of the next server finds the rows that run and have no task.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::State;
use aula_cloud_contract::RunState;
use aula_cloud_store::Failure;
use aula_cloud_store::log::{self, LOGS, Log, News};
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::stored::{RunReport, StepTime};
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::PgConnection;
use tokio::task::{self, JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use crate::GitBuild;
use crate::steps::Steps;
use crate::tasks::Work;

/// The time between two writes of a run that runs: its step and the new lines of its log.
const SHOW: Duration = Duration::from_secs(1);
/// The time between two looks at the rows. The pages write a new run, and nothing else tells the queue of it.
const CHECK: Duration = Duration::from_secs(1);
/// How many times the server starts a new run of a build or a download because it lost the run before.
const STALLED: i64 = 1;

/// The most time of a run.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// What a person does to get the work of a run that stopped.
const AGAIN: &str = "Retry the run.";

/// How a run ends.
struct End {
    /// `Passed`, or `Failed` when what the person asked for is wrong, or `Stopped` when its server stopped, for example in a
    /// deploy or a crash, or when it came to a deadline.
    state: RunState,
    errors: Vec<Finding>,
}

/// The runs that run in this server.
#[derive(Default)]
struct Running {
    tasks: JoinSet<Result<(), Failure>>,
    runs: HashMap<task::Id, RunId>,
    /// Whether a row can run with no task: one of a server before this one, or one whose task did not write its end.
    lost: bool,
}

/// Starts the queue of `server`: first it ends the runs of the server before it. It ends when the server stops, after
/// the end of its runs.
pub async fn start(server: &Arc<GitBuild>) -> JoinHandle<()> {
    let server = server.clone();
    let mut running = Running { lost: true, ..Running::default() };
    end_lost(&server, &mut running).await;
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        loop {
            end_lost(&server, &mut running).await;
            if let Err(error) = fill(&server, &mut running).await {
                eprintln!("aula-cloud error: the queue of the runs: {}", causes(&*error));
                // Postgres can have the run that `take` got no answer for.
                running.lost = true;
            }
            if let Err(error) = keep_logs(&server).await {
                eprintln!("aula-cloud error: the logs of the runs: {}", causes(&*error));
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
        let run = self.runs.remove(&task);
        if let Some(error) = error {
            let run = run.map(|run| run.to_string()).unwrap_or_default();
            eprintln!("aula-cloud error: the run {run} has no end: {error}");
            self.lost = true;
        }
    }
}

/// Starts the runs that have a place.
async fn fill(server: &Arc<GitBuild>, running: &mut Running) -> Result<(), Failure> {
    // A task whose run stopped uses its place until its end.
    let places = usize::try_from(server.settings.limits.builds_at_once.get())?;
    while running.tasks.len() < places
        && let Some((id, waited)) = take(server).await?
    {
        let task = running.tasks.spawn(run(server.clone(), id, waited));
        running.runs.insert(task.id(), id);
    }
    Ok(())
}

/// Takes the run with the place 1 of the view `queue`, when fewer than
/// `buildsAtOnce` run: the run, and how long it waited, in milliseconds. Only the queue of the one server with the
/// lock of the folder `data` calls it, so no other one counts the runs at the same time.
async fn take(server: &GitBuild) -> sqlx::Result<Option<(RunId, i64)>> {
    let most = i64::from(server.settings.limits.builds_at_once.get());
    let taken = sqlx::query!(
        r#"UPDATE runs SET state = 'running', started_at = now()
           WHERE id = (SELECT run FROM queue WHERE place = 1)
             AND state = 'queued'
             AND $1 > (SELECT COUNT(*) FROM runs WHERE state = 'running')
           RETURNING id AS "id: RunId",
             (EXTRACT(EPOCH FROM now() - queued_at) * 1000)::BIGINT AS "waited!""#,
        most,
    );
    let taken = taken.fetch_optional(&server.store.database).await?;
    Ok(taken.map(|taken| (taken.id, taken.waited)))
}

/// Runs a run to its end, or until its server stops or a person stops it. An error is a row that did not get its end.
async fn run(server: Arc<GitBuild>, id: RunId, waited: i64) -> Result<(), Failure> {
    let log = Log::open(&server.store.database, id).await?;
    let news = log.news();
    let mut steps = Steps::new(log);
    steps.waited(waited);
    steps.log.line("the run has a place to run");
    let run = server.store.run(id).await?.ok_or("the run has no row")?;
    let mut does = Work::open(&server.store.database, &run).await?;
    let mut stopping = server.stopping.subscribe();
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &mut does, &mut steps) => Some(ended),
        _ = stopping.wait_for(|stops| *stops) => None,
        // The row has its end: there is nothing to write.
        () = show(&server, id, &news) => return Ok(()),
    };
    match ended {
        Some(ended) if !*server.stopping.borrow() => end(&server, &run, &does, ended, steps).await,
        _ => {
            steps.printed = false;
            end_stopped(&server, &run, &does, Why::Server, steps).await
        }
    }
}

/// Shows a run that runs in the database, each second. It ends when a person ended the row.
async fn show(server: &GitBuild, id: RunId, news: &News) {
    loop {
        match write(server, id, news).await {
            Ok(true) => {}
            Ok(false) => return,
            // The next write has the same lines.
            Err(error) => eprintln!("aula-cloud error: the step of the run {id}: {error}"),
        }
        sleep(SHOW).await;
    }
}

/// Writes the step and the new lines of a run. It gives false, and writes nothing, when the run does not run.
async fn write(server: &GitBuild, id: RunId, news: &News) -> sqlx::Result<bool> {
    let lines = news.lines();
    let count = lines.len();
    let mut change = server.store.database.begin().await?;
    let written = sqlx::query!(
        "UPDATE runs SET step = $1, percent = $2 WHERE id = $3 AND state = 'running'",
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

/// Does the work of a run: its end.
async fn work(server: &Arc<GitBuild>, does: &mut Work, steps: &mut Steps) -> End {
    match timeout(RUNNING, does.work(server, steps)).await {
        Ok(Ok(())) => End { state: RunState::Passed, errors: Vec::new() },
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            let state = match failure.state {
                State::Failed => RunState::Failed,
                State::Stopped => RunState::Stopped,
            };
            End { state, errors: failure.errors }
        }
        Err(_) => stopped(format!("the run stopped: it ran for more than 60 minutes. {AGAIN}")),
    }
}

/// Ends `run`. When it does not run, its rows do not change.
async fn end(
    server: &GitBuild,
    run: &Run,
    does: &Work,
    mut end: End,
    steps: Steps,
) -> Result<(), Failure> {
    let mut change = server.store.database.begin().await?;
    if end.state == RunState::Passed
        && let Err(errors) = does.take(&mut change).await?
    {
        // A run that fails takes nothing.
        change.rollback().await?;
        change = server.store.database.begin().await?;
        end = End { state: RunState::Failed, errors };
    }
    let kept = keep_end(server, does, &end, steps).await?;
    if write_end(&mut change, run.id, does, end.state, &kept).await? {
        change.commit().await?;
        run.tell_end(end.state, &end.errors, &kept.times);
    }
    Ok(())
}

/// Moves the log of each run that ended from the table `run_log` to the bucket. No other code moves a log. After an
/// error or a stop of the server, the rows are still there: the next look moves the log, to the same object.
async fn keep_logs(server: &GitBuild) -> Result<(), Failure> {
    let ended = sqlx::query_scalar!(
        r#"SELECT id AS "id: RunId" FROM runs
           WHERE state NOT IN ('queued', 'running') AND id IN (SELECT run FROM run_log)"#,
    );
    for id in ended.fetch_all(&server.store.database).await? {
        let mut text = Vec::new();
        for line in log::rows(&server.store.database, id, 0).await? {
            serde_json::to_writer(&mut text, &line)?;
            text.push(b'\n');
        }
        let hash = server.store.bucket.keep(LOGS, text).await?;
        let mut change = server.store.database.begin().await?;
        let kept = sqlx::query!("UPDATE runs SET log = $1 WHERE id = $2", hash, id.key());
        kept.execute(&mut *change).await?;
        let moved = sqlx::query!("DELETE FROM run_log WHERE run = $1", id.key());
        moved.execute(&mut *change).await?;
        change.commit().await?;
    }
    Ok(())
}

/// Ends each run that runs with no task, when there can be one. After an error, the next look at the rows tries again.
async fn end_lost(server: &GitBuild, running: &mut Running) {
    if !running.lost {
        return;
    }
    // The one that started first is the last one, so its next run is the first of the queue.
    let lost = async {
        let known: Vec<_> = running.runs.values().map(|id| id.key()).collect();
        sqlx::query_scalar!(
            r#"SELECT id AS "id: RunId" FROM runs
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
            eprintln!("aula-cloud error: the lost runs: {}", causes(&error));
            return;
        }
    };
    running.lost = false;
    for id in lost {
        let ended = async {
            let run = server.store.run(id).await?.ok_or("the run has no row")?;
            let does = Work::open(&server.store.database, &run).await?;
            let steps = Steps::new(Log::open(&server.store.database, id).await?);
            end_stopped(server, &run, &does, Why::Lost, steps).await
        };
        if let Err(error) = ended.await {
            eprintln!("aula-cloud error: the lost run {id}: {}", causes(&*error));
            running.lost = true;
        }
    }
}

/// Why a run stopped before its end.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Why {
    /// It has no task.
    Lost,
    /// Its server stops.
    Server,
}

/// Ends `run` as stopped, and starts a new run of its build or download at the top of the queue. When it does not run, it writes
/// nothing.
async fn end_stopped(
    server: &GitBuild,
    run: &Run,
    does: &Work,
    why: Why,
    steps: Steps,
) -> Result<(), Failure> {
    let lost = why == Why::Lost;
    // `FOR UPDATE`: no person can stop the run between the read and the write.
    let mut change = server.store.database.begin().await?;
    let row = sqlx::query!(
        r#"SELECT stalled,
             EXISTS (SELECT 1 FROM tasks JOIN projects ON projects.id = project
               WHERE tasks.id = task AND archived_at IS NULL) AS "open!"
           FROM runs WHERE id = $1 AND state = 'running'
           FOR UPDATE"#,
        run.id.key(),
    )
    .fetch_optional(&mut *change)
    .await?;
    let Some(row) = row else { return Ok(()) };
    let why = match why {
        Why::Lost => "the server stopped, or it lost the run",
        Why::Server => "the server stopped, for example in a deploy",
    };
    // A stop of the server is not a fault of the run, so it is not one of its `STALLED` times.
    let again = (!lost || row.stalled < STALLED) && row.open;
    let says = if again { "A new run starts by itself." } else { AGAIN };
    let end = stopped(format!("the run stopped before it ended: {why}. {says}"));
    let kept = keep_end(server, does, &end, steps).await?;
    if !write_end(&mut change, run.id, does, end.state, &kept).await? {
        return Err("the run does not run".into());
    }
    if again {
        run.again_by_server(&mut change, row.stalled + i64::from(lost)).await?;
    }
    change.commit().await?;
    run.tell_end(end.state, &end.errors, &kept.times);
    Ok(())
}

/// What the end of a run has outside its table.
struct Kept {
    /// The hash of its report.
    report: String,
    /// The first line of its first error.
    error: Option<String>,
    warnings: i64,
    times: Vec<StepTime>,
    /// The last lines of its log.
    news: News,
}

/// Puts the report of the end of a run in the bucket.
async fn keep_end(
    server: &GitBuild,
    does: &Work,
    End { state, errors }: &End,
    steps: Steps,
) -> Result<Kept, Failure> {
    let (times, log) = steps.end(*state == RunState::Failed, errors);
    let (errors, warnings) = (errors.clone(), does.warnings().to_vec());
    let count = i64::try_from(warnings.len())?;
    let report = RunReport { errors, warnings, steps: times.clone() };
    let error = report.first_line();
    let report = report.keep(&server.store.bucket).await?;
    Ok(Kept { report, error, warnings: count, times, news: log.news() })
}

/// Ends the rows of the run `id`, and writes the last lines of its log. When the run does not run, it writes nothing and
/// gives `false`, so the first end stays.
async fn write_end(
    change: &mut PgConnection,
    id: RunId,
    does: &Work,
    state: RunState,
    Kept { report, error, warnings, news, .. }: &Kept,
) -> Result<bool, Failure> {
    let column = serde_json::to_value(state)?;
    // The step of a lost run is in its row.
    let ended = sqlx::query!(
        "UPDATE runs SET state = $1, error = $2, report = $5, warnings = $6,
           step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($3, step) END,
           ended_at = now()
         WHERE id = $4 AND state = 'running'",
        column.as_str(),
        error.as_deref(),
        news.step(),
        id.key(),
        report,
        warnings,
    );
    if ended.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(false);
    }
    does.end(change, state).await?;
    log::write(change, id, news.lines()).await?;
    Ok(true)
}

/// The end of a run that did not end its work.
fn stopped(why: impl Into<String>) -> End {
    End { state: RunState::Stopped, errors: vec![Finding::text(why)] }
}
