//! The sign-in of the web app. `/<space>/login` sends the browser to the provider of the space, and `/callback` starts the
//! sign-in (`sign_in.rs`). Its key is a cookie. A browser has one cookie for each provider, so a person can have
//! more than one sign-in at a time.
//!
//! A sign-in that runs has its own cookie, with a name from its `state`: two tabs of a browser can sign in at
//! the same time.

use std::fmt::Write as _;
use std::time::{SystemTime, UNIX_EPOCH};

use aula_cloud_contract::{CALLBACK, SPACES, SignOut, SpacePath};
use aula_cloud_store::random;
use aula_inertia::{Reply, Request, away};
use axum::extract;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use url::form_urlencoded;

use crate::answer::{Failure, found};
use crate::issuer::{Issuer, Pending, Refused, SignInUrl};
use crate::levels::{Entered, Member};
use crate::oauth;
use crate::pages::WebApp;
use crate::pages::view::{View, home};
use crate::sealed::{self, Use};
use crate::server::Server;
use crate::sign_in::{Authentication, Provider};
use crate::spaces::{Space, SpaceManager as _};

/// The start of the name of the cookie of a sign-in. Its value is random.
const SESSION: &str = "aula-session";
/// A browser keeps no cookie for more than 400 days.
const SESSION_SECONDS: i64 = 400 * 24 * 3600;
/// The start of the name of the cookie of a sign-in that runs, from `/login` to `/callback`.
const LOGIN: &str = "aula-login";
const LOGIN_SECONDS: i64 = 600;

/// The value of the cookie of a sign-in that runs, sealed for the `state` of the sign-in.
#[derive(Deserialize, Serialize)]
struct Login {
    /// The address of the space: its provider has the code.
    space: String,
    pending: Pending,
    /// Where the browser goes after the sign-in.
    next: String,
    expires_at: i64,
}

/// `/<space>/login?next=<path>`: sends the browser to the provider of the space.
pub async fn login(
    WebApp { server }: WebApp,
    space: Space,
    request: extract::Request,
    _: SpacePath,
) -> Result<Response, Failure> {
    let (Parts { uri, .. }, _) = request.into_parts();
    let SignInUrl { url, state, pending } = server.authentication.start(&space.provider).await?;
    let mut answer = found(url.as_str())?;
    let next = back_to(&space, parameter(uri.query(), "next").as_deref());
    let space = space.address.to_string();
    let login = Login { space, pending, next, expires_at: now()? + LOGIN_SECONDS };
    let login =
        sealed::seal_value(&server.settings.token_signing_secret, Use::Login, &state, &login)?;
    let name = login_name(&state);
    set_cookie(&server, answer.headers_mut(), &name, &login, &CALLBACK.href(&()), LOGIN_SECONDS)?;
    Ok(answer)
}

/// `/callback?code=…&state=…`: takes the tokens of the code, and starts the sign-in. When the browser has no
/// cookie of this state, or the cookie is late, the state can be of the sign-in of an MCP client.
pub async fn callback(
    WebApp { server }: WebApp,
    (): (),
    request: extract::Request,
    (): (),
) -> Result<Response, Failure> {
    let (Parts { uri, headers, .. }, _) = request.into_parts();
    let query = uri.query();
    let state = parameter(query, "state").unwrap_or_default();
    let secret = &server.settings.token_signing_secret;
    let name = login_name(&state);
    let login: Option<Login> = cookie(&headers, &name)
        .and_then(|login| sealed::open_value(secret, Use::Login, &state, login));
    let opened = now()?;
    let Some(login) = login.filter(|login| login.expires_at > opened) else {
        return oauth::callback(&server, &headers, query).await;
    };
    let Some(Space { provider, .. }) = server.spaces.space(&login.space).await? else {
        return Ok(server.web_app.say(StatusCode::NOT_FOUND, "not found"));
    };
    if let Some(error) = parameter(query, "error") {
        let issuer = &provider.issuer;
        let reason = format!("the sign-in at {issuer} failed: {error}");
        return Ok(server.web_app.say(StatusCode::FORBIDDEN, &reason));
    }
    let Some(code) = parameter(query, "code") else {
        return Ok(server.web_app.say(StatusCode::BAD_REQUEST, "the issuer gave no code"));
    };
    let started = match server.authentication.finish(&provider, code, login.pending).await? {
        Ok(started) => started,
        Err(Refused(reason)) => return Ok(server.web_app.say(StatusCode::FORBIDDEN, &reason)),
    };
    let (session, session_name) = (random()?, session_name(&provider));
    let mut change = server.store.database.begin().await?;
    // The new sign-in of a browser ends the one before it with the same provider.
    if let Some(old) = cookie(&headers, &session_name).map(id_of) {
        sqlx::query!("DELETE FROM sign_ins WHERE cookie = $1", old).execute(&mut *change).await?;
    }
    started.write(&mut change, Some(&id_of(&session))).await?;
    change.commit().await?;
    let mut answer = found(&login.next)?;
    set_cookie(&server, answer.headers_mut(), &session_name, &session, &root(), SESSION_SECONDS)?;
    set_cookie(&server, answer.headers_mut(), &name, "", &CALLBACK.href(&()), 0)?;
    Ok(answer)
}

/// The action **Sign out** of the web app: ends the sign-in of the browser with the provider of the space, then sends the
/// browser to the issuer to sign out there. It comes back to `/`. With an issuer that has no sign-out, it goes to `/` at
/// once.
pub async fn sign_out(
    app: WebApp,
    View { member, .. }: View,
    _: Request,
    _: SignOut,
) -> Result<Reply, Reply> {
    let (server, Member { person, space, .. }) = (&app.server, &*member);
    server.authentication.end(person.sign_in).await?;
    let mut headers = HeaderMap::new();
    set_cookie(server, &mut headers, &session_name(&space.provider), "", &root(), 0)?;
    let end = Issuer::discover(&server.authentication, &space.provider).await?.sign_out();
    Ok(away(end.map_or_else(root, String::from), headers))
}

impl Server {
    /// Who the browser of a request is in `space`.
    pub async fn enter_with_cookie(
        &self,
        space: Space,
        headers: &HeaderMap,
    ) -> Result<Entered, Failure> {
        match self.authentication.session(&space.provider, headers).await? {
            Some(id) => self.enter(space, id).await,
            None => Ok(Entered::Ended),
        }
    }
}

impl Authentication {
    /// The sign-in of the browser of a request with `provider`. The name of the cookie only finds the row: the provider of the
    /// row decides.
    async fn session(
        &self,
        provider: &Provider,
        headers: &HeaderMap,
    ) -> Result<Option<i64>, Failure> {
        let Some(session) = cookie(headers, &session_name(provider)).map(id_of) else {
            return Ok(None);
        };
        let id = sqlx::query_scalar!(
            "SELECT id FROM sign_ins WHERE cookie = $1 AND issuer = $2 AND client = $3",
            session,
            provider.issuer,
            provider.client,
        );
        Ok(id.fetch_optional(&self.database).await?)
    }

    /// Whether the browser of a request has a sign-in with `provider`. It does not ask the provider.
    pub async fn has_session(
        &self,
        provider: &Provider,
        headers: &HeaderMap,
    ) -> Result<bool, Failure> {
        Ok(self.session(provider, headers).await?.is_some())
    }
}

/// The path of the cookies of the sign-ins, and the page after a sign-out: `/`.
fn root() -> String {
    SPACES.href(&(), &())
}

/// The name of the cookie of a sign-in with `provider`.
pub fn session_name(Provider { issuer, client, .. }: &Provider) -> String {
    format!("{SESSION}-{}", &id_of(&format!("{issuer} {client}"))[..16])
}

/// The name of the cookie of the sign-in with this `state`.
fn login_name(state: &str) -> String {
    format!("{LOGIN}-{}", &id_of(state)[..16])
}

/// The id in the database of a secret: a session, a token or a code.
pub fn id_of(secret: &str) -> String {
    format!("{:x}", Sha256::digest(secret))
}
/// The time, in seconds since 1970-01-01 UTC.
pub fn now() -> Result<i64, Failure> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs().try_into()?)
}

/// The value of `name` in the query of a URL.
pub fn parameter(query: Option<&str>, name: &str) -> Option<String> {
    form_urlencoded::parse(query?.as_bytes())
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned())
}

/// The value of the cookie `name` of a request.
pub fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let cookies = headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok());
    cookies
        .flat_map(|value| value.split(';'))
        .find_map(|part| part.trim().strip_prefix(name)?.strip_prefix('='))
}

fn set_cookie(
    server: &Server,
    headers: &mut HeaderMap,
    name: &str,
    value: &str,
    path: &str,
    seconds: i64,
) -> Result<(), Failure> {
    let mut text =
        format!("{name}={value}; Path={path}; Max-Age={seconds}; HttpOnly; SameSite=Lax");
    if server.settings.app_url.secure() {
        text.write_str("; Secure")?;
    }
    headers.append(header::SET_COOKIE, HeaderValue::from_str(&text)?);
    Ok(())
}

/// The path of the app where the browser goes after a sign-in: `next` when it is one, else the home page of `space`. The
/// query is written again, so that it is right in a header.
fn back_to(space: &Space, next: Option<&str>) -> String {
    let next = next.unwrap_or_default();
    let (path, query) = next.split_once('?').unwrap_or((next, ""));
    let safe = |byte: u8| byte.is_ascii_alphanumeric() || b"/_.~@%+-".contains(&byte);
    if !path.starts_with('/') || path.starts_with("//") || !path.bytes().all(safe) {
        return home(&space.address);
    }
    let query = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(form_urlencoded::parse(query.as_bytes()))
        .finish();
    if query.is_empty() { path.to_owned() } else { format!("{path}?{query}") }
}
