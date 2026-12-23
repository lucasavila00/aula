//! `/authorize` and `/callback`: a person allows an MCP client and signs in at the issuer.
//!
//! A sign-in has a handle, which only the pages and the links of the sign-in have, and a cookie of the
//! browser that started it. Each step needs the two, works one time, and gives new ones to the next.

use std::collections::HashSet;
use std::sync::Arc;

use aula_cloud_contract::AuthorizeProps;
use aula_inertia::page_here;
use axum::body::to_bytes;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::Response;
use url::{Url, form_urlencoded};

use super::MOST_BYTES;
use super::client::{Client, is_loopback};
use super::sealed;
use crate::answer::{Failure, found, text};
use crate::issuer::{Issuer, Refused};
use crate::pages::{PAGES, WebApp};
use crate::server::Server;
use crate::session::{cookie, id_of, now, parameter, random};

/// How long the person has for the consent page, then for the issuer, and the client for its code.
pub const STEP_SECONDS: i64 = 600;

/// Why a sign-in stops.
enum Stopped {
    /// The client gets the error: the browser goes to this URL.
    Client(String),
    /// The person gets the text: there is no redirect URI that the app knows.
    Person(&'static str),
    Failed(Failure),
}

impl<E: Into<Failure>> From<E> for Stopped {
    fn from(error: E) -> Self {
        Self::Failed(error.into())
    }
}

/// What a client asks for, with a redirect URI that it registered.
struct Asked {
    client: String,
    redirect_uri: Url,
    scope: String,
    state: String,
    code_challenge: Option<String>,
}

impl Asked {
    fn refused(&self, server: &Server, code: &str, reason: &str) -> Stopped {
        Stopped::Client(self.back(server, &[("error", code), ("error_description", reason)]))
    }

    /// The redirect URI with these parameters, the state of the client and the app as the issuer.
    fn back(&self, server: &Server, values: &[(&str, &str)]) -> String {
        const OURS: [&str; 6] = ["code", "error", "error_description", "error_uri", "state", "iss"];
        let mut url = self.redirect_uri.clone();
        let kept: Vec<_> = self
            .redirect_uri
            .query_pairs()
            .filter(|(name, _)| !OURS.contains(&&**name))
            .map(|(name, value)| (name.into_owned(), value.into_owned()))
            .collect();
        let mut query = url.query_pairs_mut();
        query.clear().extend_pairs(kept).extend_pairs(values);
        if !self.state.is_empty() {
            query.append_pair("state", &self.state);
        }
        query.append_pair("iss", &server.settings.app.url);
        drop(query);
        url.into()
    }
}

/// `/authorize`: GET shows the consent page, and POST takes its answer.
pub async fn authorize(
    State(server): State<Arc<Server>>,
    request: Request,
) -> Result<Response, Failure> {
    let (parts, body) = request.into_parts();
    if parts.method != Method::POST {
        let app = WebApp { server: server.clone() };
        let request = aula_inertia::Request::new(&app, &parts);
        return match consent(&server, parts.uri.query()).await {
            Ok((props, headers)) => {
                let mut answer = PAGES.reply(&app, &request, page_here(&request, &props)).await?;
                answer.headers_mut().extend(headers);
                Ok(answer)
            }
            Err(stopped) => stop(stopped),
        };
    }
    let body = to_bytes(body, MOST_BYTES).await?;
    let form = str::from_utf8(&body).ok();
    let handle = parameter(form, "handle").unwrap_or_default();
    let allowed = parameter(form, "decision").as_deref() == Some("allow");
    decide(&server, &parts.headers, &handle, allowed).await.or_else(stop)
}

/// Starts the sign-in that a client asks for: the consent page, and the cookie of the browser.
async fn consent(
    server: &Server,
    query: Option<&str>,
) -> Result<(AuthorizeProps, HeaderMap), Stopped> {
    let (client, asked) = asked(server, query).await?;
    let (redirect_host, local) = (
        asked.redirect_uri.host_str().unwrap_or_default().to_owned(),
        is_loopback(&asked.redirect_uri),
    );
    let Asked { client: id, redirect_uri, scope, state, code_challenge } = asked;
    let (handle, browser, now) = (random()?, random()?, now()?);
    let (key, kept_browser, expires_at) = (id_of(&handle), id_of(&browser), now + STEP_SECONDS);
    let redirect_uri = redirect_uri.as_str();
    sqlx::query!("DELETE FROM oauth_requests WHERE expires_at <= ?", now)
        .execute(&server.database)
        .await?;
    sqlx::query!(
        "INSERT INTO oauth_requests
           (id, browser, client, redirect_uri, scope, state, code_challenge, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        key,
        kept_browser,
        id,
        redirect_uri,
        scope,
        state,
        code_challenge,
        expires_at,
    )
    .execute(&server.database)
    .await?;
    let mut headers = HeaderMap::from_iter(CONSENT);
    headers.append(header::SET_COOKIE, step_cookie(&key, &browser, STEP_SECONDS)?);
    let name = client.name.filter(|name| !name.is_empty()).unwrap_or(client.id);
    Ok((AuthorizeProps { client: name, redirect_host, local, handle }, headers))
}

/// The headers of the consent page. No other page can show it in a frame, and get the click.
const CONSENT: [(HeaderName, HeaderValue); 3] = [
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("frame-ancestors 'none'")),
    (header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")),
];

/// The sign-in that the query of `/authorize` asks for.
async fn asked(server: &Server, query: Option<&str>) -> Result<(Client, Asked), Stopped> {
    let value = |name| parameter(query, name).filter(|value| !value.is_empty());
    let again = repeated(query);
    if matches!(again.as_deref(), Some("client_id" | "redirect_uri")) {
        return Err(Stopped::Person("client_id and redirect_uri must not be repeated"));
    }
    let id = value("client_id").ok_or(Stopped::Person("client_id is required"))?;
    let client = server.client(&id).await?.ok_or(Stopped::Person("Invalid client_id"))?;
    let redirect_uri = value("redirect_uri").and_then(|uri| client.redirect(&uri));
    let redirect_uri = redirect_uri.ok_or(Stopped::Person("Invalid redirect URI"))?;
    let method = value("code_challenge_method");
    let asked = Asked {
        client: id,
        redirect_uri,
        scope: value("scope").unwrap_or_default(),
        state: value("state").unwrap_or_default(),
        code_challenge: value("code_challenge"),
    };
    let wrong = if let Some(name) = again {
        Some(("invalid_request", format!("The parameter {name} must not be repeated")))
    } else if !server.asks_for_mcp(query.unwrap_or_default().as_bytes()) {
        let reason = "The resource parameter must name exactly one configured protected resource";
        Some(("invalid_target", reason.to_owned()))
    } else {
        match value("response_type").as_deref() {
            None => Some(("invalid_request", "response_type is required".to_owned())),
            Some("code") => wrong_pkce(asked.code_challenge.as_deref(), method.as_deref())
                .map(|reason| ("invalid_request", reason.to_owned())),
            Some(other) => {
                let reason =
                    format!("The authorization server does not support response_type {other}");
                Some(("unsupported_response_type", reason))
            }
        }
    };
    match wrong {
        Some((code, reason)) => Err(asked.refused(server, code, &reason)),
        None => Ok((client, asked)),
    }
}

/// The first parameter of a query that comes again. Only `resource` can (RFC 8707).
fn repeated(query: Option<&str>) -> Option<String> {
    let mut names = HashSet::new();
    form_urlencoded::parse(query?.as_bytes())
        .map(|(name, _)| name.into_owned())
        .find(|name| name != "resource" && !names.insert(name.clone()))
}

/// Why the code challenge of a request (RFC 7636) is refused. A client with a secret needs one too
/// (OAuth 2.1): the server gives no ID token, so there is no `nonce` in its place.
fn wrong_pkce(challenge: Option<&str>, method: Option<&str>) -> Option<&'static str> {
    match (challenge, method) {
        (None, _) => Some("code_challenge is required: use PKCE with S256."),
        (Some(_), Some("S256")) => None,
        (Some(_), _) => Some("The plain PKCE method is not allowed. Use S256 instead."),
    }
}

/// The answer to the consent page: the browser goes to the issuer, or back to the client.
async fn decide(
    server: &Server,
    headers: &HeaderMap,
    handle: &str,
    allowed: bool,
) -> Result<Response, Stopped> {
    if handle.is_empty() {
        return Err(Stopped::Person("Missing transaction handle"));
    }
    let (key, browser) = step(headers, handle)?;
    let now = now()?;
    if !allowed {
        let asked = sqlx::query!(
            "DELETE FROM oauth_requests
               WHERE id = ? AND browser = ? AND verifier IS NULL AND expires_at > ?
               RETURNING client, redirect_uri, scope, state, code_challenge",
            key,
            browser,
            now,
        )
        .fetch_optional(&server.database)
        .await?;
        let asked = asked.ok_or(USED)?;
        let asked = Asked {
            client: asked.client,
            redirect_uri: Url::parse(&asked.redirect_uri)?,
            scope: asked.scope,
            state: asked.state,
            code_challenge: asked.code_challenge,
        };
        let denied = asked.back(server, &[("error", "access_denied")]);
        return Ok(goes(&denied, [step_cookie(&key, "", 0)?])?);
    }
    let (state, next_browser, verifier) = (random()?, random()?, random()?);
    let url = Issuer::discover(&server.settings, &server.http).await?.sign_in(&state, &verifier);
    let (next_key, kept_browser, expires_at) =
        (id_of(&state), id_of(&next_browser), now + STEP_SECONDS);
    let moved = sqlx::query!(
        "UPDATE oauth_requests SET id = ?, browser = ?, verifier = ?, expires_at = ?
           WHERE id = ? AND browser = ? AND verifier IS NULL AND expires_at > ?",
        next_key,
        kept_browser,
        verifier,
        expires_at,
        key,
        browser,
        now,
    )
    .execute(&server.database)
    .await?;
    if moved.rows_affected() == 0 {
        return Err(USED);
    }
    let next = step_cookie(&next_key, &next_browser, STEP_SECONDS)?;
    Ok(goes(url.as_str(), [step_cookie(&key, "", 0)?, next])?)
}

/// `/callback` of the sign-in of a client: takes the tokens of the code of the issuer, and gives the
/// client a code of the app.
pub async fn callback(
    server: &Server,
    headers: &HeaderMap,
    query: Option<&str>,
) -> Result<Response, Failure> {
    signed_in(server, headers, query).await.or_else(stop)
}

async fn signed_in(
    server: &Server,
    headers: &HeaderMap,
    query: Option<&str>,
) -> Result<Response, Stopped> {
    let state = parameter(query, "state").filter(|state| !state.is_empty());
    let state = state.ok_or(Stopped::Person("Missing state parameter"))?;
    let (key, browser) = step(headers, &state)?;
    let now = now()?;
    let asked = sqlx::query!(
        r#"DELETE FROM oauth_requests
             WHERE id = ? AND browser = ? AND verifier IS NOT NULL AND expires_at > ?
             RETURNING client, redirect_uri, scope, state, code_challenge, verifier AS "verifier!""#,
        key,
        browser,
        now,
    )
    .fetch_optional(&server.database)
    .await?;
    let asked = asked.ok_or(USED)?;
    let verifier = asked.verifier;
    let asked = Asked {
        client: asked.client,
        redirect_uri: Url::parse(&asked.redirect_uri)?,
        scope: asked.scope,
        state: asked.state,
        code_challenge: asked.code_challenge,
    };
    let settings = &server.settings;
    let code = parameter(query, "code").filter(|_| parameter(query, "error").is_none());
    let Some(code) = code else {
        let reason = format!("the sign-in at {} failed", settings.issuer);
        let failed = [("error", "access_denied"), ("error_description", &*reason)];
        return Ok(goes(&asked.back(server, &failed), [step_cookie(&key, "", 0)?])?);
    };
    let issuer = Issuer::discover(settings, &server.http).await?;
    let tokens = match issuer.tokens(&code, &verifier).await? {
        Ok(tokens) => tokens,
        Err(Refused(reason)) => return Ok(text(StatusCode::FORBIDDEN, reason)),
    };
    let Some(upstream) = tokens.refresh else {
        let reason = format!(
            "{} gave no refresh token (its answer had {}): turn on the refresh tokens of the client {}",
            settings.issuer,
            tokens.fields.join(", "),
            settings.client_id
        );
        return Ok(text(StatusCode::FORBIDDEN, reason));
    };

    let person = tokens.person;
    let user = person.email.as_deref().unwrap_or(&person.subject);
    let name = person.name.as_deref().unwrap_or(user);
    let code = random()?;
    let (kept_code, expires_at) = (id_of(&code), now + STEP_SECONDS);
    let redirect_uri = asked.redirect_uri.as_str();
    let upstream = sealed::seal(&settings.client_secret, &kept_code, &upstream)?;
    // A new sign-in of a client ends the one before it.
    let mut change = server.database.begin().await?;
    sqlx::query!(
        "DELETE FROM oauth_grants WHERE (client = ? AND subject = ?) OR expires_at <= ?",
        asked.client,
        person.subject,
        now,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"INSERT INTO oauth_grants
             (client, subject, "user", name, redirect_uri, scope, code_challenge, code, upstream, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#,
        asked.client,
        person.subject,
        user,
        name,
        redirect_uri,
        asked.scope,
        asked.code_challenge,
        kept_code,
        upstream,
        expires_at,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(goes(&asked.back(server, &[("code", &code)]), [step_cookie(&key, "", 0)?])?)
}

/// The end of a step: the browser goes to `url` with `cookies`. The URL can have a code: no cache keeps it.
fn goes<const N: usize>(url: &str, cookies: [HeaderValue; N]) -> Result<Response, Failure> {
    let mut answer = found(url)?;
    let headers = answer.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.extend(cookies.map(|cookie| (header::SET_COOKIE, cookie)));
    Ok(answer)
}

const USED: Stopped =
    Stopped::Person("This authorization expired or was already used; start again");

/// The key of the step with this handle, and the key of the browser that started it.
fn step(headers: &HeaderMap, handle: &str) -> Result<(String, String), Stopped> {
    let key = id_of(handle);
    let browser = cookie(headers, &step_name(&key)).filter(|browser| !browser.is_empty());
    let browser = browser.ok_or(Stopped::Person(
        "This authorization was not started in this browser; start again",
    ))?;
    let browser = id_of(browser);
    Ok((key, browser))
}

/// The name of the cookie of a step: a browser can have more than one sign-in at a time.
fn step_name(key: &str) -> String {
    format!("__Host-oauth-{}", &key[..16])
}

fn step_cookie(key: &str, value: &str, seconds: i64) -> Result<HeaderValue, Failure> {
    let name = step_name(key);
    let text = format!("{name}={value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age={seconds}");
    Ok(HeaderValue::try_from(text)?)
}

fn stop(stopped: Stopped) -> Result<Response, Failure> {
    match stopped {
        Stopped::Client(url) => found(&url),
        Stopped::Person(reason) => {
            let again = format!("{reason}: start the sign-in again in the MCP client");
            Ok(text(StatusCode::BAD_REQUEST, again))
        }
        Stopped::Failed(failure) => Err(failure),
    }
}
