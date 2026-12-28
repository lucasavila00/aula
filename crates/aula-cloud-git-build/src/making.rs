//! Makes a build: the site with the build runner (`crates/aula-cloud-build`), and its new files in the bucket.

use std::sync::Arc;

use aula_cloud_build::{BuildFailure, Commit, Event, build};
use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::stored::SiteFile;
use aula_cloud_store::tasks::{BuildInput, TaskId};
use aula_contract::Finding;
use aula_diagnostic::causes;
use sqlx::PgConnection;

use crate::steps::Steps;
use crate::versions::take_link_ids;
use crate::{GitBuild, players, sites};

/// The work of a build.
pub struct Making {
    id: TaskId,
    run: RunId,
    project: ProjectId,
    commit: CommitId,
    /// The first line of the message of the commit.
    subject: String,
    /// The warnings of its check.
    warnings: Vec<Finding>,
    /// Its site file with the hash of it, after its work.
    site: Option<(String, SiteFile)>,
}

impl Making {
    pub fn new(run: &Run, build: &BuildInput) -> Self {
        Self {
            id: run.task.id,
            run: run.id,
            project: run.task.project.clone(),
            commit: build.commit.clone(),
            subject: build.subject.clone(),
            warnings: Vec::new(),
            site: None,
        }
    }

    /// Makes the site. Everything that its players ask for is in the bucket then.
    pub async fn work(
        &mut self,
        server: &Arc<GitBuild>,
        steps: &mut Steps,
    ) -> Result<(), BuildFailure> {
        let work = server.work()?;
        let git = server.repositories.command(self.project.repository());
        let git = git.ok_or_else(|| {
            BuildFailure::stopped("the project has no git repository on the server")
        })?;
        let secret = server.speech.of_build(self.run);
        let secret = secret.map_err(|error| BuildFailure::stopped(causes(&*error)))?;
        let speech = secret.as_ref().map(|secret| secret.url(server.port)).transpose();
        let speech = speech.map_err(|error| BuildFailure::stopped(causes(&error)))?;
        let commit = Commit { git, id: self.commit.as_str(), subject: &self.subject, speech };
        let report = build(&server.install, commit, &work, |event| match event {
            Event::Started(step) => steps.next(step.name()),
            Event::Line(line) => steps.log.line(line),
        });
        let report = report.await;
        self.warnings = report.warnings;
        let site = report.result?;

        steps.next("store");
        players::store(server, &site, &mut |line| steps.log.line(line))
            .await
            .map_err(|failure| failure.within("the player"))?;
        self.site = Some(sites::send(server, &work, &self.project, site).await?);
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
    pub async fn end(&self, change: &mut PgConnection) -> Result<(), Failure> {
        let site = self.site.as_ref().map(|(hash, _)| hash.as_str());
        sqlx::query!("UPDATE builds SET site = $1 WHERE task = $2", site, self.id.key())
            .execute(change)
            .await?;
        Ok(())
    }
}
