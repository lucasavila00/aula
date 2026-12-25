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

use crate::activity::Actor;
use crate::answer::Failure;
use crate::builds::{self, Cause};
use crate::pages::WebApp;
use crate::people::PersonId;
use crate::projects::{Project, ProjectId, Unarchived};
use crate::records::build_name;
use crate::server::Server;
use crate::session::{id_of, random};
use crate::sign_in::Renewed;

/// The start of the ref of a draft.
const BRANCH: &str = "refs/heads/";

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

    async fn pushed(&self, push: Push) -> Vec<String> {
        // Git has the commit: the push passed. The start of the server or Retry does what this did not.
        self.0.pushed(&push).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: the push to {}: {failure}", push.repository);
            Vec::new()
        })
    }
}

impl Server {
    /// A new write token of the repository of a project: a key of a sign-in. It works for one hour.
    pub async fn git_token(
        &self,
        project: &Unarchived<Project>,
        sign_in: i64,
    ) -> Result<String, Failure> {
        let token = random()?;
        let id = id_of(&token);
        sqlx::query!("DELETE FROM git_tokens WHERE expires_at <= now()")
            .execute(&self.database)
            .await?;
        sqlx::query!(
            "INSERT INTO git_tokens (id, sign_in, project, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')",
            id,
            sign_in,
            project.id.key(),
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
        let Some(owner) = self.owner(address).await? else { return Ok(Access::Missing) };
        let Some(token) = token else { return Ok(Access::Expired) };
        let Some(project) = owner.open() else { return Ok(Access::Archived) };
        let id = id_of(token);
        let sign_in = sqlx::query_scalar!(
            "SELECT sign_in FROM git_tokens WHERE id = $1 AND project = $2 AND expires_at > now()",
            id,
            project.id.key(),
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

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(self: &Arc<Self>, push: &Push) -> Result<Vec<String>, Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(Vec::new()) };
        let project = ProjectId::of(push.repository.clone());
        let Some((draft, new)) = self.set_draft(&project, draft).await? else {
            return Ok(Vec::new());
        };
        // It was archived after the push.
        let Some(project) = self.unarchived_now(&project).await? else { return Ok(Vec::new()) };
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let cause = if new { Cause::Created } else { Cause::Moved };
        let started =
            builds::first_build(self, &project, &draft, Actor::agent(&person), cause).await?;
        let mut lines = Vec::new();
        if started {
            let build = build_name(&project.address, draft.head.as_str(), 1);
            lines.push(format!("Build {build} started. Call list until it shows links or errors."));
        }
        lines.push("Draft page, for the person to review when the build passed:".to_owned());
        lines.push(format!("  {}", self.draft_link(&project.address, &draft.branch)));
        Ok(lines)
    }

    /// Does what a stop of the server between git and the database lost. Call it at the start. A project whose repository
    /// is missing or broken does not stop the others: the log has its error.
    pub async fn follow_git(self: &Arc<Self>) -> Result<(), Failure> {
        for project in self.projects().await? {
            if let Err(failure) = self.follow_project(&project).await {
                eprintln!("aula-cloud error: the project {}: {failure}", project.address);
            }
        }
        Ok(())
    }

    /// Gives each draft its row from its head, and a build when the head has none. Gives each version that has no row its
    /// row.
    async fn follow_project(
        self: &Arc<Self>,
        Project { id, address, .. }: &Project,
    ) -> Result<(), Failure> {
        // An archived project gets no build.
        let open = self.unarchived_now(id).await?;
        let lost = |commit: &CommitId, why: &str| {
            eprintln!("aula-cloud error: the commit {commit} of {address} has no build: {why}");
        };
        let nobody = "nobody has the email of its person. A person can retry it";
        let refs = self.git.refs(id).await?;
        for (branch, _) in refs.branches() {
            let Some((draft, new)) = self.set_draft(id, branch).await? else { continue };
            let Some(project) = &open else { continue };
            if !self.builds_of(id, draft.head.as_str()).await?.is_empty() {
                continue;
            }
            // Git has only the email of the person.
            let person = match &draft.pushed_by {
                Some(email) => self.person_with(email).await?,
                None => None,
            };
            let Some(person) = person else {
                lost(&draft.head, nobody);
                continue;
            };
            let cause = if new { Cause::Created } else { Cause::Moved };
            builds::first_build(self, project, &draft, Actor::agent(&person), cause).await?;
        }
        let known = self.versions(id).await?;
        for version in self.git.versions(id).await?.iter().rev() {
            if known.iter().any(|one| one.commit == version.commit) {
                continue;
            }
            let Some(person) = self.person_with(&version.published_by).await? else {
                lost(&version.commit, nobody);
                continue;
            };
            let by = Actor::web(&person);
            if let Err(why) = builds::copy_to_main(self, id, version, by, Cause::Moved).await? {
                lost(&version.commit, &why);
            }
        }
        Ok(())
    }
}
