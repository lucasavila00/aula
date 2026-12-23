//! `/git/<repository>.git`: the git server of the app (`crates/aula-git-server`), with the tokens of
//! the tool `remote`, and what follows a push.

use std::io;
use std::sync::Arc;

use aula_git_server::{Access, Host, Permission, Push, RepositoryId};
use axum::Router;

use crate::answer::Failure;
use crate::builds::{self, Pushed};
use crate::pages::view::reading;
use crate::server::Server;
use crate::session::{id_of, now, random};
use crate::sign_in::Renewed;

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";
/// How long a token of `remote` works: one hour.
const TOKEN_SECONDS: i64 = 3600;

/// The routes of git.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    aula_git_server::router(server.repositories.clone(), Git(server.clone()))
}

#[derive(Clone)]
struct Git(Arc<Server>);

impl Host for Git {
    async fn access(&self, repository: &RepositoryId, token: &str) -> Access {
        self.0.git_access(repository, token).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: {failure}");
            Access::Unknown("aula-cloud failed: its log has the error".to_owned())
        })
    }

    async fn pushed(&self, push: Push) {
        // Git has the commit: the push passed. The start of the server does what this did not.
        if let Err(failure) = self.0.pushed(&push).await {
            eprintln!("aula-cloud error: the push to {}: {failure}", push.repository);
        }
    }
}

impl Server {
    /// A new write token of a repository: a key of a sign-in.
    pub async fn git_token(
        &self,
        repository: &RepositoryId,
        sign_in: i64,
    ) -> Result<String, Failure> {
        let (token, now) = (random()?, now()?);
        let (id, repository, expires_at) =
            (id_of(&token), repository.as_str(), now + TOKEN_SECONDS);
        sqlx::query!("DELETE FROM git_tokens WHERE expires_at <= ?", now)
            .execute(&self.database)
            .await?;
        sqlx::query!(
            "INSERT INTO git_tokens (id, sign_in, repository, expires_at) VALUES (?, ?, ?, ?)",
            id,
            sign_in,
            repository,
            expires_at,
        )
        .execute(&self.database)
        .await?;
        Ok(token)
    }

    async fn git_access(
        self: &Arc<Self>,
        repository: &RepositoryId,
        token: &str,
    ) -> Result<Access, Failure> {
        if self.archived().await?.contains(repository.as_str()) {
            return Ok(Access::Archived);
        }
        let (id, repository, now) = (id_of(token), repository.as_str(), now()?);
        let sign_in = sqlx::query_scalar!(
            "SELECT sign_in FROM git_tokens WHERE id = ? AND repository = ? AND expires_at > ?",
            id,
            repository,
            now,
        )
        .fetch_optional(&self.database)
        .await?;
        let Some(sign_in) = sign_in else { return Ok(Access::Expired) };
        Ok(match self.renew(sign_in).await? {
            Renewed::Signed(person) => {
                Access::Granted { email: person.user, permission: Permission::Write }
            }
            Renewed::Ended => Access::Expired,
            Renewed::Unavailable => Access::Unknown(self.try_again().to_string()),
        })
    }

    /// Git moved a draft: a new one gets its name, and its commit gets a build.
    async fn pushed(self: &Arc<Self>, push: &Push) -> Result<(), Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(()) };
        if push.old.is_none() {
            self.name_draft(&push.repository, draft).await?;
        }
        let pushed = Pushed {
            repository: push.repository.clone(),
            branch: draft.to_owned(),
            commit: push.new.clone(),
            person: push.by.clone(),
        };
        builds::accept(self, pushed).await
    }

    /// Does what follows a push or a publish for each branch that misses it: a crash can lose it. Call it
    /// at the start.
    pub async fn take_lost_pushes(self: &Arc<Self>) -> Result<(), Failure> {
        let archived = self.archived().await?;
        for repository in reading(|| self.repositories.ids())? {
            if archived.contains(repository.as_str()) {
                continue;
            }
            let names = self.draft_names(repository.as_str()).await?;
            let Some(project) = self.project(&repository, String::new())? else { continue };
            if let Some(version) = project.versions()?.first() {
                let builds = self.builds_of(repository.as_str(), version.commit.as_str()).await?;
                if builds.is_empty() {
                    let (source, main) = (&version.source, &version.commit);
                    builds::copy_to_main(self, &repository, source, main).await?;
                }
            }
            for (branch, commit) in project.refs.branches().filter(|(branch, _)| *branch != "main")
            {
                if !names.contains_key(branch) {
                    self.name_draft(&repository, branch).await?;
                }
                if !self.builds_of(repository.as_str(), commit.as_str()).await?.is_empty() {
                    continue;
                }
                // The committer of a pushed commit is the person who pushed it.
                let Some(head) = reading(|| project.commit(commit))? else { continue };
                let pushed = Pushed {
                    repository: repository.clone(),
                    branch: branch.to_owned(),
                    commit: commit.clone(),
                    person: head.committer.email,
                };
                builds::accept(self, pushed).await?;
            }
        }
        Ok(())
    }

    /// Names a new draft from the subject of its first new commit: the oldest commit on its first
    /// parents that no other branch has. A draft that has a name keeps it.
    async fn name_draft(&self, repository: &RepositoryId, draft: &str) -> Result<(), Failure> {
        let first = reading(|| {
            let repository = self.repositories.read(repository)?;
            repository.map_or(Ok(None), |repository| repository.first_new(draft))
        })?;
        let subject = first.as_ref().and_then(|first| first.message.lines().next());
        let name = subject.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(draft);
        let repository = repository.as_str();
        sqlx::query!(
            "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
            repository,
            draft,
            name,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }
}
