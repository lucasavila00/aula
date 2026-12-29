//! The queue of the runs: `reconcile` compares the rows of `runs` with the tasks of this server, and does what is missing.
//! `docs/adr/39-cloud-build-states.md` has the rules.
//!
//! The rows are the queue. The memory has only the tasks of the runs that run. A server that stops, also in the
//! middle of a run, thus loses nothing: the first `reconcile` of the next server finds the rows that run and have no task.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_store::Failure;
use aula_cloud_store::log::{self, LOGS, News};
use aula_cloud_store::runs::RunId;
use aula_diagnostic::causes;
use tokio::task::{self, AbortHandle, JoinError, JoinHandle, JoinSet};
use tokio::time::sleep;

use crate::GitBuild;
use crate::running::{How, Running};

/// The time between two calls of `reconcile` when no run ends. Nothing else tells the queue of a new row or of a stop by a
/// person, and the page of a run shows its new lines this late.
const EVERY: Duration = Duration::from_secs(1);

/// The runs that have a task in this server. The rows have all else.
struct Queue {
    server: Arc<GitBuild>,
    tasks: JoinSet<(Running, How)>,
    handles: HashMap<task::Id, Handle>,
}

/// What the queue has of a task.
struct Handle {
    run: RunId,
    /// The step of the run, and the lines that the rows do not have yet.
    news: News,
    task: AbortHandle,
}

/// Starts the queue of `server`. It ends when the server stops, after the end of its runs.
pub fn start(server: &Arc<GitBuild>) -> JoinHandle<()> {
    let mut stopping = server.stopping.subscribe();
    let mut queue =
        Queue { server: server.clone(), tasks: JoinSet::new(), handles: HashMap::new() };
    tokio::spawn(async move {
        loop {
            queue.reconcile().await;
            let ended = tokio::select! {
                biased;
                _ = stopping.wait_for(|stops| *stops) => break,
                Some(ended) = queue.tasks.join_next_with_id() => Some(ended),
                () = sleep(EVERY) => None,
            };
            if let Some(ended) = ended {
                queue.ended(ended).await;
            }
        }
        // Each task sees the stop of the server too.
        while let Some(ended) = queue.tasks.join_next_with_id().await {
            queue.ended(ended).await;
        }
    })
}

impl Queue {
    /// Does what is missing. Each step reads what is true now, and an error of one run does not stop the others: the next call
    /// tries again.
    async fn reconcile(&mut self) {
        self.show().await;
        tell("the lost runs", self.end_lost().await);
        tell("the queue of the runs", self.fill().await);
        tell("the logs of the runs", self.keep_logs().await);
    }

    /// Writes the step and the new lines of each run that has a task.
    async fn show(&self) {
        for handle in self.handles.values() {
            tell(&format!("the step of the run {}", handle.run), self.show_run(handle).await);
        }
    }

    async fn show_run(&self, Handle { run, news, task }: &Handle) -> Result<(), Failure> {
        let lines = news.lines();
        let count = lines.len();
        let mut change = self.server.store.database.begin().await?;
        let written = sqlx::query!(
            "UPDATE runs SET step = $1, percent = $2 WHERE id = $3 AND state = 'running'",
            news.step(),
            news.percent(),
            run.key(),
        );
        if written.execute(&mut *change).await?.rows_affected() == 0 {
            // A person stopped the run. The end of the task kills its programs.
            task.abort();
            return Ok(());
        }
        log::write(&mut change, *run, lines).await?;
        change.commit().await?;
        news.written(count);
        Ok(())
    }

    /// The runs that have a task.
    fn known(&self) -> Vec<i64> {
        self.handles.values().map(|handle| handle.run.key()).collect()
    }

    /// Ends each run that runs with no task: its server stopped with no time to end it, or its end was not written.
    async fn end_lost(&self) -> Result<(), Failure> {
        // The one that started first is the last one, so its next run is the first of the queue.
        let lost = sqlx::query_scalar!(
            r#"SELECT id AS "id: RunId" FROM runs
               WHERE state = 'running' AND id <> ALL($1)
               ORDER BY started_at DESC, id DESC"#,
            &self.known(),
        );
        for id in lost.fetch_all(&self.server.store.database).await? {
            tell(&format!("the lost run {id}"), self.end_lost_run(id).await);
        }
        Ok(())
    }

    async fn end_lost_run(&self, id: RunId) -> Result<(), Failure> {
        Running::open(&self.server, id).await?.end(&self.server, How::Lost).await
    }

    /// Starts the runs that have a place, in the order of the view `queue`. A server that stops starts none. Only the queue of
    /// the one server with the lock of the folder `data` calls it, so no other one counts the runs at the same time.
    async fn fill(&mut self) -> Result<(), Failure> {
        let places = i64::from(self.server.settings.limits.builds_at_once.get());
        loop {
            // The stop can come after the queue looked for it, and the end of a run then puts its next run in the queue.
            if *self.server.stopping.borrow() {
                return Ok(());
            }
            // A task has its place until its end, also when a person stopped its run. A run that runs with no task is a lost one
            // whose end could not be written: it has a place too.
            let known = self.known();
            let next = sqlx::query!(
                r#"UPDATE runs SET state = 'running', started_at = now()
                   WHERE id = (SELECT run FROM queue WHERE place = 1)
                     AND state = 'queued'
                     AND $1 > (SELECT COUNT(*) FROM runs WHERE state = 'running' AND id <> ALL($2))
                   RETURNING id AS "id: RunId",
                     (EXTRACT(EPOCH FROM now() - queued_at) * 1000)::BIGINT AS "waited!""#,
                places - i64::try_from(known.len())?,
                &known,
            );
            let next = next.fetch_optional(&self.server.store.database).await?;
            let Some(next) = next else { return Ok(()) };
            tell(
                &format!("the start of the run {}", next.id),
                self.start_run(next.id, next.waited).await,
            );
        }
    }

    /// Starts the task of the run `id`, which waited `waited` milliseconds. After an error, it is a lost run.
    async fn start_run(&mut self, id: RunId, waited: i64) -> Result<(), Failure> {
        let mut running = Running::open(&self.server, id).await?;
        running.steps.waited(waited);
        running.steps.log.line("the run has a place to run");
        let news = running.steps.log.news();
        let task = self.tasks.spawn(running.work(self.server.clone()));
        self.handles.insert(task.id(), Handle { run: id, news, task });
        Ok(())
    }

    /// Moves the log of each run that ended from the table `run_log` to the bucket. No other code moves a log.
    async fn keep_logs(&self) -> Result<(), Failure> {
        let ended = sqlx::query_scalar!(
            r#"SELECT id AS "id: RunId" FROM runs
               WHERE state NOT IN ('queued', 'running') AND id IN (SELECT run FROM run_log)"#,
        );
        for id in ended.fetch_all(&self.server.store.database).await? {
            tell(&format!("the log of the run {id}"), self.keep_log(id).await);
        }
        Ok(())
    }

    /// The rows go last: after an error or a stop of the server, the next call moves the log to the same object.
    async fn keep_log(&self, id: RunId) -> Result<(), Failure> {
        let store = &self.server.store;
        let mut text = Vec::new();
        for line in log::rows(&store.database, id, 0).await? {
            serde_json::to_writer(&mut text, &line)?;
            text.push(b'\n');
        }
        let hash = store.bucket.keep(LOGS, text).await?;
        let mut change = store.database.begin().await?;
        let kept = sqlx::query!("UPDATE runs SET log = $1 WHERE id = $2", hash, id.key());
        kept.execute(&mut *change).await?;
        let moved = sqlx::query!("DELETE FROM run_log WHERE run = $1", id.key());
        moved.execute(&mut *change).await?;
        change.commit().await?;
        Ok(())
    }

    /// Writes the end that a task gave back. After a panic or an error, the row still runs: it is a lost run.
    async fn ended(&mut self, ended: Result<(task::Id, (Running, How)), JoinError>) {
        let id = ended.as_ref().map_or_else(JoinError::id, |(id, _)| *id);
        let Some(Handle { run, .. }) = self.handles.remove(&id) else { return };
        let written = match ended {
            Ok((_, (running, how))) => running.end(&self.server, how).await,
            // `show` ended the task: the row has its end.
            Err(error) if error.is_cancelled() => Ok(()),
            Err(panic) => Err(panic.into()),
        };
        tell(&format!("the run {run} has no end"), written);
    }
}

/// Writes the error of a step, or of one run in it, to the log of the server.
fn tell(what: &str, done: Result<(), Failure>) {
    if let Err(error) = done {
        eprintln!("aula-cloud error: {what}: {}", causes(&*error));
    }
}
