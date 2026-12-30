//! `/<org>/git/<address>.git`: git for the persons, with the tokens of the tool `remote`. This server checks the token and the
//! project. Then the request goes to the git + build server and its answer comes back, each as a stream.

use std::sync::Arc;

use aula_cloud_contract::{GIT, GitPath, Right};
use aula_cloud_s2s_contract::{Exchange, Service, Step, is_name};
use aula_cloud_store::orgs::Org;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::random;
use axum::extract::Request;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse as _, Response};

use crate::answer::Failure;
use crate::git_build::forwarded;
use crate::limits::no_build;
use crate::pages::WebApp;
use crate::projects::Closed;
use crate::roles::{Allowed, Member};
use crate::server::Server;
use crate::session::id_of;
use crate::sign_in::Renewed;

/// The URL of the repository of `project`, on the app at the origin `origin`.
pub fn remote(origin: &str, project: &Project) -> String {
    let (org, path) = (project.org.to_string(), format!("{}.git", project.address));
    format!("{origin}{}", GIT.href(&GitPath { org, path }))
}

/// The setting of git that sends the token of a clone to each repository of the organization at `org`, and to nothing else.
pub fn header_setting(origin: &str, org: &str) -> String {
    let folder = GIT.href(&GitPath { org: org.to_owned(), path: String::new() });
    format!("http.{origin}{folder}.extraHeader")
}

/// Who asks for a repository.
enum Access {
    Granted(Box<(Unarchived<Project>, Member)>),
    /// No valid token for this address. It is the same for an address with no project, and for an archived project that
    /// the person cannot read: the answer does not say which.
    NoToken,
    /// The person reads the archived project.
    Archived,
    /// The issuer is down.
    Unknown,
}

/// The answer of a path of git. git shows a refusal to the person only when it is a line of its protocol, with the status 200.
pub async fn answer(app: WebApp, org: Option<Org>, request: Request, path: GitPath) -> Response {
    let (method, uri) = (request.method().as_str(), request.uri().clone());
    // What is after the address of the organization.
    let rest = uri.path().match_indices('/').nth(1).map_or("", |(at, _)| &uri.path()[at..]);
    let found = Exchange::of(method, rest, uri.query().unwrap_or_default());
    let Some((address, exchange)) = found.filter(|(address, _)| is_name(address)) else {
        return (StatusCode::NOT_FOUND, "not a git URL of aula-cloud").into_response();
    };
    // The start of the line of a refusal. After it sent the commits, git reads only the error channel, 3.
    let start = match exchange {
        Exchange { service: Service::ReceivePack, step: Step::Result } => "\u{3}",
        _ => "ERR ",
    };
    let refuse = |message: &str| {
        let line = format!("{start}{message}\n");
        let kind = [(header::CONTENT_TYPE, exchange.content_type())];
        // A line of git starts with its length, these four digits too.
        (kind, format!("{:04x}{line}", line.len() + 4)).into_response()
    };
    let server = &app.server;
    // The setting must have the address that this clone uses, also when it is an old one.
    let named = format!("{}/{address}", path.org);
    let set_token = format!(
        "git config {} \"Authorization: Bearer <the new token>\"",
        header_setting(&server.config.app_url.url, &path.org)
    );
    let Ok(token) = token(request.headers()) else {
        return refuse(&format!(
            "this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the address \"{named}\", then run: {set_token} (it replaces the old one), and do not also pass -c"
        ));
    };
    let access = match server.git_access(org.as_ref(), address, token).await {
        Ok(access) => access,
        Err(failure) => return refuse(&failure.told().1),
    };
    let (project, member) = match access {
        Access::Granted(granted) => *granted,
        Access::NoToken => {
            return refuse(&format!(
                "the aula-cloud token of this clone expired or is not for this address. Call the tool remote of aula-cloud with the address \"{named}\", then run: {set_token}"
            ));
        }
        Access::Archived => return refuse(&format!("the repository {named} is archived")),
        Access::Unknown => return refuse(&server.try_again().to_string()),
    };
    // Git asks for the refs before it sends the commits, so a refused push sends nothing.
    if exchange.service == Service::ReceivePack {
        // The role can change after the person got the token. A reader still clones with it.
        if let Err(why) = member.allow(Right::Push) {
            return refuse(&why);
        }
        match no_build(server, &server.store.settings.now(), &member.person).await {
            Ok(None) => {}
            Ok(Some(why)) => return refuse(&why),
            Err(failure) => return refuse(&failure.told().1),
        }
    }
    let rest = uri.path().split_once(".git/").map_or("", |(_, rest)| rest);
    match server.git.git(&project.id, rest, &member.person, request).await {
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
    /// A new write token of the repository of a project: a key of the sign-in of `by`. It works for one hour.
    pub async fn git_token(
        &self,
        by: &Allowed,
        project: &Unarchived<Project>,
    ) -> Result<String, Failure> {
        let token = random()?;
        let id = id_of(&token);
        sqlx::query!("DELETE FROM git_tokens WHERE expires_at <= now()")
            .execute(&self.store.database)
            .await?;
        sqlx::query!(
            "INSERT INTO git_tokens (id, sign_in, project, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')",
            id,
            by.person.sign_in,
            project.id.key(),
        )
        .execute(&self.store.database)
        .await?;
        Ok(token)
    }

    /// The token comes first: with no valid token, the state of `address` changes nothing in the answer.
    async fn git_access(
        self: &Arc<Self>,
        org: Option<&Org>,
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
        let member = match org {
            Some(org) => self.member(org, &person).await?,
            None => None,
        };
        let Some(member) = member else { return Ok(Access::NoToken) };
        // Also for an organization admin, an archived project is closed: a clone is the start of a push.
        Ok(match self.unarchived(address, &member.reader()).await? {
            Ok(project) if project.id == token.project => {
                Access::Granted(Box::new((project, member)))
            }
            Err(Closed::Archived) => Access::Archived,
            Ok(_) | Err(Closed::Missing) => Access::NoToken,
        })
    }
}
