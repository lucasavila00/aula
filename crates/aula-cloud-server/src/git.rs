//! `/git/<address>.git`: the git server of the app (`crates/aula-git-server`), with the tokens of
//! the tool `remote`, and what follows a push.

use std::io;
use std::sync::Arc;

use aula_cloud_contract::FilePath;
use aula_git_server::{Access, Head, Host, Permission, Push, RepositoryId};
use axum::Router;
use axum::extract::Request;
use axum::response::Response;
use tower::ServiceExt as _;

use crate::activity::Actor;
use crate::answer::Failure;
use crate::builds::{self, Cause};
use crate::pages::WebApp;
use crate::pages::view::{Project, reading};
use crate::people::PersonId;
use crate::projects::{ProjectId, Unarchived};
use crate::records::build_name;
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

    async fn pushed(&self, push: Push) -> Vec<String> {
        // Git has the commit: the push passed. The start of the server or Retry does what this did not.
        self.0.pushed(&push).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: the push to {}: {failure}", push.repository);
            Vec::new()
        })
    }
}

impl Server {
    /// A new write token of the repository of a project: a key of a sign-in.
    pub async fn git_token(
        &self,
        project: &Unarchived<Project>,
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
        let Some(owner) = self.owner(address).await? else { return Ok(Access::Missing) };
        let Some(token) = token else { return Ok(Access::Expired) };
        let Some(project) = owner.open() else { return Ok(Access::Archived) };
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

    /// Does what follows a push. It gives what git shows to the agent that pushed: the build that started, and the
    /// page for the person. `mcp/instructions.txt` says the same next steps.
    pub async fn pushed(self: &Arc<Self>, push: &Push) -> Result<Vec<String>, Failure> {
        let Some(draft) = push.reference.strip_prefix(BRANCH) else { return Ok(Vec::new()) };
        let project = ProjectId::of(push.repository.clone());
        // It was archived after the push.
        let Some(project) = self.unarchived_now(&project).await? else { return Ok(Vec::new()) };
        // The tool `remote` gave the token of the push.
        let person = PersonId::of(push.by.clone());
        let started =
            builds::follow(self, &project, draft, Actor::agent(&person), Cause::Moved).await??;
        let mut lines = Vec::new();
        if started {
            let build = build_name(&project.address, push.new.as_str(), 1);
            lines.push(format!("Build {build} started. Call list until it shows links or errors."));
        }
        lines.push("Draft page, for the person when the build passed with no warnings:".to_owned());
        lines.push(format!("  {}", self.draft_link(&project.address, draft)));
        Ok(lines)
    }

    /// Does what follows a push or a publish for each branch whose head has no build: a crash can lose it. Call it
    /// at the start.
    pub async fn follow_lost(self: &Arc<Self>) -> Result<(), Failure> {
        for row in self.unarchived_projects().await? {
            let Some(project) = row.open(self)? else { continue };
            for (branch, head) in project.refs.branches() {
                if !self.builds_of(&project.id, head.as_str()).await?.is_empty() {
                    continue;
                }
                let lost = |why: &str| {
                    eprintln!(
                        "aula-cloud error: the commit {head} of {} has no build: {why}",
                        project.address
                    );
                };
                // Git has only the email of the person. The author of a version is who published it, and the
                // committer of a pushed commit is who pushed it.
                let Some(commit) = reading(|| project.commit(head))? else { continue };
                let main = branch == "main";
                let email = if main { &commit.author.email } else { &commit.committer.email };
                let Some(person) = self.person_with(email).await? else {
                    lost(&format!("nobody has the email {email}. A person can retry it"));
                    continue;
                };
                let by = if main { Actor::web(&person) } else { Actor::agent(&person) };
                if let Err(why) = builds::follow(self, &project, branch, by, Cause::Moved).await? {
                    lost(&why);
                }
            }
        }
        Ok(())
    }
}
