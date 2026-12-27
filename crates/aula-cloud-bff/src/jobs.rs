//! The job that a person or an agent names by its number: who can read it, and its page. `aula_cloud_store::jobs` stops it,
//! retries it and moves it.

use aula_cloud_contract::{BUILD, BuildPath};
use aula_cloud_store::jobs::{Job, JobId, JobKind};
use aula_cloud_store::projects::{Owner, Project, Unarchived};

use crate::answer::Failure;
use crate::levels::Reader;
use crate::pages::downloads::download_href;
use crate::server::Server;

/// A job of a project that the person can read.
pub struct ReadJob {
    pub job: Job,
    pub project: Project,
}

impl ReadJob {
    /// The project, when it is not archived, for what makes a new job. Or why it makes none.
    pub fn unarchived(&self) -> Result<Unarchived<Project>, String> {
        let open = Owner::of(self.project.clone()).open();
        open.ok_or_else(|| format!("the project {} is archived", self.project.path()))
    }
}

impl Server {
    /// The job with the number `number`, when one of `readers` can read its project. A number is easy to guess: a job of
    /// another project has the same answer as no job.
    pub async fn job(
        &self,
        number: i64,
        readers: &[Reader],
    ) -> Result<Result<ReadJob, String>, Failure> {
        if let Some(job) = self.store.job(JobId::of(number)).await? {
            for reader in readers {
                let projects = self.readable_projects(reader).await?;
                if let Some(project) = projects.into_iter().find(|one| one.id == job.project) {
                    return Ok(Ok(ReadJob { job, project }));
                }
            }
        }
        Ok(Err(format!("there is no job {number} in the projects that you can read")))
    }

    /// The page with the state and the result of `job` of `project`.
    pub async fn job_href(&self, project: &Project, job: &Job) -> Result<String, Failure> {
        match &job.kind {
            JobKind::Build(work) => {
                let build = self.store.build(job.id).await?;
                let build = build.ok_or_else(|| format!("the job {} has no build", job.id))?;
                let path = BuildPath {
                    org: project.org.to_string(),
                    address: project.address.to_string(),
                    commit: work.commit.to_string(),
                    n: build.n,
                };
                Ok(BUILD.href(&path, &()))
            }
            JobKind::Export(_) => Ok(download_href(project, job.id)),
        }
    }
}
