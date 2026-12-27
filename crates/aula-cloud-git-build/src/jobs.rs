//! What the queue asks of the work of a job. The queue does not know a kind: each function here gives the work to the code of
//! its kind.

use std::sync::Arc;

use aula_cloud_build::BuildFailure;
use aula_cloud_contract::BuildState;
use aula_cloud_store::Failure;
use aula_cloud_store::jobs::{Job, JobId, JobKind};
use aula_contract::Finding;
use sqlx::{PgConnection, PgPool};

use crate::GitBuild;
use crate::exporting::Exporting;
use crate::making::Making;
use crate::steps::Steps;

/// The work of a job that runs.
pub enum Work {
    Build(Making),
    Export(Exporting),
}

impl Work {
    /// The work of `job`.
    pub async fn open(database: &PgPool, job: &Job) -> Result<Self, Failure> {
        Ok(match &job.kind {
            JobKind::Build(build) => Self::Build(Making::new(job, build)),
            JobKind::Export(export) => Self::Export(Exporting::open(database, job, export).await?),
        })
    }

    /// Does the work. The queue can drop it at any moment: its programs end, and it waits for no file step.
    pub async fn work(
        &mut self,
        server: &Arc<GitBuild>,
        steps: &mut Steps,
    ) -> Result<(), BuildFailure> {
        match self {
            Self::Build(build) => build.work(server, steps).await,
            Self::Export(export) => export.work(server, steps).await,
        }
    }

    /// Its warnings until now. A job that stops has them too.
    pub fn warnings(&self) -> &[Finding] {
        match self {
            Self::Build(build) => build.warnings(),
            Self::Export(_) => &[],
        }
    }

    /// Takes what a job that passed must have for its project alone, or gives the errors with which it fails. The caller
    /// writes the end of the job in the same transaction.
    pub async fn take(
        &self,
        change: &mut PgConnection,
    ) -> Result<Result<(), Vec<Finding>>, Failure> {
        match self {
            Self::Build(build) => build.take_link_ids(change).await,
            Self::Export(_) => Ok(Ok(())),
        }
    }

    /// Writes what the job `id` made in the table of its kind. The caller writes the row of `jobs` in the same transaction.
    pub async fn end(
        &self,
        change: &mut PgConnection,
        id: JobId,
        state: BuildState,
    ) -> Result<(), Failure> {
        // A stop of the server can come after the work.
        if state != BuildState::Passed {
            return Ok(());
        }
        match self {
            Self::Build(build) => build.end(change, id).await,
            Self::Export(export) => export.end(change, id).await,
        }
    }
}
