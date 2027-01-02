//! A run that runs: its work, and the one function that writes its end.

use std::sync::Arc;
use std::time::Duration;

use crate::runner::State;
use aula_cloud_rules::RunState;
use aula_cloud_store::Failure;
use aula_cloud_store::log::{self, Log};
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::stored::RunReport;
use aula_cloud_store::tasks::TaskInput;
use aula_contract::Finding;
use aula_diagnostic::duration_text;
use sqlx::Connection as _;
use tokio::time::timeout;

use crate::GitBuild;
use crate::steps::Steps;
use crate::tasks::Work;

/// How many times the server starts a new run of a build or a download because it lost the run before.
const STALLED: i64 = 1;

/// The most time of a run.
const MOST: Duration = Duration::from_secs(60 * 60);

/// What a person does to get the work of a run that stopped.
const AGAIN: &str = "Retry the run.";

/// A run that runs.
pub struct Running {
    run: Run,
    work: Work,
    pub steps: Steps,
}

/// How the work of a run ended. A stop by a person is not here: the person wrote the end.
pub enum How {
    /// It made its build or its download.
    Passed,
    /// What the person asked for is wrong.
    Failed(Vec<Finding>),
    /// A part of the server failed, or the run came to its deadline.
    Stopped(Vec<Finding>),
    /// Its server stops, for example in a deploy.
    ServerStopped,
    /// It has no task.
    Lost,
}

impl Running {
    /// The run `id`, whose row runs.
    pub async fn open(server: &GitBuild, id: RunId) -> Result<Self, Failure> {
        let run = server.store.run(id).await?.ok_or("the run has no row")?;
        let work = Work::open(&server.store.database, &run).await?;
        let steps = Steps::new(Log::open(&server.store.database, id).await?);
        Ok(Self { run, work, steps })
    }

    /// Does the work, until its end or the stop of the server. It writes no row of the queue. A drop kills its programs.
    pub async fn work(mut self, server: Arc<GitBuild>) -> (Self, How) {
        let mut stopping = server.stopping.subscribe();
        let how = tokio::select! {
            biased;
            _ = stopping.wait_for(|stops| *stops) => How::ServerStopped,
            ended = timeout(MOST, self.work.work(&server, &mut self.steps)) => match ended {
                Ok(Ok(())) => How::Passed,
                Ok(Err(failure)) => {
                    self.steps.printed = failure.printed;
                    match failure.state {
                        State::Failed => How::Failed(failure.errors),
                        State::Stopped => How::Stopped(failure.errors),
                    }
                }
                Err(_) => {
                    let most = duration_text(MOST.as_secs_f64(), 0);
                    let text = format!("the run stopped: it ran for more than {most}. {AGAIN}");
                    How::Stopped(vec![Finding::text(text)])
                }
            },
        };
        (self, how)
    }

    /// Writes the end of the run: its result, its row, the last lines of its log and its next run, in one transaction. When
    /// the row does not run, it writes nothing: the first end stays.
    pub async fn end(self, server: &GitBuild, how: How) -> Result<(), Failure> {
        let Self { run, work, steps } = self;
        let mut change = server.store.database.begin().await?;
        // `FOR UPDATE`: no person can stop the run between the read and the write.
        let row = sqlx::query!(
            "SELECT stalled FROM runs WHERE id = $1 AND state = 'running' FOR UPDATE",
            run.id.key(),
        );
        let Some(row) = row.fetch_optional(&mut *change).await? else { return Ok(()) };
        // `stalled` of the next run, when the server starts one.
        let mut next = None;
        let (state, errors) = match how {
            How::Passed => {
                // A run that fails takes nothing.
                let mut taken = change.begin().await?;
                match work.take(&mut taken).await? {
                    Ok(()) => {
                        taken.commit().await?;
                        (RunState::Passed, Vec::new())
                    }
                    Err(errors) => {
                        taken.rollback().await?;
                        (RunState::Failed, errors)
                    }
                }
            }
            How::Failed(errors) => (RunState::Failed, errors),
            How::Stopped(errors) => (RunState::Stopped, errors),
            How::ServerStopped => {
                // It is not a fault of the run, so it is not one of its `STALLED` times.
                next = Some(row.stalled);
                let why = "the server stopped, for example in a deploy";
                (RunState::Stopped, vec![stopped(why, next)])
            }
            How::Lost => {
                next = (row.stalled < STALLED).then_some(row.stalled + 1);
                let why = "the server stopped, or it lost the run";
                (RunState::Stopped, vec![stopped(why, next)])
            }
        };
        let (times, log) = steps.end(state == RunState::Failed, &errors);
        let (warnings, news) = (work.warnings().to_vec(), log.news());
        let count = i64::try_from(warnings.len())?;
        let report = RunReport { errors, warnings, steps: times };
        let kept = report.keep(&server.store.bucket).await?;
        let column = serde_json::to_value(state)?;
        // The step of a lost run is in its row.
        sqlx::query!(
            "UPDATE runs SET state = $1, error = $2, report = $5, warnings = $6,
               step = CASE $1 WHEN 'passed' THEN NULL ELSE COALESCE($3, step) END,
               ended_at = now()
             WHERE id = $4",
            column.as_str(),
            report.first_line(),
            news.step(),
            run.id.key(),
            kept,
            count,
        )
        .execute(&mut *change)
        .await?;
        log::write(&mut change, run.id, news.lines()).await?;
        if let Some(stalled) = next {
            run.again_by_server(&mut change, stalled).await?;
        }
        change.commit().await?;
        run.tell_end(state, &report.errors, &report.steps);
        if let (RunState::Passed, TaskInput::Build(build)) = (state, &run.task.kind) {
            server.add_version_at(&run.task.project, &build.commit).await;
        }
        Ok(())
    }
}

/// The error of a run that its server stopped or lost. `next`: whether a new run starts.
fn stopped(why: &str, next: Option<i64>) -> Finding {
    let says = if next.is_some() { "A new run starts by itself." } else { AGAIN };
    Finding::text(format!("the run stopped before it ended: {why}. {says}"))
}
