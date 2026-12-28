//! The run that a person or an agent names by its number: who can read it, and its page. `aula_cloud_store::runs` stops it and
//! moves it, and `aula_cloud_store::tasks` retries its build or its download.

use aula_cloud_contract::{BUILD, BuildPath};
use aula_cloud_store::projects::{Owner, Project, Unarchived};
use aula_cloud_store::records::{Build, newest};
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::tasks::TaskKind;

use crate::answer::Failure;
use crate::levels::Reader;
use crate::pages::downloads::download_href;
use crate::server::Server;

/// A run of a project that the person can read.
pub struct ReadRun {
    pub run: Run,
    pub project: Project,
}

impl ReadRun {
    /// The project, when it is not archived, for what makes a new run. Or why it makes none.
    pub fn unarchived(&self) -> Result<Unarchived<Project>, String> {
        let open = Owner::of(self.project.clone()).open();
        open.ok_or_else(|| format!("the project {} is archived", self.project.path()))
    }
}

impl Server {
    /// The run with the number `number`, when one of `readers` can read its project. A number is easy to guess: a run of
    /// another project has the same answer as no run.
    pub async fn run(
        &self,
        number: i64,
        readers: &[Reader],
    ) -> Result<Result<ReadRun, String>, Failure> {
        if let Some(run) = self.store.run(RunId::of(number)).await? {
            for reader in readers {
                let projects = self.readable_projects(reader).await?;
                if let Some(project) = projects.into_iter().find(|one| one.id == run.task.project) {
                    return Ok(Ok(ReadRun { run, project }));
                }
            }
        }
        Ok(Err(format!("there is no run {number} in the projects that you can read")))
    }

    /// The run that the page of a commit offers to retry: the newest of `builds`, when Retry works for the build. An archived
    /// project takes no run.
    pub async fn retry_run(
        &self,
        project: &Project,
        builds: &[Build],
    ) -> Result<Option<i64>, Failure> {
        let Some(newest) = newest(builds).filter(|_| project.archived.is_none()) else {
            return Ok(None);
        };
        let run = self.store.run(newest.run).await?;
        let run = run.ok_or_else(|| format!("there is no run {}", newest.run))?;
        Ok(self.store.can_retry(&run.task).await?.then_some(run.id.key()))
    }

    /// The page with the state of `run` of `project`.
    pub async fn run_href(&self, project: &Project, run: &Run) -> Result<String, Failure> {
        match &run.task.kind {
            TaskKind::Build(input) => {
                let build = self.store.build(run.id).await?;
                let build = build.ok_or_else(|| format!("the run {} has no build", run.id))?;
                let path = BuildPath {
                    org: project.org.to_string(),
                    address: project.address.to_string(),
                    commit: input.commit.to_string(),
                    n: build.n,
                };
                Ok(BUILD.href(&path, &()))
            }
            TaskKind::Download(_) => Ok(download_href(project, run.task.id)),
        }
    }
}
