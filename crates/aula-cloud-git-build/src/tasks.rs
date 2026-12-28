//! The work of a run: what its task wants. The queue does not know a kind: each function here gives the work to the code of the
//! kind.

use std::sync::Arc;

use aula_cloud_build::BuildFailure;
use aula_cloud_contract::RunState;
use aula_cloud_store::Failure;
use aula_cloud_store::runs::Run;
use aula_cloud_store::tasks::TaskKind;
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::{PgConnection, PgPool};

use crate::GitBuild;
use crate::downloading::Downloading;
use crate::making::Making;
use crate::steps::Steps;

/// Why the work stopped, when a part of the server gave `error`: a retry can pass.
pub fn lost(error: Failure) -> BuildFailure {
    BuildFailure::stopped(causes(&*error))
}

/// The work of a run that runs.
pub enum Work {
    Build(Making),
    Download(Downloading),
}

impl Work {
    /// The work of `run`.
    pub async fn open(database: &PgPool, run: &Run) -> Result<Self, Failure> {
        Ok(match &run.task.kind {
            TaskKind::Build(build) => Self::Build(Making::new(run, build)),
            TaskKind::Download(download) => {
                Self::Download(Downloading::open(database, run, download).await?)
            }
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
            Self::Download(download) => download.work(server, steps).await,
        }
    }

    /// Its warnings until now. A run that stops has them too.
    pub fn warnings(&self) -> &[Finding] {
        match self {
            Self::Build(build) => build.warnings(),
            Self::Download(_) => &[],
        }
    }

    /// Takes what a run that passed must have for its project alone, or gives the errors with which it fails. The caller
    /// writes the end of the run in the same transaction.
    pub async fn take(
        &self,
        change: &mut PgConnection,
    ) -> Result<Result<(), Vec<Finding>>, Failure> {
        match self {
            Self::Build(build) => build.take_link_ids(change).await,
            Self::Download(_) => Ok(Ok(())),
        }
    }

    /// Writes the result of a run that ends with `state` in the table of its kind. The caller writes the row of `runs` in the same
    /// transaction.
    pub async fn end(&self, change: &mut PgConnection, state: RunState) -> Result<(), Failure> {
        // A stop of the server can come after the work.
        if state != RunState::Passed {
            return Ok(());
        }
        match self {
            Self::Build(build) => build.end(change).await,
            Self::Download(download) => download.end(change).await,
        }
    }
}
