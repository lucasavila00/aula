//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), and its new files in the bucket.

use std::sync::Arc;

use aula_cloud_build::{BuildFailure, Commit, Event, build};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::jobs::{BuildWork, Job, JobId};
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::stored::SiteFile;
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::PgConnection;

use crate::steps::Steps;
use crate::versions::take_link_ids;
use crate::{GitBuild, players, sites};

/// The work of a build.
pub struct Making {
    id: JobId,
    project: ProjectId,
    commit: CommitId,
    /// The warnings of its check.
    warnings: Vec<Finding>,
    /// Its site file with the hash of it, after its work.
    site: Option<(String, SiteFile)>,
}

impl Making {
    pub fn new(job: &Job, build: &BuildWork) -> Self {
        let (project, commit) = (job.project.clone(), build.commit.clone());
        Self { id: job.id, project, commit, warnings: Vec::new(), site: None }
    }

    /// Makes the site.
    pub async fn work(
        &mut self,
        server: &Arc<GitBuild>,
        steps: &mut Steps,
    ) -> Result<(), BuildFailure> {
        let Self { id, project, commit, warnings, .. } = self;
        self.site = Some(make(server, *id, project, commit, steps, warnings).await?);
        Ok(())
    }

    /// The warnings of its check, when it ran.
    pub fn warnings(&self) -> &[Finding] {
        &self.warnings
    }

    /// Gives the project the link ids of its videos ([`take_link_ids`]).
    pub async fn take_link_ids(
        &self,
        change: &mut PgConnection,
    ) -> Result<Result<(), Vec<Finding>>, Failure> {
        let (_, site) = self.site.as_ref().ok_or("a build that passed has no site")?;
        take_link_ids(change, &self.project, site).await
    }

    /// Writes the site in the row of `builds`.
    pub async fn end(&self, change: &mut PgConnection, id: JobId) -> Result<(), Failure> {
        let site = self.site.as_ref().map(|(hash, _)| hash.as_str());
        sqlx::query!("UPDATE builds SET site = $1 WHERE job = $2", site, id.key())
            .execute(change)
            .await?;
        Ok(())
    }
}

/// Makes the build of the job `id`, of the commit `of` of `project`: its site file, with the hash of it. Everything that its players ask for is in the bucket
/// then. `warnings` gets the warnings of its check.
async fn make(
    server: &Arc<GitBuild>,
    id: JobId,
    project: &ProjectId,
    of: &CommitId,
    steps: &mut Steps,
    warnings: &mut Vec<Finding>,
) -> Result<(String, SiteFile), BuildFailure> {
    let work = server.work()?;
    let git = server.repositories.command(project.repository());
    let git = git
        .ok_or_else(|| BuildFailure::stopped("the project has no git repository on the server"))?;
    let (repositories, id_of_git, commit) =
        (server.repositories.clone(), project.repository().clone(), of.clone());
    let message = work.blocking(move || {
        let repository = repositories.read(&id_of_git)?;
        let commit = repository.map(|repository| repository.commit(&commit)).transpose()?;
        Ok(commit.flatten().map(|commit| commit.message).unwrap_or_default())
    });
    let message = message.await?;
    let subject = message.lines().next().unwrap_or_default();
    let secret = server.speech.of_build(id);
    let secret = secret.map_err(|error| BuildFailure::stopped(causes(&*error)))?;
    let speech = secret.as_ref().map(|secret| secret.url(server.port)).transpose();
    let speech = speech.map_err(|error| BuildFailure::stopped(causes(&error)))?;
    let commit = Commit { git, id: of.as_str(), subject, speech };
    let report = build(&server.install, commit, &work, |event| match event {
        Event::Started(step) => steps.next(step.name()),
        Event::Line(line) => steps.log.line(line),
    });
    let report = report.await;
    *warnings = report.warnings;
    let site = report.result?;

    steps.next("store");
    players::store(server, &site, &mut |line| steps.log.line(line))
        .await
        .map_err(|failure| failure.within("the player"))?;
    sites::send(server, &work, project, site).await
}
