//! The queue of the builds: one task starts the builds that wait, and ends those that lost their task.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the builds that run. A server that stops, also in the
//! middle of a build, thus loses nothing: the queue of the next server finds the rows that run and have no task.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::State;
use aula_cloud_contract::BuildState;
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::log::{self, LOGS, Log, NARRATION, News, QUEUE};
use aula_cloud_store::new_build::{Order, tell_end};
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::BuildId;
use aula_cloud_store::stored::BuildResult;
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::PgConnection;
use tokio::sync::watch;
use tokio::task::{self, JoinHandle, JoinSet};
use tokio::time::{sleep, timeout};

use crate::GitBuild;
use crate::making::make;
use crate::steps::Steps;

/// The time between two writes of a build that runs: its step and the new lines of its log.
const SHOW: Duration = Duration::from_secs(1);
/// The time between two looks at the rows. The pages write a new build, and nothing else tells the queue of it.
const CHECK: Duration = Duration::from_secs(1);
/// How many times the queue makes a build again because it lost its task.
const STALLED: i64 = 1;

/// The most time of the site and its audio.
const RUNNING: Duration = Duration::from_secs(60 * 60);

/// How a build ends.
enum End {
    /// It has a site: the hash of its site file.
    Passed { site: String },
    /// The video or the project is wrong: a new commit fixes it.
    Failed { errors: Vec<Finding> },
    /// Its server stopped, for example in a deploy or a crash, or it came to a deadline.
    Stopped { errors: Vec<Finding> },
}

/// The builds that run in this server.
#[derive(Default)]
struct Running {
    /// The task of each build. A drop kills them, and their rows stay as they are.
    tasks: JoinSet<Result<(), Failure>>,
    builds: HashMap<task::Id, BuildId>,
    /// Whether a row can run with no task: one of a server before this one, or one whose task did not write its end.
    lost: bool,
}

/// Starts the queue of `server`: first it ends the builds of the server before it. It ends when the server stops, after
/// the end of its builds.
pub async fn start(server: &Arc<GitBuild>) -> JoinHandle<()> {
    let server = server.clone();
    let mut running = Running { lost: true, ..Running::default() };
    end_lost(&server, &mut running).await;
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        loop {
            end_lost(&server, &mut running).await;
            if let Err(error) = fill(&server, &mut running).await {
                eprintln!("aula-cloud error: the queue of the builds: {}", causes(&*error));
                // Postgres can have the build that `take` got no answer for.
                running.lost = true;
            }
            if let Err(error) = keep_logs(&server).await {
                eprintln!("aula-cloud error: the logs of the builds: {}", causes(&*error));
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
        let build = self.builds.remove(&task);
        if let Some(error) = error {
            let build = build.as_ref().map_or("", BuildId::key);
            eprintln!("aula-cloud error: the build {build} has no end: {error}");
            self.lost = true;
        }
    }
}

/// Starts the builds that have a place.
async fn fill(server: &Arc<GitBuild>, running: &mut Running) -> Result<(), Failure> {
    // A task whose build stopped uses its place until its end.
    let places = usize::try_from(server.settings.limits.builds_at_once.get())?;
    while running.tasks.len() < places
        && let Some((id, order, waited)) = take(server).await?
    {
        let task = running.tasks.spawn(run(server.clone(), id.clone(), order, waited));
        running.builds.insert(task.id(), id);
    }
    Ok(())
}

/// Takes the first build of the queue (the column `place` in `records.rs` has the same order), when fewer than
/// `buildsAtOnce` run: the build, and how long it waited, in milliseconds. Only the queue of the one server with the lock
/// of the folder `data` calls it, so no other one counts the builds at the same time.
async fn take(server: &GitBuild) -> Result<Option<(BuildId, Order, i64)>, Failure> {
    let most = i64::from(server.settings.limits.builds_at_once.get());
    let taken = sqlx::query!(
        r#"UPDATE builds SET state = 'running', started_at = now()
           WHERE id = (SELECT id FROM builds WHERE state = 'queued'
               ORDER BY moved_at DESC NULLS LAST, queued_at, id LIMIT 1)
             AND state = 'queued'
             AND $1 > (SELECT COUNT(*) FROM builds WHERE state = 'running')
           RETURNING id AS "id: BuildId", project AS "project: ProjectId", branch, "commit", n,
             (EXTRACT(EPOCH FROM now() - queued_at) * 1000)::BIGINT AS "waited!""#,
        most,
    )
    .fetch_optional(&server.store.database)
    .await?;
    let Some(taken) = taken else { return Ok(None) };
    let order = Order {
        project: taken.project,
        branch: taken.branch,
        commit: CommitId::parse(&taken.commit).ok_or("a build has a wrong commit")?,
        n: taken.n,
    };
    Ok(Some((taken.id, order, taken.waited)))
}

/// Runs a build to its end, or until its server stops or a person stops it. An error is a row that did not get its end.
async fn run(server: Arc<GitBuild>, id: BuildId, order: Order, waited: i64) -> Result<(), Failure> {
    let log = Log::open(&server.store.database, &id).await?;
    let news = log.news();
    let mut steps = Steps::new(log);
    steps.waited(waited);
    steps.log.line("the build has a place to run");
    let mut warnings = Vec::new();
    let stopping = || asked(server.stopping.subscribe());
    // The end of this select drops the work, which kills its processes.
    let ended = tokio::select! {
        ended = work(&server, &order, &mut steps, &mut warnings, stopping()) => Some(ended),
        () = stopped(stopping(), &news, server.settings.narrated) => None,
        // The row has its end: there is nothing to write.
        () = show(&server, &id, &news) => return Ok(()),
    };
    match ended {
        Some(ended) if !*server.stopping.borrow() => {
            end(&server, &id, ended, warnings, steps).await
        }
        _ => {
            steps.printed = false;
            end_stopped(&server, &id, Why::Server, warnings, steps).await
        }
    }
}

/// Waits until `stop` is true.
async fn asked(mut stop: watch::Receiver<bool>) {
    let _ = stop.wait_for(|stop| *stop).await;
}

/// The stop of the server, for a build that runs. It ends when the work of the build can be dropped: a narration first
/// ends the sentences that it started, and each other step stops at once.
async fn stopped(stop: impl Future<Output = ()>, news: &News, narrated: Duration) {
    stop.await;
    let narration = async {
        while news.step().as_deref() == Some(NARRATION) {
            sleep(SHOW).await;
        }
    };
    let _ = timeout(narrated, narration).await;
}

/// Shows a build that runs in the database, each second. It ends when a person ended the row.
async fn show(server: &GitBuild, id: &BuildId, news: &News) {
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

/// Writes the step and the new lines of a build. It gives false, and writes nothing, when the build does not run.
async fn write(server: &GitBuild, id: &BuildId, news: &News) -> sqlx::Result<bool> {
    let lines = news.lines();
    let count = lines.len();
    let mut change = server.store.database.begin().await?;
    let written = sqlx::query!(
        "UPDATE builds SET step = $1 WHERE id = $2 AND state = 'running'",
        news.step(),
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

/// Makes the site and the audio of a build: its end.
async fn work(
    server: &Arc<GitBuild>,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
    stop: impl Future<Output = ()>,
) -> End {
    match timeout(RUNNING, make(server, order, steps, warnings, stop)).await {
        Ok(Ok(site)) => End::Passed { site },
        Ok(Err(failure)) => {
            steps.printed = failure.printed;
            match failure.state {
                State::Failed => End::Failed { errors: failure.errors },
                State::Stopped => End::Stopped { errors: failure.errors },
            }
        }
        Err(_) => end_of("the build stopped: it ran for more than 60 minutes. Retry the build."),
    }
}

/// Ends the build `id`. When it does not run, its row does not change.
async fn end(
    server: &GitBuild,
    id: &BuildId,
    end: End,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let ended = Ended::keep(&server.store.bucket, end, warnings, steps).await?;
    let mut change = server.store.database.begin().await?;
    if ended.write(&mut change, id).await? {
        change.commit().await?;
        tell_end(id, ended.state, &ended.result);
    }
    Ok(())
}

/// Moves the log of each build that ended from the table `build_log` to the bucket. No other code moves a log. After an
/// error or a stop of the server, the rows are still there: the next look moves the log, to the same object.
async fn keep_logs(server: &GitBuild) -> Result<(), Failure> {
    let ended = sqlx::query_scalar!(
        r#"SELECT id AS "id: BuildId" FROM builds
           WHERE state NOT IN ('queued', 'running') AND id IN (SELECT build FROM build_log)"#,
    );
    for id in ended.fetch_all(&server.store.database).await? {
        let mut text = Vec::new();
        for line in log::rows(&server.store.database, &id, 0).await? {
            serde_json::to_writer(&mut text, &line)?;
            text.push(b'\n');
        }
        let hash = server.store.bucket.keep(LOGS, text).await?;
        let mut change = server.store.database.begin().await?;
        let kept = sqlx::query!("UPDATE builds SET log = $1 WHERE id = $2", hash, id.key());
        kept.execute(&mut *change).await?;
        let moved = sqlx::query!("DELETE FROM build_log WHERE build = $1", id.key());
        moved.execute(&mut *change).await?;
        change.commit().await?;
    }
    Ok(())
}

/// Ends each build that runs with no task, when there can be one. After an error, the next look at the rows tries again.
async fn end_lost(server: &GitBuild, running: &mut Running) {
    if !running.lost {
        return;
    }
    // The one that started first is the last one, so its next build is the first of the queue.
    let lost = async {
        let known: Vec<_> = running.builds.values().map(|id| id.key().to_owned()).collect();
        sqlx::query_scalar!(
            r#"SELECT id AS "id: BuildId" FROM builds WHERE state = 'running' AND id <> ALL($1)
               ORDER BY started_at DESC, id DESC"#,
            &known,
        )
        .fetch_all(&server.store.database)
        .await
    };
    let lost = match lost.await {
        Ok(lost) => lost,
        Err(error) => {
            eprintln!("aula-cloud error: the lost builds: {}", causes(&error));
            return;
        }
    };
    running.lost = false;
    for id in lost {
        let ended = async {
            let steps = Steps::new(Log::open(&server.store.database, &id).await?);
            end_stopped(server, &id, Why::Lost, Vec::new(), steps).await
        };
        if let Err(error) = ended.await {
            eprintln!("aula-cloud error: the lost build {}: {}", id.key(), causes(&*error));
            running.lost = true;
        }
    }
}

/// Why a build stopped before its end.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Why {
    /// It has no task.
    Lost,
    /// Its server stops.
    Server,
}

/// Ends the build `id` as stopped, and puts its next build at the top of the queue. When it does not run, it writes
/// nothing.
async fn end_stopped(
    server: &GitBuild,
    id: &BuildId,
    why: Why,
    warnings: Vec<Finding>,
    steps: Steps,
) -> Result<(), Failure> {
    let lost = why == Why::Lost;
    // `FOR UPDATE`: no person can stop the build between the read and the write.
    let mut change = server.store.database.begin().await?;
    let build = sqlx::query!(
        r#"SELECT project AS "project: ProjectId", "commit", n, stalled,
             EXISTS (SELECT 1 FROM projects WHERE projects.id = project AND archived_at IS NULL)
               AS "open!"
           FROM builds WHERE id = $1 AND state = 'running'
           FOR UPDATE"#,
        id.key(),
    )
    .fetch_optional(&mut *change)
    .await?;
    let Some(build) = build else { return Ok(()) };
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
    let ended = Ended::keep(&server.store.bucket, end_of(why), warnings, steps).await?;
    if !ended.write(&mut change, id).await? {
        return Err("the build does not run".into());
    }
    if again {
        let next = BuildId::of(&build.project, &build.commit, n);
        let stalled = build.stalled + i64::from(lost);
        sqlx::query!(
            r#"INSERT INTO builds (id, project, branch, "commit", subject, n, state, stalled, pushed_by, platform, created_at, queued_at, moved_at, by_queue)
               SELECT $1, project, branch, "commit", subject, $2, 'queued', $4, pushed_by, platform, now(), now(), now(), TRUE
               FROM builds WHERE id = $3"#,
            next.key(),
            n,
            id.key(),
            stalled,
        )
        .execute(&mut *change)
        .await?;
        let mut log = Log::new();
        log.step(QUEUE);
        log::write(&mut change, &next, log.news().lines()).await?;
    }
    change.commit().await?;
    tell_end(id, ended.state, &ended.result);
    Ok(())
}

/// The end of a build, with its result file in the bucket and its row not written.
struct Ended {
    state: BuildState,
    /// The hash of its site file.
    site: Option<String>,
    result: BuildResult,
    /// The hash of the result file.
    kept: String,
    /// The last lines of its log.
    news: News,
}

impl Ended {
    /// Writes the result file.
    async fn keep(
        bucket: &Bucket,
        end: End,
        warnings: Vec<Finding>,
        steps: Steps,
    ) -> Result<Self, Failure> {
        let (state, site, errors) = match end {
            End::Passed { site } => (BuildState::Passed, Some(site), Vec::new()),
            End::Failed { errors } => (BuildState::Failed, None, errors),
            End::Stopped { errors } => (BuildState::Stopped, None, errors),
        };
        let (result, log) = steps.end(state == BuildState::Failed, errors, warnings);
        let kept = result.keep(bucket).await?;
        Ok(Self { state, site, result, kept, news: log.news() })
    }

    /// Ends the row of the build `id`, and writes the last lines of its log. When it does not run, it writes nothing and gives
    /// `false`, so the first end stays.
    async fn write(&self, change: &mut PgConnection, id: &BuildId) -> Result<bool, Failure> {
        let Self { state, site, result, kept, news } = self;
        let state = serde_json::to_value(state)?;
        let error = result.errors.first().map(ToString::to_string);
        let error = error.as_deref().and_then(|error| error.lines().next()).map(log::plain);
        // The step of a lost build is in its row.
        let ended = sqlx::query!(
            "UPDATE builds SET state = $1, site = $2, error = $3, warnings = $4, result = $5,
               step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($6, step) END,
               ended_at = now()
             WHERE id = $7 AND state = 'running'",
            state.as_str(),
            site.as_deref(),
            error,
            i64::try_from(result.warnings.len())?,
            kept,
            news.step(),
            id.key(),
        );
        if ended.execute(&mut *change).await?.rows_affected() == 0 {
            return Ok(false);
        }
        log::write(change, id, news.lines()).await?;
        Ok(true)
    }
}

/// The end of a build that did not end its work.
fn end_of(why: impl Into<String>) -> End {
    End::Stopped { errors: vec![Finding::text(why)] }
}
