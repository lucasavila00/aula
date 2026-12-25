//! The queue of the builds: one task starts the builds that wait, and each build that runs holds a lock.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the builds that run. A server that stops, also in the
//! middle of a build, thus loses nothing: the locks of its builds expire, and the queue of the next server finds them.

use std::collections::HashMap;
use std::io;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{State, text};
use aula_contract::Finding;
use aula_git_server::CommitId;
use serde_json::json;
use sqlx::SqliteConnection;
use tokio::sync::{oneshot, watch};
use tokio::task::JoinHandle;
use tokio::time::timeout;

use crate::answer::Failure;
use crate::builds::Order;
use crate::files::Files;
use crate::log::Log;
use crate::making::make;
use crate::projects::ProjectId;
use crate::records::BuildId;
use crate::server::Server;
use crate::session::random;
use crate::steps::{QUEUE, Steps};
use crate::stored::{BuildResult, End};

// The numbers of the lock are the defaults of BullMQ (https://github.com/taskforcesh/bullmq): `lockDuration`,
// `lockRenewTime`, `stalledInterval` and `maxStalledCount`.
/// How long a lock is valid, for SQLite.
const LOCK: &str = "+30 seconds";
/// The time between two renewals of a lock.
const RENEW: Duration = Duration::from_secs(15);
/// The most time between two looks at the rows.
const CHECK: Duration = Duration::from_secs(30);
/// How many times the queue makes a build again because it lost its lock.
const STALLED: i64 = 1;

/// The most time of the site and its audio.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// The lock of a build that runs. Each write of its task to its row needs it.
struct Lock {
    id: BuildId,
    token: String,
}

/// A build that runs in this server.
struct Task {
    /// A drop stops the build.
    stop: oneshot::Sender<()>,
    ended: JoinHandle<()>,
}

/// Starts the queue of `server`. When its task ends, its builds stop, and their rows stay as they are.
pub fn start(server: &Arc<Server>) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        // By the token of the lock.
        let mut tasks = HashMap::new();
        loop {
            if let Err(error) = pass(&server, &mut tasks).await {
                eprintln!("aula-cloud error: the queue of the builds: {error}");
            }
            // The end of the time is also a reason to look.
            let _ = timeout(CHECK, server.queue.notified()).await;
        }
    })
}

/// Makes the tasks agree with the rows.
async fn pass(server: &Arc<Server>, tasks: &mut HashMap<String, Task>) -> Result<(), Failure> {
    end_expired(server).await?;
    let held = sqlx::query_scalar!(
        r#"SELECT lock_token AS "token!" FROM builds WHERE state = 'running' AND lock_token IS NOT NULL"#
    )
    .fetch_all(&server.database)
    .await?;
    for (_, Task { stop, ended }) in tasks.extract_if(|token, _| !held.contains(token)) {
        drop(stop);
        if let Err(error) = ended.await {
            eprintln!("aula-cloud error: the task of a build: {error}");
        }
    }
    while let Some((lock, order, waited)) = take(server).await? {
        let (stop, stopped) = oneshot::channel();
        let token = lock.token.clone();
        let ended = tokio::spawn(run(server.clone(), lock, order, waited, stopped));
        tasks.insert(token, Task { stop, ended });
    }
    Ok(())
}

/// Takes the lock of the first build of the queue (the column `place` in `records.rs` has the same order), when fewer than `buildsAtOnce` run: the build, and how long it
/// waited, in milliseconds.
async fn take(server: &Server) -> Result<Option<(Lock, Order, f64)>, Failure> {
    let token = random()?;
    let most = server.settings.limits.builds_at_once.get();
    let taken = sqlx::query!(
        r#"UPDATE builds SET state = 'running', started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             lock_token = ?1, lock_until = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?2)
           WHERE id = (SELECT id FROM builds WHERE state = 'queued'
               ORDER BY moved_at DESC NULLS LAST, queued_at, rowid LIMIT 1)
             AND ?3 > (SELECT COUNT(*) FROM builds WHERE state = 'running')
           RETURNING id AS "id: BuildId", project AS "project: ProjectId", branch, "commit", n,
             MAX(0.0, (julianday('now') - julianday(queued_at)) * 86400000) AS "waited!: f64""#,
        token,
        LOCK,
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

/// Runs a build to its end, or until it has no lock.
async fn run(
    server: Arc<Server>,
    lock: Lock,
    order: Order,
    waited: f64,
    stopped: oneshot::Receiver<()>,
) {
    let mut steps = Steps::new(Log::open(&server.files, &lock.id));
    steps.waited(waited);
    steps.log.line("the build has a place to run");
    let step = steps.shown();
    let mut warnings = Vec::new();
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &order, &mut steps, &mut warnings) => Some(ended),
        () = hold(&server, &lock, step, RENEW) => None,
        _ = stopped => None,
    };
    let key = lock.id.key();
    match ended {
        Some(ended) => {
            if let Err(error) = end(&server, &lock, ended, warnings, steps).await {
                eprintln!("aula-cloud error: the build {key} has no end: {error}");
            }
        }
        None => eprintln!("aula-cloud error: the build {key} has no lock: its task stopped"),
    }
    server.queue.notify_one();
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
            "UPDATE builds SET step = ?1, lock_until = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?2)
             WHERE id = ?3 AND lock_token = ?4 AND state = 'running'",
            now,
            LOCK,
            id,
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

/// Makes the site and the audio of a build.
async fn work(
    server: &Arc<Server>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> End {
    match timeout(RUNNING, make(server, order, steps, warnings)).await {
        Ok(Ok(passed)) => passed,
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            match failure.state {
                State::Failed => End::Failed { errors: failure.errors },
                State::Stopped => End::Stopped { errors: failure.errors },
            }
        }
        Err(_) => stopped("the build stopped: it ran for more than 60 minutes. Retry the build."),
    }
}

/// Ends the build of `lock`. With no lock, it writes nothing.
async fn end(
    server: &Server,
    lock: &Lock,
    end: End,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    // No other queue can take the lock between the read and the write.
    let mut change = server.database.begin_with("BEGIN IMMEDIATE").await?;
    let held = sqlx::query_scalar!(
        "SELECT n FROM builds WHERE id = ? AND lock_token = ? AND state = 'running'",
        lock.id,
        lock.token,
    );
    if held.fetch_optional(&mut *change).await?.is_none() {
        return Ok(());
    }
    let step = *steps.shown().borrow();
    let result = keep_end(&server.files, &lock.id, end, warnings, steps)?;
    end_row(&mut change, lock, &result, step).await?;
    change.commit().await?;
    tell_end(server, &lock.id, &result);
    Ok(())
}

/// Ends each build whose lock expired. The one that started first is the last one, so its next build is the first of
/// the queue.
async fn end_expired(server: &Server) -> Result<(), Failure> {
    let expired = sqlx::query!(
        r#"SELECT id AS "id: BuildId", lock_token AS "token!" FROM builds
           WHERE state = 'running' AND lock_until <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           ORDER BY started_at DESC, rowid DESC"#
    )
    .fetch_all(&server.database)
    .await?;
    for row in expired {
        let lock = Lock { id: row.id, token: row.token };
        if let Err(error) = end_lost(server, &lock).await {
            eprintln!("aula-cloud error: the lost build {}: {error}", lock.id.key());
        }
    }
    Ok(())
}

/// Ends the build of the expired lock `lock` as stopped, and puts its next build at the top of the queue. A build with
/// a stored result has its end already: it gets that one, and no next build.
async fn end_lost(server: &Server, lock: &Lock) -> Result<(), Failure> {
    // Its task cannot renew the lock between the read and the write.
    let mut change = server.database.begin_with("BEGIN IMMEDIATE").await?;
    let lost = sqlx::query!(
        r#"SELECT project AS "project: ProjectId", "commit", n, stalled,
             EXISTS (SELECT 1 FROM projects WHERE projects.id = project AND archived_at IS NULL)
               AS "open: bool"
           FROM builds WHERE id = ? AND lock_token = ? AND state = 'running'
             AND lock_until <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"#,
        lock.id,
        lock.token,
    )
    .fetch_optional(&mut *change)
    .await?;
    let Some(lost) = lost else { return Ok(()) };
    let again = lost.stalled < STALLED && lost.open && server.files.result(&lock.id)?.is_none();
    let n = lost.n + 1;
    let next = if again {
        format!("Build {n} of the commit starts by itself.")
    } else {
        "Retry the build.".to_owned()
    };
    let why = format!(
        "the build stopped before it ended: the server stopped, or it lost the build. {next}"
    );
    let steps = Steps::new(Log::open(&server.files, &lock.id));
    let result = keep_end(&server.files, &lock.id, stopped(why), Vec::new(), steps)?;
    end_row(&mut change, lock, &result, None).await?;
    if again {
        let next = BuildId::of(&lost.project, &lost.commit, n);
        sqlx::query!(
            r#"INSERT INTO builds (id, project, branch, "commit", n, state, stalled, pushed_by, platform, created_at, queued_at, moved_at)
               SELECT ?1, project, branch, "commit", ?2, 'queued', stalled + 1, pushed_by, platform, now.at, now.at, now.at
               FROM builds, (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS at) AS now WHERE id = ?3"#,
            next,
            n,
            lock.id,
        )
        .execute(&mut *change)
        .await?;
        Log::open(&server.files, &next).step(QUEUE);
    }
    change.commit().await?;
    tell_end(server, &lock.id, &result);
    Ok(())
}

/// Writes the end of the build of `lock` in its row, from its stored result. `step` is its last step: `None` keeps the
/// one of the row.
async fn end_row(
    change: &mut SqliteConnection,
    Lock { id, token }: &Lock,
    result: &BuildResult,
    step: Option<&str>,
) -> Result<(), Failure> {
    let state = state_of(&result.end);
    let site = match &result.end {
        End::Passed { site, .. } => Some(site),
        End::Failed { .. } | End::Refused { .. } | End::Stopped { .. } => None,
    };
    let error = result.end.errors().first().map(ToString::to_string);
    let error = error.as_deref().and_then(|error| error.lines().next());
    let warnings = i64::try_from(result.warnings.len())?;
    sqlx::query!(
        "UPDATE builds SET state = ?1, site = ?2, error = ?3, warnings = ?4,
           step = CASE ?1 WHEN 'passed' THEN NULL ELSE COALESCE(?5, step) END,
           ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?6 AND lock_token = ?7 AND state = 'running'",
        state,
        site,
        error,
        warnings,
        step,
        id,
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

fn stopped(why: impl Into<String>) -> End {
    End::Stopped { errors: vec![Finding::text(why)] }
}

#[cfg(test)]
mod tests;
