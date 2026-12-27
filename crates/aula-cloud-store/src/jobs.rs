//! The rows of `jobs`: the queue of the git + build server. A row says who asked for a job, its place, its state and its times.
//! The table of its kind has the rest: `builds` for a build, and `exports` for an export. `docs/adr/39-cloud-build-states.md` has the states.

use aula_cloud_contract::BuildState;
use aula_contract::Finding;
use serde_json::json;
use sqlx::{PgConnection, Result};
use uuid::Uuid;

use crate::activity::Actor;
use crate::projects::ProjectId;
use crate::stored::StepTime;

/// The id of a job. That of a build is `<project id>@<commit>/<n>`, and that of an export is a UUID. It is only for the database and the log of the
/// server, so it has no `Display`: `Build::name` is for people and agents.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct JobId(String);

impl JobId {
    /// The id of the build `n` of the commit `commit`.
    pub fn of_build(project: &ProjectId, commit: &str, n: i64) -> Self {
        Self(format!("{}@{commit}/{n}", project.key()))
    }

    /// The id of a new job of an export.
    pub fn of_export() -> Self {
        Self(Uuid::new_v4().to_string())
    }

    /// The id as the database and the log have it.
    pub fn key(&self) -> &str {
        &self.0
    }
}

/// The column `kind` of `jobs`: what a job makes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum JobKind {
    /// The site of a commit: a row of `builds`.
    Build,
    /// The MP4 file of a video: a row of `exports`.
    Export,
}

impl JobKind {
    /// What people call a job of this kind.
    pub const fn noun(self) -> &'static str {
        match self {
            Self::Build => "build",
            Self::Export => "export",
        }
    }

    /// What a person does to get a job of this kind again.
    pub const fn again(self) -> &'static str {
        match self {
            Self::Build => "Retry the build.",
            Self::Export => "Ask for the file again.",
        }
    }
}

/// Ends the job `id`, which `by` stops, when it waits or runs. `error` is why, in one line. The first end stays: with an
/// ended job, it writes nothing and gives `false`. The queue sees it, and ends the task of the job.
pub async fn stop(
    change: &mut PgConnection,
    id: &JobId,
    by: Actor<'_>,
    error: &str,
) -> Result<bool> {
    let stopped = sqlx::query!(
        "UPDATE jobs SET state = 'stopped', stopped_by = $1, error = $2, ended_at = now()
         WHERE id = $3 AND state IN ('queued', 'running')",
        by.person.key(),
        error,
        id.key(),
    );
    Ok(stopped.execute(change).await?.rows_affected() == 1)
}

/// Puts the job `id` at the top of the queue, when it waits. It gives whether it did.
pub async fn move_to_top(change: &mut PgConnection, id: &JobId) -> Result<bool> {
    let moved = sqlx::query!(
        "UPDATE jobs SET moved_at = now() WHERE id = $1 AND state = 'queued'",
        id.key(),
    );
    Ok(moved.execute(change).await?.rows_affected() == 1)
}

/// Tells the log of the server that the job `id` ended with `state`.
pub fn tell_end(
    kind: JobKind,
    id: &JobId,
    state: BuildState,
    errors: &[Finding],
    steps: &[StepTime],
) {
    let noun = kind.noun();
    let log = json!({
        "message": format!("aula-cloud {noun} ended"),
        noun: id.key(),
        "result": state,
        "errors": errors,
        "steps": steps,
    });
    println!("{log}");
}
