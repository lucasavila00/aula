//! The copies of the repository of a project on GitHub and on GitLab: what the pages show of them, from their rows, and what an
//! organization admin asks for. The git + build server makes the keys and pushes.

use aula_cloud_contract::{CopyState, ProjectCopy, Refusal};
use aula_cloud_rules::s2s::{MakeCopyCall, RemoveCopyCall};
use aula_cloud_rules::{CopyHost, CopyRefusal};
use aula_cloud_store::copies::CopyRowState;
use aula_cloud_store::iso;
use aula_cloud_store::projects::{Project, ProjectId};

use crate::answer::Failure;
use crate::roles::Allowed;
use crate::server::Server;

impl Server {
    /// The copies of a project, for the page of its settings.
    pub async fn copies(&self, project: &ProjectId) -> sqlx::Result<Vec<ProjectCopy>> {
        let copies = self.store.copies(project).await?.into_iter();
        let shown = copies.map(|copy| ProjectCopy {
            page: copy.host.page(&copy.repository),
            key_page: copy.host.key_page(&copy.repository),
            host: copy.host,
            repository: copy.repository,
            public_key: copy.public_key,
            state: match copy.state {
                CopyRowState::New => CopyState::New,
                CopyRowState::Waits => CopyState::Waits,
                CopyRowState::Copied(time) => CopyState::Copied { time: iso(time) },
                CopyRowState::Failed { at, output } => CopyState::Failed { time: iso(at), output },
            },
            has_passed: copy.has_passed,
        });
        Ok(shown.collect())
    }

    /// The hosts whose copy of a project is not up to date because its last push failed.
    pub async fn failed_copies(&self, project: &ProjectId) -> sqlx::Result<Vec<CopyHost>> {
        let copies = self.store.copies(project).await?.into_iter();
        let failed = copies.filter(|copy| matches!(copy.state, CopyRowState::Failed { .. }));
        Ok(failed.map(|copy| copy.host).collect())
    }

    /// Makes the key of a new copy on the repository `to` of `host`, or says why not.
    pub async fn make_copy(
        &self,
        project: &Project,
        host: CopyHost,
        to: &str,
        by: &Allowed,
    ) -> Result<Result<(), Refusal>, Failure> {
        let (repository, person) = (project.id.repository().clone(), by.person.id.key().to_owned());
        let made = self.git.call(MakeCopyCall { repository, host, to: to.to_owned(), person });
        Ok(made.await?.map_err(|why| match why {
            CopyRefusal::NoVersion => Refusal::NoVersionToCopy,
            CopyRefusal::WrongRepository => Refusal::WrongRepository { host },
            CopyRefusal::Taken => Refusal::RepositoryTaken,
            CopyRefusal::Overtaken => Refusal::Overtaken,
        }))
    }

    /// Asks for a push to the copy on `host`. Nothing changes when there is no such copy.
    pub async fn copy_now(&self, project: &ProjectId, host: CopyHost) -> sqlx::Result<()> {
        sqlx::query!(
            "UPDATE copies SET change = COALESCE(change, 0) + 1 WHERE project = $1 AND host = $2",
            project.key(),
            host.id(),
        )
        .execute(&self.store.database)
        .await?;
        Ok(())
    }

    /// Removes the copy on `host` and its key. The repository there stays as it is.
    pub async fn remove_copy(
        &self,
        project: &Project,
        host: CopyHost,
        by: &Allowed,
    ) -> Result<(), Failure> {
        let (repository, person) = (project.id.repository().clone(), by.person.id.key().to_owned());
        self.git.call(RemoveCopyCall { repository, host, person }).await
    }
}
