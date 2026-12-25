//! `/git/<address>.git`: the git server of the app (`crates/aula-git-server`), with the tokens of
//! the tool `remote`, and what follows a push.

use std::io;
use std::sync::Arc;

use aula_cloud_contract::FilePath;
use aula_git_server::{Access, CommitId, Head, Host, Permission, Push, RepositoryId};
use axum::Router;
use axum::extract::Request;
use axum::response::Response;
use tower::ServiceExt as _;

use crate::answer::Failure;
use crate::builds::{self, Pushed};
use crate::pages::WebApp;
use crate::pages::view::reading;
use crate::people::PersonId;
use crate::projects::{Closed, ProjectId, ProjectRow, Unarchived};
use crate::server::Server;
use crate::session::{id_of, now, random};
use crate::sign_in::Renewed;

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";
/// How long a token of `remote` works: one hour.
const TOKEN_SECONDS: i64 = 3600;

/// The answer of a path of git.
pub async fn answer(app: WebApp, (): (), request: Request, _: FilePath) -> Response {
    let Ok(answer) = app.git.oneshot(request).await;
    answer
}

/// The git server.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    aula_git_server::router(server.repositories.clone(), Git(server.clone()))
}

#[derive(Clone)]
struct Git(Arc<Server>);

impl Host for Git {
    async fn access(&self, address: &str, token: Option<&str>) -> Access {
        self.0.git_access(address, token).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: {failure}");
            Access::Unknown("aula-cloud failed: its log has the error".to_owned())
        })
    }

    async fn heads(&self, repository: &RepositoryId) -> io::Result<Vec<Head>> {
        self.0.heads(&ProjectId::of(repository.clone())).await.map_err(io::Error::other)
    }

    async fn pushed(&self, push: Push) {
        // Git has the commit: the push passed. The start of the server does what this did not.
        if let Err(failure) = self.0.pushed(&push).await {
            eprintln!("aula-cloud error: the push to {}: {failure}", push.repository);
        }
    }
}

impl Server {
    /// A new write token of the repository of a project: a key of a sign-in.
    pub async fn git_token(
        &self,
        project: &Unarchived<ProjectRow>,
        sign_in: i64,
    ) -> Result<String, Failure> {
        let (token, now) = (random()?, now()?);
        let (id, expires_at) = (id_of(&token), now + TOKEN_SECONDS);
        sqlx::query!("DELETE FROM git_tokens WHERE expires_at <= ?", now)
            .execute(&self.database)
            .await?;
        sqlx::query!(
            "INSERT INTO git_tokens (id, sign_in, project, expires_at) VALUES (?, ?, ?, ?)",
            id,
            sign_in,
            project.id,
            expires_at,
        )
        .execute(&self.database)
        .await?;
        Ok(token)
    }

    async fn git_access(
        self: &Arc<Self>,
        address: &str,
        token: Option<&str>,
    ) -> Result<Access, Failure> {
        // Also for an admin: a clone is the start of a push.
        let project = self.unarchived(address).await?;
        if matches!(project, Err(Closed::Missing)) {
            return Ok(Access::Missing);
        }
        let Some(token) = token else { return Ok(Access::Expired) };
        let Ok(project) = project else { return Ok(Access::Archived) };
        let (id, now) = (id_of(token), now()?);
        let sign_in = sqlx::query_scalar!(
            "SELECT sign_in FROM git_tokens WHERE id = ? AND project = ? AND expires_at > ?",
            id,
            project.id,
            now,
        )
        .fetch_optional(&self.database)
        .await?;
        let Some(sign_in) = sign_in else { return Ok(Access::Expired) };
        Ok(match self.renew(sign_in).await? {
            Renewed::Signed(person) => Access::Granted {
                repository: project.id.repository().clone(),
                person: person.id.key().to_owned(),
                email: person.email,
                permission: Permission::Write,
            },
            Renewed::Ended => Access::Expired,
            Renewed::Unavailable => Access::Unknown(self.try_again().to_string()),
        })
    }

    /// Git moved a draft: a new one gets its name, and its commit gets a build.
    async fn pushed(self: &Arc<Self>, push: &Push) -> Result<(), Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(()) };
        let project = ProjectId::of(push.repository.clone());
        if push.old.is_none() {
            self.name_draft(&project, draft).await?;
        }
        let pushed = Pushed {
            project,
            branch: draft.to_owned(),
            commit: push.new.clone(),
            person: PersonId::of(push.by.clone()),
            first: push.old.is_none(),
        };
        builds::accept(self, pushed).await
    }

    /// Does what follows a push or a publish for each branch that misses it: a crash can lose it. Call it
    /// at the start.
    pub async fn take_lost_pushes(self: &Arc<Self>) -> Result<(), Failure> {
        for row in self.unarchived_projects().await? {
            let Some(project) = row.open(self)? else { continue };
            let id = &project.id;
            let names = self.draft_names(id).await?;
            if let Some(version) = project.versions()?.first() {
                let builds = self.builds_of(id, version.commit.as_str()).await?;
                if builds.is_empty() {
                    let (source, main) = (&version.source, &version.commit);
                    if let Some(person) = self.person_of(&version.published_by, main).await? {
                        let draft = &version.draft;
                        builds::copy_to_main(self, &project, source, main, draft, &person).await?;
                    }
                }
            }
            for (branch, commit) in project.refs.branches().filter(|(branch, _)| *branch != "main")
            {
                let first = !names.contains_key(branch);
                if first {
                    self.name_draft(id, branch).await?;
                }
                if !self.builds_of(id, commit.as_str()).await?.is_empty() {
                    continue;
                }
                // The committer of a pushed commit is the person who pushed it.
                let Some(head) = reading(|| project.commit(commit))? else { continue };
                let Some(person) = self.person_of(&head.committer.email, commit).await? else {
                    continue;
                };
                let pushed = Pushed {
                    project: id.clone(),
                    branch: branch.to_owned(),
                    commit: commit.clone(),
                    person,
                    first,
                };
                builds::accept(self, pushed).await?;
            }
        }
        Ok(())
    }

    /// The person of a commit that a push or a publish wrote. Git has only the email. The log says when nobody
    /// has it now.
    async fn person_of(&self, email: &str, commit: &CommitId) -> Result<Option<PersonId>, Failure> {
        let person = self.person_with(email).await?;
        if person.is_none() {
            eprintln!(
                "aula-cloud error: the commit {commit} gets no build: nobody has the email {email}"
            );
        }
        Ok(person)
    }

    /// Names a new draft from the subject of its first new commit: the oldest commit on its first
    /// parents that no other branch has. A draft that has a name keeps it.
    async fn name_draft(&self, project: &ProjectId, draft: &str) -> Result<(), Failure> {
        let first = reading(|| {
            let repository = self.repositories.read(project.repository())?;
            repository.map_or(Ok(None), |repository| repository.first_new(draft))
        })?;
        let subject = first.as_ref().and_then(|first| first.message.lines().next());
        let name = subject.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(draft);
        sqlx::query!(
            "INSERT INTO drafts (project, branch, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
            project,
            draft,
            name,
        )
        .execute(&self.database)
        .await?;
        Ok(())
    }
}
