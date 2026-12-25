//! `/git/<address>.git`: the git server of the app (`crates/aula-git-server`), with the tokens of
//! the tool `remote`.

use std::io;
use std::sync::Arc;

use aula_cloud_contract::FilePath;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::random;
use aula_diagnostic::causes;
use aula_git_server::{Access, Head, Host, Permission, Push, RepositoryId};
use axum::Router;
use axum::extract::Request;
use axum::response::Response;
use tower::ServiceExt as _;

use crate::answer::Failure;
use crate::pages::WebApp;
use crate::server::Server;
use crate::session::id_of;
use crate::sign_in::Renewed;

/// The answer of a path of git.
pub async fn answer(app: WebApp, (): (), request: Request, _: FilePath) -> Response {
    let Ok(answer) = app.git.oneshot(request).await;
    answer
}

/// The git server.
pub fn router(server: &Arc<Server>) -> io::Result<Router> {
    aula_git_server::router(server.git_build.repositories.clone(), Git(server.clone()))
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
        self.0.git_build.heads(&ProjectId::of(repository.clone())).await.map_err(io::Error::other)
    }

    async fn pushed(&self, push: Push) -> Vec<String> {
        // Git has the commit: the push passed. The start of the server or Retry does what this did not.
        self.0.git_build.pushed(&push).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: the push to {}: {}", push.repository, causes(&*failure));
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
            .execute(&self.store.database)
            .await?;
        sqlx::query!(
            "INSERT INTO git_tokens (id, sign_in, project, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')",
            id,
            sign_in,
            project.id.key(),
        )
        .execute(&self.store.database)
        .await?;
        Ok(token)
    }

    async fn git_access(
        self: &Arc<Self>,
        address: &str,
        token: Option<&str>,
    ) -> Result<Access, Failure> {
        // Also for an admin: a clone is the start of a push.
        let Some(owner) = self.store.owner(address).await? else { return Ok(Access::Missing) };
        let Some(token) = token else { return Ok(Access::Expired) };
        let Some(project) = owner.open() else { return Ok(Access::Archived) };
        let id = id_of(token);
        let sign_in = sqlx::query_scalar!(
            "SELECT sign_in FROM git_tokens WHERE id = $1 AND project = $2 AND expires_at > now()",
            id,
            project.id.key(),
        )
        .fetch_optional(&self.store.database)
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
}
