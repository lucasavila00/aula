//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), and its new files in the bucket.

use std::sync::Arc;

use aula_cloud_build::{Commit, Event, Failure, build};
use aula_cloud_contract::BuildState;
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::jobs::JobId;
use aula_cloud_store::new_build::Order;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::records::CommitColumn;
use aula_cloud_store::stored::{BuildResult, StepTime};
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::{PgConnection, PgPool};

use crate::steps::Steps;
use crate::{GitBuild, players, sites};

/// A job of the kind build.
pub struct BuildJob {
    id: JobId,
    order: Order,
    /// The warnings of its check. A build that stops after its check has them too.
    warnings: Vec<Finding>,
    /// The hash of its site file, after its work.
    site: Option<String>,
    /// The hash of its result file, after `keep`.
    result: Option<String>,
}

impl BuildJob {
    /// The build of the job `id`.
    pub async fn open(database: &PgPool, id: &JobId) -> sqlx::Result<Self> {
        let build = sqlx::query!(
            r#"SELECT project AS "project: ProjectId", branch, "commit" AS "commit: CommitColumn", n
               FROM builds JOIN jobs ON jobs.id = job WHERE id = $1"#,
            id.key(),
        );
        let build = build.fetch_one(database).await?;
        let commit = CommitId::from(build.commit);
        let order = Order { project: build.project, branch: build.branch, commit, n: build.n };
        Ok(Self { id: id.clone(), order, warnings: Vec::new(), site: None, result: None })
    }

    /// Makes the site.
    pub async fn work(&mut self, server: &Arc<GitBuild>, steps: &mut Steps) -> Result<(), Failure> {
        self.site = Some(make(server, &self.id, &self.order, steps, &mut self.warnings).await?);
        Ok(())
    }

    /// Writes the result file.
    pub async fn keep(
        &mut self,
        bucket: &Bucket,
        errors: &[Finding],
        steps: &[StepTime],
    ) -> Result<(), aula_cloud_store::Failure> {
        let (errors, warnings) = (errors.to_vec(), self.warnings.clone());
        let result = BuildResult { errors, warnings, steps: steps.to_vec() };
        self.result = Some(result.keep(bucket).await?);
        Ok(())
    }

    /// Writes the end of the row of `builds`.
    pub async fn end(
        &self,
        change: &mut PgConnection,
        id: &JobId,
        state: BuildState,
    ) -> Result<(), aula_cloud_store::Failure> {
        // A stop of the server can come after the work.
        let site = self.site.as_deref().filter(|_| state == BuildState::Passed);
        sqlx::query!(
            "UPDATE builds SET site = $1, result = $2, warnings = $3 WHERE job = $4",
            site,
            self.result,
            i64::try_from(self.warnings.len())?,
            id.key(),
        )
        .execute(change)
        .await?;
        Ok(())
    }

    /// The next build of the commit.
    pub fn next(&self) -> (JobId, String) {
        let n = self.order.n + 1;
        let next = JobId::of_build(&self.order.project, self.order.commit.as_str(), n);
        (next, format!("Build {n} of the commit starts by itself."))
    }

    /// Writes the row of `builds` of the next build `next`, after the build `id`.
    pub async fn write_next(
        change: &mut PgConnection,
        id: &JobId,
        next: &JobId,
    ) -> Result<(), aula_cloud_store::Failure> {
        sqlx::query!(
            r#"INSERT INTO builds (job, branch, "commit", subject, n)
               SELECT $1, branch, "commit", subject, n + 1 FROM builds WHERE job = $2"#,
            next.key(),
            id.key(),
        )
        .execute(change)
        .await?;
        Ok(())
    }
}

/// Makes the build `id` of `order`: the hash of its site file. Everything that its players ask for is in the bucket
/// then. `warnings` gets the warnings of its check.
async fn make(
    server: &Arc<GitBuild>,
    id: &JobId,
    order: &Order,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> Result<String, Failure> {
    let work = server.work()?;
    let git = server.repositories.command(order.project.repository());
    let git =
        git.ok_or_else(|| Failure::stopped("the project has no git repository on the server"))?;
    let (repositories, project, of) =
        (server.repositories.clone(), order.project.clone(), order.commit.clone());
    let message = work.blocking(move || {
        let repository = repositories.read(project.repository())?;
        let commit = repository.map(|repository| repository.commit(&of)).transpose()?;
        Ok(commit.flatten().map(|commit| commit.message).unwrap_or_default())
    });
    let message = message.await?;
    let subject = message.lines().next().unwrap_or_default();
    let secret = server.speech.of_build(id.clone());
    let secret = secret.map_err(|error| Failure::stopped(causes(&*error)))?;
    let speech = secret.as_ref().map(|secret| secret.url(server.port)).transpose();
    let speech = speech.map_err(|error| Failure::stopped(causes(&error)))?;
    let commit = Commit { git, id: order.commit.as_str(), subject, speech };
    steps.close();
    let report = build(&server.install, commit, &work, |event| match event {
        Event::Started(step) => steps.say(step.name()),
        Event::Line(line) => steps.log.line(line),
    });
    let report = report.await;
    steps.add(&report.steps);
    *warnings = report.warnings;
    let site = report.result?;

    steps.next("store");
    players::store(server, &site, &mut |line| steps.log.line(line))
        .await
        .map_err(|failure| failure.within("the player"))?;
    sites::send(server, &work, &order.project, site).await
}
