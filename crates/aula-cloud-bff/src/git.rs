//! `/git/<address>.git`: git for the persons, with the tokens of the tool `remote`. This server checks the token and the
//! project. Then the request goes to the git + build server and its answer comes back, each as a stream.

use std::fmt;
use std::sync::Arc;

use aula_cloud_contract::FilePath;
use aula_cloud_s2s_contract::{Exchange, is_name};
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::random;
use axum::extract::Request;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse as _, Response};

use crate::answer::Failure;
use crate::git_build::forwarded;
use crate::pages::WebApp;
use crate::projects::Closed;
use crate::server::Server;
use crate::session::id_of;
use crate::sign_in::{Person, Renewed};

/// The URL of the repository at `address`, on the app at the origin `origin`.
pub fn remote(origin: &str, address: impl fmt::Display) -> String {
    format!("{origin}/git/{address}.git")
}

/// Who asks for a repository.
enum Access {
    Granted(Unarchived<Project>, Box<Person>),
    /// No valid token for this address. It is the same for an address with no project, and for an archived project that
    /// the person cannot read: the answer does not say which.
    NoToken,
    /// The person reads the archived project.
    Archived,
    /// The issuer is down.
    Unknown,
}

/// The answer of a path of git. git shows a refusal to the person only when it is a line of its protocol, with the status 200.
pub async fn answer(app: WebApp, (): (), request: Request, _: FilePath) -> Response {
    let (method, uri) = (request.method().as_str(), request.uri().clone());
    let found = Exchange::of(method, uri.path(), uri.query().unwrap_or_default());
    let Some((address, exchange)) = found.filter(|(address, _)| is_name(address)) else {
        return (StatusCode::NOT_FOUND, "not a git URL of aula-cloud").into_response();
    };
    let refuse = |message: &str| {
        let line = format!("ERR {message}\n");
        let kind = [
            (header::CONTENT_TYPE, exchange.content_type()),
            (header::CACHE_CONTROL, "no-cache".to_owned()),
        ];
        // A line of git starts with its length, these four digits too.
        (kind, format!("{:04x}{line}", line.len() + 4)).into_response()
    };
    let server = &app.server;
    let set_token = format!(
        "git config http.{}/git/.extraHeader \"Authorization: Bearer <the new token>\"",
        server.settings.app_url.url
    );
    let Ok(token) = token(request.headers()) else {
        return refuse(&format!(
            "this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the address \"{address}\", then run: {set_token} (it replaces the old one), and do not also pass -c"
        ));
    };
    let access = match server.git_access(address, token).await {
        Ok(access) => access,
        Err(failure) => return refuse(&failure.told().1),
    };
    let (project, person) = match access {
        Access::Granted(project, person) => (project, person),
        Access::NoToken => {
            return refuse(&format!(
                "the aula-cloud token of this clone expired or is not for this address. Call the tool remote of aula-cloud with the address \"{address}\", then run: {set_token}"
            ));
        }
        Access::Archived => return refuse(&format!("the repository {address} is archived")),
        Access::Unknown => return refuse(&server.try_again().to_string()),
    };
    let rest = uri.path().split_once(".git/").map_or("", |(_, rest)| rest);
    match server.git.git(&project.id, rest, &person, request).await {
        Ok(answer) => forwarded(answer),
        Err(failure) => refuse(&failure.told().1),
    }
}

/// The request has two tokens.
struct TwoTokens;

/// The token of a request: `Bearer <token>`.
fn token(headers: &HeaderMap) -> Result<Option<&str>, TwoTokens> {
    // A proxy can join two headers with a comma. A token has no comma.
    let all = headers.get_all(header::AUTHORIZATION).iter();
    let mut all = all.flat_map(|value| value.to_str().unwrap_or_default().split(','));
    let (first, None) = (all.next(), all.next()) else { return Err(TwoTokens) };
    let bearer = first.and_then(|first| first.trim().split_once(' '));
    let bearer = bearer.filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"));
    Ok(bearer.map(|(_, token)| token.trim()).filter(|token| !token.is_empty()))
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

    /// The token comes first: with no valid token, the state of `address` changes nothing in the answer.
    async fn git_access(
        self: &Arc<Self>,
        address: &str,
        token: Option<&str>,
    ) -> Result<Access, Failure> {
        let Some(token) = token else { return Ok(Access::NoToken) };
        let id = id_of(token);
        let token = sqlx::query!(
            r#"SELECT sign_in, project AS "project: ProjectId" FROM git_tokens
               WHERE id = $1 AND expires_at > now()"#,
            id,
        )
        .fetch_optional(&self.store.database)
        .await?;
        let Some(token) = token else { return Ok(Access::NoToken) };
        let person = match self.renew(token.sign_in).await? {
            Renewed::Signed(person) => person,
            Renewed::Ended => return Ok(Access::NoToken),
            Renewed::Unavailable => return Ok(Access::Unknown),
        };
        // Also for an admin, an archived project is closed: a clone is the start of a push.
        Ok(match self.unarchived(address, person.in_chat()).await? {
            Ok(project) if project.id == token.project => {
                Access::Granted(project, Box::new(person))
            }
            Err(Closed::Archived) => Access::Archived,
            Ok(_) | Err(Closed::Missing) => Access::NoToken,
        })
    }
}
