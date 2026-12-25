//! The queue of the builds: one task starts the builds that wait, and each build that runs holds a lock.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the builds that run. A server that stops, also in the
//! middle of a build, thus loses nothing: the locks of its builds expire, and the queue of the next server finds them.

use std::collections::HashMap;
use std::future::pending;
use std::io;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{State, text};
use aula_contract::Finding;
use aula_git_server::CommitId;
use serde_json::json;
use sqlx::PgConnection;
use tokio::sync::watch;
use tokio::task::{JoinError, JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use crate::answer::Failure;
use crate::builds::Order;
use crate::files::Files;
use crate::log::Log;
use crate::making::make;
use crate::projects::ProjectId;
use crate::records::BuildId;
use crate::server::Server;
use crate::session::random;
use crate::sites::NewSite;
use crate::steps::{NARRATION, QUEUE, Steps};
use crate::stored::{BuildResult, End};

// The numbers of the lock are the defaults of BullMQ (https://github.com/taskforcesh/bullmq): `lockDuration`,
// `lockRenewTime`, `stalledInterval` and `maxStalledCount`.
// A lock is valid for 30 seconds: `interval '30 seconds'` in the queries.
/// The time between two renewals of a lock.
const RENEW: Duration = Duration::from_secs(15);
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

/// The builds that run in this server. A drop kills them, and their rows stay as they are.
#[derive(Default)]
struct Tasks {
    all: JoinSet<()>,
    /// What stops each one, by the token of its lock.
    stops: HashMap<String, watch::Sender<bool>>,
}

/// Starts the queue of `server`. It ends when the server stops, after the end of its builds.
pub fn start(server: &Arc<Server>) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let mut tasks = Tasks::default();
        let mut stopping = server.stopping.subscribe();
        loop {
            if let Err(error) = pass(&server, &mut tasks).await {
                eprintln!("aula-cloud error: the queue of the builds: {error}");
            }
            tokio::select! {
                biased;
                _ = stopping.wait_for(|stops| *stops) => break,
                Some(ended) = tasks.all.join_next() => tell_task(ended),
                () = server.queue.notified() => {}
                () = sleep(CHECK) => {}
            }
        }
        for stop in tasks.stops.values() {
            stop.send_replace(true);
        }
        while let Some(ended) = tasks.all.join_next().await {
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

/// Makes the tasks agree with the rows.
async fn pass(server: &Arc<Server>, tasks: &mut Tasks) -> Result<(), Failure> {
    end_expired(server).await?;
    let held = sqlx::query_scalar!(
        r#"SELECT lock_token AS "token!" FROM builds WHERE state = 'running' AND lock_token IS NOT NULL"#
    )
    .fetch_all(&server.database)
    .await?;
    for (_, stop) in tasks.stops.extract_if(|token, _| !held.contains(token)) {
        stop.send_replace(true);
    }
    // A task whose build stopped uses its place until its end.
    let places = usize::try_from(server.settings.limits.builds_at_once.get())?;
    while tasks.all.len() < places
        && let Some((lock, order, waited)) = take(server).await?
    {
        let stop = watch::Sender::new(false);
        tasks.stops.insert(lock.token.clone(), stop.clone());
        tasks.all.spawn(run(server.clone(), lock, order, waited, stop));
    }
    Ok(())
}

/// Takes the lock of the first build of the queue (the column `place` in `records.rs` has the same order), when fewer
/// than `buildsAtOnce` run: the build, and how long it waited, in milliseconds. Only the queue of the one server with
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

/// Runs a build to its end, or until `stop` is true.
async fn run(
    server: Arc<Server>,
    lock: Lock,
    order: Order,
    waited: f64,
    stop: watch::Sender<bool>,
) {
    let mut steps = Steps::new(Log::open(&server.files, &lock.id));
    steps.waited(waited);
    steps.log.line("the build has a place to run");
    let step = steps.shown();
    let mut warnings = Vec::new();
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &order, &mut steps, &mut warnings, asked(stop.subscribe())) => Some(ended),
        () = stopped(stop.subscribe(), step.clone()) => None,
        () = async {
            hold(&server, &lock, step, RENEW).await;
            stop.send_replace(true);
            pending().await
        } => None,
    };
    let done = match ended {
        Some((ended, site)) if !*stop.borrow() => {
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

/// The one way to stop a build that runs. It ends when the work of the build can be dropped: a narration first ends the
/// sentences that it started, and each other step stops at once.
async fn stopped(stop: watch::Receiver<bool>, mut step: watch::Receiver<Option<&'static str>>) {
    asked(stop).await;
    let _ = timeout(NARRATED, step.wait_for(|step| *step != Some(NARRATION))).await;
}

/// Shows each step of a build in its row, and renews its lock each `renew`. It ends when the lock is lost: the row is
/// ended, or another queue took the build for lost.
async fn hold(
    server: &Server,
    Lock { id, token }: &Lock,
    mut step: watch::Receiver<Option<&'static str>>,
    renew: Duration,
) {
    loop {
        let now = *step.borrow_and_update();
        let renewed = sqlx::query!(
            "UPDATE builds SET step = $1, lock_until = now() + interval '30 seconds'
             WHERE id = $2 AND lock_token = $3 AND state = 'running'",
            now,
            id.key(),
            token,
        );
        match renewed.execute(&server.database).await {
            Ok(renewed) if renewed.rows_affected() == 0 => return,
            Ok(_) => {}
            // The next renewal comes before the lock expires.
            Err(error) => eprintln!("aula-cloud error: the lock of {}: {error}", id.key()),
        }
        let _ = timeout(renew, step.changed()).await;
    }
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
    // `FOR UPDATE`: no other queue can take the lock between the read and the write of the result file.
    let mut change = server.database.begin().await?;
    let held = sqlx::query_scalar!(
        "SELECT n FROM builds WHERE id = $1 AND lock_token = $2 AND state = 'running' FOR UPDATE",
        lock.id.key(),
        lock.token,
    );
    if held.fetch_optional(&mut *change).await?.is_none() {
        return Ok(());
    }
    if let Some(site) = site {
        site.write(&mut change, project).await?;
    }
    let step = *steps.shown().borrow();
    let result = keep_end(&server.files, &lock.id, end, warnings, steps)?;
    end_row(&mut change, lock, &result.end, result.warnings.len(), step).await?;
    change.commit().await?;
    tell_end(server, &lock.id, &result);
    Ok(())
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
        let steps = Steps::new(Log::open(&server.files, &lock.id));
        if let Err(error) = end_stopped(server, &lock, Why::Lost, Vec::new(), steps).await {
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

/// Ends the build of `lock` as stopped, and puts its next build at the top of the queue. A build with a stored result that
/// did not pass has its end already: it gets that one, and no next build. With no lock, it writes nothing.
async fn end_stopped(
    server: &Server,
    lock: &Lock,
    why: Why,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let lost = why == Why::Lost;
    // `FOR UPDATE`: no other queue can take the lock, and no task can renew it, between the read and the write of the
    // result file.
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
    // The result of a build that passed can be there with no rows of its site: then the build did not pass.
    let kept = server.files.result(&lock.id)?;
    let kept = kept.is_some_and(|kept| !matches!(kept.end, End::Passed { .. }));
    let again = (!lost || build.stalled < STALLED) && build.open && !kept;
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
    let step = *steps.shown().borrow();
    let stopped = end_of(why);
    let result = keep_end(&server.files, &lock.id, stopped.clone(), warnings, steps)?;
    let end = if kept { &result.end } else { &stopped };
    end_row(&mut change, lock, end, result.warnings.len(), step).await?;
    if again {
        let next = BuildId::of(&build.project, &build.commit, n);
        let stalled = build.stalled + i64::from(lost);
        sqlx::query!(
            r#"INSERT INTO builds (id, project, branch, "commit", subject, n, state, stalled, pushed_by, platform, created_at, queued_at, moved_at)
               SELECT $1, project, branch, "commit", subject, $2, 'queued', $4, pushed_by, platform, now(), now(), now()
               FROM builds WHERE id = $3"#,
            next.key(),
            n,
            lock.id.key(),
            stalled,
        )
        .execute(&mut *change)
        .await?;
        Log::open(&server.files, &next).step(QUEUE);
    }
    change.commit().await?;
    tell_end(server, &lock.id, &result);
    Ok(())
}

/// Writes the end `end` of the build of `lock` in its row, with the number of its warnings. `step` is its last step: `None`
/// keeps the one of the row.
async fn end_row(
    change: &mut PgConnection,
    Lock { id, token }: &Lock,
    end: &End,
    warnings: usize,
    step: Option<&str>,
) -> Result<(), Failure> {
    let state = state_of(end);
    let site = match end {
        End::Passed { site, .. } => Some(site),
        End::Failed { .. } | End::Refused { .. } | End::Stopped { .. } => None,
    };
    let error = end.errors().first().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let warnings = i64::try_from(warnings)?;
    sqlx::query!(
        "UPDATE builds SET state = $1, site = $2, error = $3, warnings = $4,
           step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($5, step) END,
           ended_at = now()
         WHERE id = $6 AND lock_token = $7 AND state = 'running'",
        state,
        site,
        error,
        warnings,
        step,
        id.key(),
        token,
    )
    .execute(change)
    .await?;
    Ok(())
}

/// Keeps the end of the build `id`: the result file, then the errors in its log. A result that is already there is the
/// end. Call it before the row ends.
pub fn keep_end(
    files: &Files,
    id: &BuildId,
    end: End,
    warnings: Vec<Finding>,
    mut steps: Steps,
) -> io::Result<BuildResult> {
    steps.close();
    let Steps { mut log, printed, times, .. } = steps;
    let result = files.keep_result(id, BuildResult { end, warnings, steps: times })?;
    if !printed {
        if matches!(result.end, End::Failed { .. }) {
            log.failed();
        }
        log.errors(&text(result.end.errors()));
    }
    Ok(result)
}

/// Tells who waits, and the log of the server, that the row of the build `id` ended.
pub fn tell_end(server: &Server, id: &BuildId, result: &BuildResult) {
    server.ended.notify_waiters();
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
