//! The sign-in of the web app, and its session. `/login` sends the browser to the issuer, and
//! `/callback` starts the session. A session ends with the access token of the issuer that
//! started it.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use aula_inertia::{Action, Reply, Request, away};
use axum::extract::{RawQuery, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::Deserialize;
use sha2::{Digest as _, Sha256};
use url::form_urlencoded;

use crate::answer::{Failure, found, text};
use crate::issuer::{Issuer, Refused};
use crate::oauth;
use crate::pages::WebApp;
use crate::server::Server;

/// The cookie of a session: a random id.
const SESSION: &str = "aula-session";
/// The cookie of a sign-in that runs, from `/login` to `/callback`.
const LOGIN: &str = "aula-login";
const LOGIN_SECONDS: i64 = 600;

/// `/login?next=<path>`: sends the browser to the issuer.
pub async fn login(
    State(server): State<Arc<Server>>,
    RawQuery(query): RawQuery,
) -> Result<Response, Failure> {
    let state = random()?;
    let verifier = random()?;
    let issuer = Issuer::discover(&server.settings, &server.http).await?;
    let mut answer = found(issuer.sign_in(&state, &verifier).as_str())?;
    // state and verifier are base64url: they have no ".".
    let next = back_to(parameter(query.as_deref(), "next").as_deref());
    let pending = format!("{state}.{verifier}.{next}");
    set_cookie(&server, answer.headers_mut(), LOGIN, &pending, "/callback", LOGIN_SECONDS)?;
    Ok(answer)
}

/// `/callback?code=…&state=…`: takes the token of the code, and starts the session. A state that is not
/// the one of the web app is of the sign-in of an MCP client.
pub async fn callback(
    State(server): State<Arc<Server>>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let query = query.as_deref();
    let pending = cookie(&headers, LOGIN).unwrap_or_default();
    let mut parts = pending.splitn(3, '.');
    let (state, verifier, next) = (parts.next(), parts.next(), parts.next());
    let ours = state.is_some_and(|state| {
        !state.is_empty() && parameter(query, "state").as_deref() == Some(state)
    });
    let Some(verifier) = verifier.filter(|_| ours) else {
        return oauth::callback(&server, &headers, query).await;
    };
    if let Some(error) = parameter(query, "error") {
        let issuer = &server.settings.issuer;
        let reason = format!("the sign-in at {issuer} failed: {error}");
        return Ok(text(StatusCode::FORBIDDEN, reason));
    }
    let Some(code) = parameter(query, "code") else {
        return Ok(text(StatusCode::BAD_REQUEST, "the issuer gave no code"));
    };
    let issuer = Issuer::discover(&server.settings, &server.http).await?;
    let person = match issuer.tokens(&code, verifier).await? {
        Ok(tokens) => tokens.person,
        Err(Refused(reason)) => return Ok(text(StatusCode::FORBIDDEN, reason)),
    };

    let session = random()?;
    let id = id_of(&session);
    let user = person.email.as_deref().unwrap_or(&person.subject);
    let now = now()?;
    sqlx::query!("DELETE FROM sessions WHERE expires_at <= ?", now)
        .execute(&server.database)
        .await?;
    sqlx::query!(
        r#"INSERT INTO sessions (id, "user", email, expires_at) VALUES (?, ?, ?, ?)"#,
        id,
        user,
        person.email,
        person.expires_at,
    )
    .execute(&server.database)
    .await?;
    let mut answer = found(&back_to(next))?;
    set_cookie(&server, answer.headers_mut(), SESSION, &session, "/", person.expires_at - now)?;
    set_cookie(&server, answer.headers_mut(), LOGIN, "", "/callback", 0)?;
    Ok(answer)
}

/// The body of the action **Sign out**: nothing.
#[derive(Deserialize)]
pub struct SignOut {}

pub const SIGN_OUT: Action<SignOut> = Action::new("/actions/sign-out");

/// The action **Sign out** of the web app: ends the session here and at the issuer, which comes
/// back to the app. With an issuer that has no sign-out, the browser goes to `/signed-out`: the app
/// would sign it in again at once.
pub async fn sign_out(app: WebApp, request: Request, _: SignOut) -> Result<Reply, Reply> {
    let server = &app.server;
    let issuer = Issuer::discover(&server.settings, &server.http).await?;
    let id = id_of(cookie(&request.headers, SESSION).unwrap_or_default());
    sqlx::query!("DELETE FROM sessions WHERE id = ?", id).execute(&server.database).await?;
    let mut headers = HeaderMap::new();
    set_cookie(server, &mut headers, SESSION, "", "/", 0)?;
    let end = issuer.sign_out();
    Ok(away(end.map_or_else(|| "/signed-out".to_owned(), String::from), headers))
}

/// `/signed-out`: the page after a sign-out at an issuer that has no sign-out of its own.
pub async fn signed_out(State(server): State<Arc<Server>>) -> Response {
    let app = &server.settings.app.url;
    let message = format!("You signed out of aula-cloud. To sign in again, open {app}/");
    text(StatusCode::OK, message)
}

/// The signed-in person of a request.
pub struct Person {
    /// The key of the person's data: the email, or the subject of the issuer when it gives no email.
    pub user: String,
    pub email: Option<String>,
}

impl Server {
    /// The person of the session of the request with `headers`.
    pub async fn person(&self, headers: &HeaderMap) -> Result<Option<Person>, Failure> {
        let Some(session) = cookie(headers, SESSION) else { return Ok(None) };
        let id = id_of(session);
        let now = now()?;
        let person = sqlx::query_as!(
            Person,
            r#"SELECT "user", email FROM sessions WHERE id = ? AND expires_at > ?"#,
            id,
            now,
        )
        .fetch_optional(&self.database)
        .await?;
        Ok(person)
    }
}

/// The id in the database of a secret: a session, a token or a code.
pub fn id_of(secret: &str) -> String {
    format!("{:x}", Sha256::digest(secret))
}

/// A new secret, of characters that a URL and a cookie can have.
pub fn random() -> Result<String, Failure> {
    let mut bytes = [0; 32];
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
/// query is written again, so that it cannot end the value of the cookie.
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
