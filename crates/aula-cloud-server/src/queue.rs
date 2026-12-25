//! The queue of the builds: one task starts the builds that wait, and each build that runs holds a lock.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the builds that run. A server that stops, also in the
//! middle of a build, thus loses nothing: the locks of its builds expire, and the queue of the next server finds them.

use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::State;
use aula_cloud_contract::DoneBy;
use aula_contract::Finding;
use aula_git_server::CommitId;
use serde_json::json;
use sqlx::PgConnection;
use tokio::sync::watch;
use tokio::task::{JoinError, JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::builds::Order;
use crate::log::{self, Log, News};
use crate::making::make;
use crate::projects::{ProjectId, done_by};
use crate::records::{Build, BuildId};
use crate::server::Server;
use crate::session::random;
use crate::sites::NewSite;
use crate::steps::{NARRATION, QUEUE, Steps};
use crate::stored::{BuildResult, End};

// The numbers of the lock are the defaults of BullMQ (https://github.com/taskforcesh/bullmq): `lockDuration`,
// `stalledInterval` and `maxStalledCount`.
// A lock is valid for 30 seconds: `interval '30 seconds'` in the queries.
/// The time between two writes of a build that runs: its lock, its step and the new lines of its log.
const SHOW: Duration = Duration::from_secs(1);
/// The most time between two looks at the rows.
const CHECK: Duration = Duration::from_secs(30);
/// How many times the queue makes a build again because it lost its lock.
const STALLED: i64 = 1;

/// The most time that a narration has for the sentences that it started, when its build stops. Kubernetes gives 30 seconds
/// for the whole stop.
const NARRATED: Duration = Duration::from_secs(20);

/// The most time of the site and its audio.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// The lock of a build that runs. Each write of its task to its row needs it.
struct Lock {
    id: BuildId,
    token: String,
}

/// Starts the queue of `server`. It ends when the server stops, after the end of its builds.
pub fn start(server: &Arc<Server>) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        // The builds that run in this server. A drop kills them, and their rows stay as they are.
        let mut tasks = JoinSet::new();
        let mut stopping = server.stopping.subscribe();
        loop {
            if let Err(error) = pass(&server, &mut tasks).await {
                eprintln!("aula-cloud error: the queue of the builds: {error}");
            }
            tokio::select! {
                biased;
                _ = stopping.wait_for(|stops| *stops) => break,
                Some(ended) = tasks.join_next() => tell_task(ended),
                () = server.queue.notified() => {}
                () = sleep(CHECK) => {}
            }
        }
        while let Some(ended) = tasks.join_next().await {
            tell_task(ended);
        }
    })
}

/// A task ends with no error, but for a defect: then the lock of its build expires.
fn tell_task(ended: Result<(), JoinError>) {
    if let Err(error) = ended {
        eprintln!("aula-cloud error: the task of a build: {error}");
    }
}

/// Ends the builds that lost their lock, and starts those that have a place.
async fn pass(server: &Arc<Server>, tasks: &mut JoinSet<()>) -> Result<(), Failure> {
    end_expired(server).await?;
    // A task whose build stopped uses its place until its end.
    let places = usize::try_from(server.settings.limits.builds_at_once.get())?;
    while tasks.len() < places
        && let Some((lock, order, waited)) = take(server).await?
    {
        tasks.spawn(run(server.clone(), lock, order, waited));
    }
    Ok(())
}

/// Takes the lock of the first build of the queue (the column `place` in `records.rs` has the same order), when fewer
/// than `buildsAtOnce` run and no person paused the queue: the build, and how long it waited, in milliseconds. Only the queue of the one server with
/// the lock of the folder `data` calls it, so no other one counts the builds at the same time.
async fn take(server: &Server) -> Result<Option<(Lock, Order, f64)>, Failure> {
    let token = random()?;
    let most = i64::from(server.settings.limits.builds_at_once.get());
    let taken = sqlx::query!(
        r#"UPDATE builds SET state = 'running', started_at = now(),
             lock_token = $1, lock_until = now() + interval '30 seconds'
           WHERE id = (SELECT id FROM builds WHERE state = 'queued'
               ORDER BY moved_at DESC NULLS LAST, queued_at, id LIMIT 1)
             AND state = 'queued'
             AND $2 > (SELECT COUNT(*) FROM builds WHERE state = 'running')
             AND NOT EXISTS (SELECT 1 FROM queue_pause)
           RETURNING id AS "id: BuildId", project AS "project: ProjectId", branch, "commit", n,
             (EXTRACT(EPOCH FROM now() - queued_at) * 1000)::FLOAT8 AS "waited!""#,
        token,
        most,
    )
    .fetch_optional(&server.database)
    .await?;
    let Some(taken) = taken else { return Ok(None) };
    let order = Order {
        project: taken.project,
        branch: taken.branch,
        commit: CommitId::parse(&taken.commit).ok_or("a build has a wrong commit")?,
        n: taken.n,
    };
    Ok(Some((Lock { id: taken.id, token }, order, taken.waited)))
}

/// Runs a build to its end, or until its server stops or its lock is lost.
async fn run(server: Arc<Server>, lock: Lock, order: Order, waited: f64) {
    let log = match Log::open(&server.database, &lock.id).await {
        Ok(log) => log,
        // Its lock expires.
        Err(error) => {
            eprintln!("aula-cloud error: the log of {}: {error}", lock.id.key());
            return;
        }
    };
    let news = log.news();
    let mut steps = Steps::new(log);
    steps.waited(waited);
    steps.log.line("the build has a place to run");
    let mut warnings = Vec::new();
    let stopping = || asked(server.stopping.subscribe());
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &order, &mut steps, &mut warnings, stopping()) => Some(ended),
        () = stopped(stopping(), &news) => None,
        // The row has its end, or it is of another queue: there is nothing to write.
        () = hold(&server, &lock, &news) => return,
    };
    let done = match ended {
        Some((ended, site)) if !*server.stopping.borrow() => {
            end(&server, &lock, &order.project, ended, site, warnings, steps).await
        }
        _ => {
            steps.printed = false;
            end_stopped(&server, &lock, Why::Server, warnings, steps).await
        }
    };
    if let Err(error) = done {
        eprintln!("aula-cloud error: the build {} has no end: {error}", lock.id.key());
    }
}

/// Waits until `stop` is true.
async fn asked(mut stop: watch::Receiver<bool>) {
    let _ = stop.wait_for(|stop| *stop).await;
}

/// The stop of the server, for a build that runs. It ends when the work of the build can be dropped: a narration first
/// ends the sentences that it started, and each other step stops at once.
async fn stopped(stop: impl Future<Output = ()>, news: &News) {
    stop.await;
    let narration = async {
        while news.step().as_deref() == Some(NARRATION) {
            sleep(SHOW).await;
        }
    };
    let _ = timeout(NARRATED, narration).await;
}

/// Shows a build that runs in the database, and renews its lock, each second. It ends when the lock is lost: the row is
/// ended, or another queue took the build for lost.
async fn hold(server: &Server, lock: &Lock, news: &News) {
    loop {
        match show(server, lock, news).await {
            Ok(true) => {}
            Ok(false) => return,
            // The next write comes before the lock expires.
            Err(error) => eprintln!("aula-cloud error: the lock of {}: {error}", lock.id.key()),
        }
        sleep(SHOW).await;
    }
}

/// Writes the step and the new lines of a build, and renews its lock. It gives false, and writes nothing, with no lock.
async fn show(server: &Server, Lock { id, token }: &Lock, news: &News) -> sqlx::Result<bool> {
    let lines = news.lines();
    let count = lines.len();
    let mut change = server.database.begin().await?;
    let renewed = sqlx::query!(
        "UPDATE builds SET step = $1, lock_until = now() + interval '30 seconds'
         WHERE id = $2 AND lock_token = $3 AND state = 'running'",
        news.step(),
        id.key(),
        token,
    );
    if renewed.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(false);
    }
    log::write(&mut change, id, lines).await?;
    change.commit().await?;
    news.written(count);
    Ok(true)
}

/// Makes the site and the audio of a build: its end, and the rows of its site when it passes.
async fn work(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
    stop: impl Future<Output = ()>,
) -> (End, Option<NewSite>) {
    let end = match timeout(RUNNING, make(server, order, steps, warnings, stop)).await {
        Ok(Ok((passed, site))) => return (passed, Some(site)),
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            match failure.state {
                State::Failed => End::Failed { errors: failure.errors },
                State::Stopped => End::Stopped { errors: failure.errors },
            }
        }
        Err(_) => end_of("the build stopped: it ran for more than 60 minutes. Retry the build."),
    };
    (end, None)
}

/// Ends the build of `lock`, with the rows of its site. With no lock, it writes nothing.
async fn end(
    server: &Server,
    lock: &Lock,
    project: &ProjectId,
    end: End,
    site: Option<NewSite>,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let mut change = server.database.begin().await?;
    let Some(result) = end_row(&mut change, lock, end, warnings, steps).await? else {
        return Ok(());
    };
    if let Some(site) = site {
        site.write(&mut change, project).await?;
    }
    change.commit().await?;
    tell_end(&lock.id, &result);
    Ok(())
}

/// Ends `build`, which `by` stops, when it waits or runs: its result. The first end stays: with an ended build, it writes
/// nothing. `hold` then ends the task of the build.
pub async fn stop(
    change: &mut PgConnection,
    Build { id, project, branch, .. }: &Build,
    by: Actor<'_>,
) -> Result<Option<BuildResult>, Failure> {
    let why = Finding::text("a person stopped the build");
    let error = why.to_string();
    let result = BuildResult {
        end: End::Stopped { errors: vec![why] },
        warnings: Vec::new(),
        steps: Vec::new(),
    };
    let stopped = sqlx::query!(
        "UPDATE builds SET state = 'stopped', stopped_by = $1, error = $2, result = $3::TEXT::JSON, ended_at = now()
         WHERE id = $4 AND state IN ('queued', 'running')",
        by.person.key(),
        error,
        serde_json::to_string(&result)?,
        id.key(),
    );
    if stopped.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(None);
    }
    let mut log = Log::open(&mut *change, id).await?;
    log.errors(&error);
    log::write(change, id, log.news().lines()).await?;
    let draft = Draft::of(&mut *change, project, branch).await?;
    record(change, by, &Action::BuildStopped(draft)).await?;
    Ok(Some(result))
}

/// Puts `build` at the top of the queue, when it waits.
pub async fn move_to_top(server: &Server, build: &Build, by: Actor<'_>) -> Result<(), Failure> {
    let mut change = server.database.begin().await?;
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

/// Pauses the queue: no new build starts, and those that run continue.
pub async fn pause(server: &Server, by: Actor<'_>) -> Result<(), Failure> {
    let mut change = server.database.begin().await?;
    let paused = sqlx::query!(
        "INSERT INTO queue_pause (paused_by, paused_at) VALUES ($1, now()) ON CONFLICT DO NOTHING",
        by.person.key(),
    );
    if paused.execute(&mut *change).await?.rows_affected() == 1 {
        record(&mut change, by, &Action::QueuePaused).await?;
        change.commit().await?;
    }
    Ok(())
}

/// Ends the pause of the queue.
pub async fn resume(server: &Server, by: Actor<'_>) -> Result<(), Failure> {
    let mut change = server.database.begin().await?;
    let ended = sqlx::query!("DELETE FROM queue_pause");
    if ended.execute(&mut *change).await?.rows_affected() == 1 {
        record(&mut change, by, &Action::QueueContinued).await?;
        change.commit().await?;
        server.queue.notify_one();
    }
    Ok(())
}

/// Who paused the queue. `None`: it is not paused.
pub async fn paused(server: &Server) -> sqlx::Result<Option<DoneBy>> {
    let row = sqlx::query!(
        "SELECT email, paused_at FROM queue_pause JOIN people ON people.id = paused_by"
    );
    let row = row.fetch_optional(&server.database).await?;
    Ok(row.and_then(|row| done_by(Some(row.email), Some(row.paused_at))))
}

/// Ends each build whose lock expired. The one that started first is the last one, so its next build is the first of
/// the queue.
async fn end_expired(server: &Server) -> Result<(), Failure> {
    let expired = sqlx::query!(
        r#"SELECT id AS "id: BuildId", lock_token AS "token!" FROM builds
           WHERE state = 'running' AND lock_until <= now()
           ORDER BY started_at DESC, id DESC"#
    )
    .fetch_all(&server.database)
    .await?;
    for row in expired {
        let lock = Lock { id: row.id, token: row.token };
        let ended = async {
            let steps = Steps::new(Log::open(&server.database, &lock.id).await?);
            end_stopped(server, &lock, Why::Lost, Vec::new(), steps).await
        };
        if let Err(error) = ended.await {
            eprintln!("aula-cloud error: the lost build {}: {error}", lock.id.key());
        }
    }
    Ok(())
}

/// Why a build stopped before its end.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Why {
    /// Its lock expired.
    Lost,
    /// Its server stops.
    Server,
}

/// Ends the build of `lock` as stopped, and puts its next build at the top of the queue. With no lock, it writes
/// nothing.
async fn end_stopped(
    server: &Server,
    lock: &Lock,
    why: Why,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let lost = why == Why::Lost;
    // `FOR UPDATE`: no other queue can take the lock, and no task can renew it, between the read and the write.
    let mut change = server.database.begin().await?;
    let build = sqlx::query!(
        r#"SELECT project AS "project: ProjectId", "commit", n, stalled,
             EXISTS (SELECT 1 FROM projects WHERE projects.id = project AND archived_at IS NULL)
               AS "open!"
           FROM builds WHERE id = $1 AND lock_token = $2 AND state = 'running'
             AND (NOT $3 OR lock_until <= now())
           FOR UPDATE"#,
        lock.id.key(),
        lock.token,
        lost,
    )
    .fetch_optional(&mut *change)
    .await?;
    let Some(build) = build else {
        eprintln!("aula-cloud error: the build {} has no lock: its task stopped", lock.id.key());
        return Ok(());
    };
    // A stop of the server is not a fault of the build, so it is not one of its `STALLED` times.
    let again = (!lost || build.stalled < STALLED) && build.open;
    let n = build.n + 1;
    let next = if again {
        format!("Build {n} of the commit starts by itself.")
    } else {
        "Retry the build.".to_owned()
    };
    let why = match why {
        Why::Lost => "the server stopped, or it lost the build",
        Why::Server => "the server stopped, for example in a deploy",
    };
    let why = format!("the build stopped before it ended: {why}. {next}");
    let result = end_row(&mut change, lock, end_of(why), warnings, steps).await?;
    let result = result.ok_or("the build lost its lock")?;
    if again {
        let next = BuildId::of(&build.project, &build.commit, n);
        let stalled = build.stalled + i64::from(lost);
        sqlx::query!(
            r#"INSERT INTO builds (id, project, branch, "commit", n, state, stalled, pushed_by, platform, created_at, queued_at, moved_at, by_queue)
               SELECT $1, project, branch, "commit", $2, 'queued', $4, pushed_by, platform, now(), now(), now(), TRUE
               FROM builds WHERE id = $3"#,
            next.key(),
            n,
            lock.id.key(),
            stalled,
        )
        .execute(&mut *change)
        .await?;
        let mut log = Log::new();
        log.step(QUEUE);
        log::write(&mut change, &next, log.news().lines()).await?;
    }
    change.commit().await?;
    tell_end(&lock.id, &result);
    Ok(())
}

/// Ends the row of the build of `lock` with `end`, and writes the last lines of its log: its result. With no lock, it
/// writes nothing and gives `None`, so the first end stays.
async fn end_row(
    change: &mut PgConnection,
    Lock { id, token }: &Lock,
    end: End,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<Option<BuildResult>, Failure> {
    let (result, log) = steps.end(end, warnings);
    let news = log.news();
    let site = match &result.end {
        End::Passed { site, .. } => Some(site),
        End::Failed { .. } | End::Refused { .. } | End::Stopped { .. } => None,
    };
    let error = result.end.errors().first().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next()).map(log::plain);
    // The step of a lost build is in its row. `$5` is text: sqlx sends JSON as JSONB, which refuses the character NUL.
    let ended = sqlx::query!(
        "UPDATE builds SET state = $1, site = $2, error = $3, warnings = $4, result = $5::TEXT::JSON,
           step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($6, step) END,
           ended_at = now()
         WHERE id = $7 AND lock_token = $8 AND state = 'running'",
        state_of(&result.end),
        site,
        error,
        i64::try_from(result.warnings.len())?,
        serde_json::to_string(&result)?,
        news.step(),
        id.key(),
        token,
    );
    if ended.execute(&mut *change).await?.rows_affected() == 0 {
        return Ok(None);
    }
    log::write(change, id, news.lines()).await?;
    Ok(Some(result))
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
fn state_of(end: &End) -> &'static str {
    match end {
        End::Passed { .. } => "passed",
        End::Failed { .. } => "failed",
        End::Refused { .. } => "refused",
        End::Stopped { .. } => "stopped",
    }
}

/// The end of a build that did not end its work.
fn end_of(why: impl Into<String>) -> End {
    End::Stopped { errors: vec![Finding::text(why)] }
}

#[cfg(test)]
mod tests;
