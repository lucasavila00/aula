//! The sign-in of the web app. `/login` sends the browser to the issuer, and `/callback` starts the sign-in
//! (`sign_in.rs`). The cookie `aula-session` is its key.
//!
//! A sign-in that runs has its own cookie, with a name from its `state`: two tabs of a browser can sign in at
//! the same time.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use aula_cloud_contract::SignOut;
use aula_inertia::{Reply, Request, away};
use axum::extract::{RawQuery, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use url::form_urlencoded;

use crate::answer::{Failure, found};
use crate::issuer::{Issuer, Refused};
use crate::oauth;
use crate::pages::WebApp;
use crate::sealed::{self, Use};
use crate::server::Server;
use crate::sign_in::Renewed;

/// The cookie of a sign-in: a random value.
const SESSION: &str = "aula-session";
/// A browser keeps no cookie for more than 400 days.
const SESSION_SECONDS: i64 = 400 * 24 * 3600;
/// The start of the name of the cookie of a sign-in that runs, from `/login` to `/callback`.
const LOGIN: &str = "aula-login";
const LOGIN_SECONDS: i64 = 600;

/// The value of the cookie of a sign-in that runs, sealed for the `state` of the sign-in.
#[derive(Deserialize, Serialize)]
struct Login {
    /// The PKCE verifier.
    verifier: String,
    /// Where the browser goes after the sign-in.
    next: String,
    expires_at: i64,
}

/// `/login?next=<path>`: sends the browser to the issuer.
pub async fn login(
    State(server): State<Arc<Server>>,
    RawQuery(query): RawQuery,
) -> Result<Response, Failure> {
    let state = random()?;
    let verifier = random()?;
    let issuer = Issuer::discover(&server).await?;
    let mut answer = found(issuer.sign_in(&state, &verifier).as_str())?;
    let next = back_to(parameter(query.as_deref(), "next").as_deref());
    let login = Login { verifier, next, expires_at: now()? + LOGIN_SECONDS };
    let login = sealed::seal_value(&server.settings.client_secret, Use::Login, &state, &login)?;
    let name = login_name(&state);
    set_cookie(&server, answer.headers_mut(), &name, &login, "/callback", LOGIN_SECONDS)?;
    Ok(answer)
}

/// `/callback?code=…&state=…`: takes the tokens of the code, and starts the sign-in. When the browser has no
/// cookie of this state, or the cookie is late, the state can be of the sign-in of an MCP client.
pub async fn callback(
    State(server): State<Arc<Server>>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let query = query.as_deref();
    let state = parameter(query, "state").unwrap_or_default();
    let secret = &server.settings.client_secret;
    let name = login_name(&state);
    let login: Option<Login> = cookie(&headers, &name)
        .and_then(|login| sealed::open_value(secret, Use::Login, &state, login));
    let opened = now()?;
    let Some(login) = login.filter(|login| login.expires_at > opened) else {
        return oauth::callback(&server, &headers, query).await;
    };
    if let Some(error) = parameter(query, "error") {
        let issuer = &server.settings.issuer;
        let reason = format!("the sign-in at {issuer} failed: {error}");
        return Ok(server.web_app.say(StatusCode::FORBIDDEN, &reason));
    }
    let Some(code) = parameter(query, "code") else {
        return Ok(server.web_app.say(StatusCode::BAD_REQUEST, "the issuer gave no code"));
    };
    let started = match server.start(&code, &login.verifier).await? {
        Ok(started) => started,
        Err(Refused(reason)) => return Ok(server.web_app.say(StatusCode::FORBIDDEN, &reason)),
    };
    let session = random()?;
    let mut change = server.database.begin().await?;
    // The new sign-in of a browser ends the one before it.
    if let Some(old) = cookie(&headers, SESSION).map(id_of) {
        sqlx::query!("DELETE FROM sign_ins WHERE cookie = ?", old).execute(&mut *change).await?;
    }
    started.write(&mut change, Some(&id_of(&session))).await?;
    change.commit().await?;
    let mut answer = found(&login.next)?;
    set_cookie(&server, answer.headers_mut(), SESSION, &session, "/", SESSION_SECONDS)?;
    set_cookie(&server, answer.headers_mut(), &name, "", "/callback", 0)?;
    Ok(answer)
}

/// The action **Sign out** of the web app: ends the sign-in of the browser here, then sends the browser to the
/// issuer to sign out there. It comes back to the app. With an issuer that has no sign-out, the browser goes to
/// `/signed-out`: the app would sign it in again at once.
pub async fn sign_out(app: WebApp, request: Request, _: SignOut) -> Result<Reply, Reply> {
    let server = &app.server;
    if let Some(id) = server.session(&request.headers).await? {
        server.end(id).await?;
    }
    let mut headers = HeaderMap::new();
    set_cookie(server, &mut headers, SESSION, "", "/", 0)?;
    let end = Issuer::discover(server).await?.sign_out();
    Ok(away(end.map_or_else(|| "/signed-out".to_owned(), String::from), headers))
}

/// `/signed-out`: the page after a sign-out at an issuer that has no sign-out of its own.
pub async fn signed_out(State(server): State<Arc<Server>>) -> Response {
    let app = &server.settings.app.url;
    let message = format!("You signed out of aula-cloud. To sign in again, open {app}/");
    server.web_app.say(StatusCode::OK, &message)
}

impl Server {
    /// The person of the browser of a request.
    pub async fn person(self: &Arc<Self>, headers: &HeaderMap) -> Result<Renewed, Failure> {
        match self.session(headers).await? {
            Some(id) => self.renew(id).await,
            None => Ok(Renewed::Ended),
        }
    }

    /// The sign-in of the browser of a request.
    async fn session(&self, headers: &HeaderMap) -> Result<Option<i64>, Failure> {
        let Some(session) = cookie(headers, SESSION).map(id_of) else { return Ok(None) };
        let id = sqlx::query_scalar!("SELECT id FROM sign_ins WHERE cookie = ?", session);
        Ok(id.fetch_optional(&self.database).await?)
    }
}

/// The name of the cookie of the sign-in with this `state`.
fn login_name(state: &str) -> String {
    format!("{LOGIN}-{}", &id_of(state)[..16])
}

/// The id in the database of a secret: a session, a token or a code.
pub fn id_of(secret: &str) -> String {
    format!("{:x}", Sha256::digest(secret))
}

/// A new secret of 256 bits.
pub fn random() -> Result<String, Failure> {
    secret::<32>()
}

/// A new secret of `BYTES` random bytes, of characters that a URL and a cookie can have.
pub fn secret<const BYTES: usize>() -> Result<String, Failure> {
    let mut bytes = [0; BYTES];
    getrandom::fill(&mut bytes)?;
    Ok(BASE64_URL_SAFE_NO_PAD.encode(bytes))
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
    if server.settings.app.secure() {
        text.write_str("; Secure")?;
    }
    headers.append(header::SET_COOKIE, HeaderValue::from_str(&text)?);
    Ok(())
}

/// The path of the app where the browser goes after a sign-in: `next` when it is one, else `/`. The
/// query is written again, so that it is right in a header.
fn back_to(next: Option<&str>) -> String {
    let next = next.unwrap_or("/");
    let (path, query) = next.split_once('?').unwrap_or((next, ""));
    let safe = |byte: u8| byte.is_ascii_alphanumeric() || b"/_.~@%+-".contains(&byte);
    if !path.starts_with('/') || path.starts_with("//") || !path.bytes().all(safe) {
        return "/".to_owned();
    }
    let query = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(form_urlencoded::parse(query.as_bytes()))
        .finish();
    if query.is_empty() { path.to_owned() } else { format!("{path}?{query}") }
}
