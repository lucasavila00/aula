//! What the queue asks of a job. The queue does not know a kind: each function here gives the job to the code of its kind.

use std::sync::Arc;

use aula_cloud_build::BuildFailure;
use aula_cloud_contract::BuildState;
use aula_cloud_store::Failure;
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::jobs::{JobId, JobKind};
use aula_cloud_store::stored::StepTime;
use aula_contract::Finding;
use sqlx::{PgConnection, PgPool};

use crate::GitBuild;
use crate::exporting::ExportJob;
use crate::making::BuildJob;
use crate::steps::Steps;

/// A job that runs, with what its kind needs.
pub enum Job {
    Build(BuildJob),
    Export(ExportJob),
}

impl Job {
    /// The job `id` of the kind `kind`.
    pub async fn open(database: &PgPool, id: &JobId, kind: JobKind) -> Result<Self, Failure> {
        match kind {
            JobKind::Build => Ok(Self::Build(BuildJob::open(database, id).await?)),
            JobKind::Export => Ok(Self::Export(ExportJob::open(database, id).await?)),
        }
    }

    /// Its kind.
    pub const fn kind(&self) -> JobKind {
        match self {
            Self::Build(_) => JobKind::Build,
            Self::Export(_) => JobKind::Export,
        }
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

    /// Puts the files of the end of the job in the bucket. `end` then writes their hashes.
    pub async fn keep(
        &mut self,
        bucket: &Bucket,
        errors: &[Finding],
        steps: &[StepTime],
    ) -> Result<(), Failure> {
        match self {
            Self::Build(build) => build.keep(bucket, errors, steps).await,
            // Its work puts the file there.
            Self::Export(_) => Ok(()),
        }
    }

    /// Writes the end of the job in the table of its kind. The caller writes the row of `jobs` in the same transaction.
    pub async fn end(
        &self,
        change: &mut PgConnection,
        id: &JobId,
        state: BuildState,
    ) -> Result<(), Failure> {
        match self {
            Self::Build(build) => build.end(change, id, state).await,
            Self::Export(export) => export.end(change, id, state).await,
        }
    }

    /// The id of the job that does the same work again, and the sentence that says it to the person.
    pub fn next(&self) -> (JobId, String) {
        match self {
            Self::Build(build) => build.next(),
            Self::Export(_) => (JobId::of_export(), "The work starts again by itself.".to_owned()),
        }
    }

    /// Writes the job `next`, which does the same work as this job, in the table of its kind.
    pub async fn write_next(
        &self,
        change: &mut PgConnection,
        id: &JobId,
        next: &JobId,
    ) -> Result<(), Failure> {
        match self {
            Self::Build(_) => BuildJob::write_next(change, id, next).await,
            Self::Export(_) => ExportJob::write_next(change, id, next).await,
        }
    }
}
