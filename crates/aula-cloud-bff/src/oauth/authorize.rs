//! `/<space>/authorize` and `/callback`: a person allows an MCP client and signs in at the provider of the space.
//!
//! The browser keeps the sign-in until a person signed in, sealed. Each step needs two values: one of the page
//! or the link of the step, and a cookie of the browser that started it.
//!
//! | Step | In the page or the link | In the cookie |
//! | --- | --- | --- |
//! | Consent | The handle: what the client asks for, sealed for the cookie | A random value |
//! | Sign-in at the issuer | The `state`: a random value | What the client asks for, the PKCE verifier and the nonce, sealed for the `state` |
//!
//! A step ends after `STEP_SECONDS`, and its answer deletes its cookie. A consent gives one complete sign-in:
//! the table `oauth_consents` has those that did.

use std::collections::HashSet;

use aula_cloud_contract::{AUTHORIZE, AuthorizeProps, SpacePath};
use aula_cloud_store::random;
use aula_inertia::{answer, page_here};
use axum::body::to_bytes;
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use serde::{Deserialize, Serialize};
use url::{Url, form_urlencoded};

use super::client::is_loopback;
use crate::answer::{Failure, found};
use crate::issuer::{Pending, Refused, SignInUrl};
use crate::levels::Entered;
use crate::pages::WebApp;
use crate::sealed::{self, Use};
use crate::server::Server;
use crate::session::{cookie, id_of, now, parameter};
use crate::spaces::{Space, SpaceManager as _};

/// How long the person has for the consent page, then for the issuer, and the client for its code.
pub const STEP_SECONDS: i64 = 600;
/// The most bytes of `Asked`. A browser keeps no cookie over 4096 bytes: with the rest of `SignIn`, in
/// base64url and with its name, this is less.
const MOST_ASKED: usize = 2700;

/// Why a sign-in stops.
enum Stopped {
    /// The client gets the error: the browser goes to this URL.
    Client(String),
    /// The person gets the text: there is no redirect URI that the app knows.
    Person(&'static str),
    /// `/callback` with no cookie of a sign-in that runs. It can be of a client or of the web app.
    Late,
    Failed(Failure),
}

impl<E: Into<Failure>> From<E> for Stopped {
    fn from(error: E) -> Self {
        Self::Failed(error.into())
    }
}

/// What a client asks for, with a redirect URI that it registered.
#[derive(Deserialize, Serialize)]
struct Asked {
    /// The address of the space.
    space: String,
    /// The `key` of the client.
    client: String,
    redirect_uri: Url,
    scope: String,
    state: String,
    code_challenge: String,
}

/// The handle of a consent page.
#[derive(Deserialize, Serialize)]
struct Consent {
    asked: Asked,
    expires_at: i64,
}

/// The cookie of a sign-in at the issuer.
#[derive(Deserialize, Serialize)]
struct SignIn {
    asked: Asked,
    /// The id of the consent in `oauth_consents`.
    consent: String,
    pending: Pending,
    expires_at: i64,
}

impl Asked {
    fn refused(&self, server: &Server, code: &str, reason: &str) -> Stopped {
        Stopped::Client(self.back(server, &[("error", code), ("error_description", reason)]))
    }

    /// The redirect URI with these parameters, the state of the client and the space as the issuer.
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
        query.append_pair("iss", &format!("{}/{}", server.settings.app_url.url, self.space));
        drop(query);
        url.into()
    }
}

/// `/<space>/authorize`: GET shows the consent page, and POST takes its answer.
pub async fn authorize(
    app: WebApp,
    space: Space,
    request: Request,
    _: SpacePath,
) -> Result<Response, Failure> {
    let server = &app.server;
    let (parts, body) = request.into_parts();
    if parts.method != Method::POST {
        let request = aula_inertia::Request::new(&app, &parts);
        return match consent(server, &space, parts.uri.query()) {
            Ok((props, headers)) => {
                let page = page_here(&request, &props, headers);
                Ok(answer(&app, &request, page).await?)
            }
            Err(stopped) => stop(server, stopped),
        };
    }
    let Ok(body) = to_bytes(body, AUTHORIZE.most()).await else {
        return Ok(StatusCode::PAYLOAD_TOO_LARGE.into_response());
    };
    let form = str::from_utf8(&body).ok();
    let handle = parameter(form, "handle").unwrap_or_default();
    let allowed = parameter(form, "decision").as_deref() == Some("allow");
    decide(server, &space, &parts.headers, &handle, allowed)
        .await
        .or_else(|stopped| stop(server, stopped))
}

/// Starts the sign-in that a client asks for: the consent page, and the cookie of the browser.
fn consent(
    server: &Server,
    space: &Space,
    query: Option<&str>,
) -> Result<(AuthorizeProps, HeaderMap), Stopped> {
    let (name, asked) = asked(server, space, query)?;
    let (redirect_host, local) = (
        asked.redirect_uri.host_str().unwrap_or_default().to_owned(),
        is_loopback(&asked.redirect_uri),
    );
    let (browser, expires_at) = (random()?, now()? + STEP_SECONDS);
    let secret = &server.settings.token_signing_secret;
    let handle =
        sealed::seal_value(secret, Use::Consent, &browser, &Consent { asked, expires_at })?;
    let mut headers = HeaderMap::from_iter(CONSENT);
    headers.append(header::SET_COOKIE, step_cookie(&id_of(&handle), &browser, STEP_SECONDS)?);
    let client = name.filter(|name| !name.is_empty());
    let client = client.unwrap_or_else(|| "an app with no name".to_owned());
    let action = AUTHORIZE.href(&SpacePath { space: space.address.to_string() });
    Ok((AuthorizeProps { action, client, redirect_host, local, handle }, headers))
}

/// The headers of the consent page. No other page can show it in a frame, and get the click.
const CONSENT: [(HeaderName, HeaderValue); 2] = [
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("frame-ancestors 'none'")),
    (header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")),
];

/// The sign-in that the query of `/authorize` asks for, and the name of its client.
fn asked(
    server: &Server,
    space: &Space,
    query: Option<&str>,
) -> Result<(Option<String>, Asked), Stopped> {
    let value = |name| parameter(query, name).filter(|value| !value.is_empty());
    let again = repeated(query);
    if matches!(again.as_deref(), Some("client_id" | "redirect_uri")) {
        return Err(Stopped::Person("client_id and redirect_uri must not be repeated"));
    }
    let id = value("client_id").ok_or(Stopped::Person("client_id is required"))?;
    let client = server.client(&id).ok_or(Stopped::Person("Invalid client_id"))?;
    let redirect_uri = value("redirect_uri").and_then(|uri| client.redirect(&uri));
    let redirect_uri = redirect_uri.ok_or(Stopped::Person("Invalid redirect URI"))?;
    let method = value("code_challenge_method");
    let asked = Asked {
        space: space.address.to_string(),
        client: client.key,
        redirect_uri,
        scope: value("scope").unwrap_or_default(),
        state: value("state").unwrap_or_default(),
        code_challenge: value("code_challenge").unwrap_or_default(),
    };
    let wrong = if let Some(name) = again {
        Some(("invalid_request", format!("The parameter {name} must not be repeated")))
    } else if !server.asks_for_mcp(space, query.unwrap_or_default().as_bytes()) {
        let reason = "The resource parameter must name exactly one configured protected resource";
        Some(("invalid_target", reason.to_owned()))
    } else if serde_json::to_vec(&asked)?.len() > MOST_ASKED {
        Some((
            "invalid_request",
            "The state, the scope and the redirect URI are too long".to_owned(),
        ))
    } else {
        match value("response_type").as_deref() {
            None => Some(("invalid_request", "response_type is required".to_owned())),
            Some("code") => wrong_pkce(&asked.code_challenge, method.as_deref())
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
        None => Ok((client.name, asked)),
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
fn wrong_pkce(challenge: &str, method: Option<&str>) -> Option<&'static str> {
    match (challenge, method) {
        ("", _) => Some("code_challenge is required: use PKCE with S256."),
        (_, Some("S256")) => None,
        _ => Some("The plain PKCE method is not allowed. Use S256 instead."),
    }
}

/// The answer to the consent page: the browser goes to the issuer, or back to the client.
async fn decide(
    server: &Server,
    space: &Space,
    headers: &HeaderMap,
    handle: &str,
    allowed: bool,
) -> Result<Response, Stopped> {
    if handle.is_empty() {
        return Err(Stopped::Person("Missing transaction handle"));
    }
    let (key, browser) = step(headers, handle).ok_or(Stopped::Person(
        "This authorization was not started in this browser; start again",
    ))?;
    let secret = &server.settings.token_signing_secret;
    let consent: Option<Consent> = sealed::open_value(secret, Use::Consent, browser, handle);
    let now = now()?;
    let consent = consent.filter(|consent| {
        consent.expires_at > now && consent.asked.space == space.address.as_str()
    });
    let Consent { asked, .. } = consent.ok_or(USED)?;
    if !allowed {
        let denied = asked.back(server, &[("error", "access_denied")]);
        return Ok(goes(&denied, [step_cookie(&key, "", 0)?])?);
    }
    let SignInUrl { url, state, pending } = server.authentication.start(&space.provider).await?;
    let sign_in = SignIn { asked, consent: key.clone(), pending, expires_at: now + STEP_SECONDS };
    let sign_in = sealed::seal_value(secret, Use::SignIn, &state, &sign_in)?;
    let next = step_cookie(&id_of(&state), &sign_in, STEP_SECONDS)?;
    Ok(goes(url.as_str(), [step_cookie(&key, "", 0)?, next])?)
}

/// `/callback` of the sign-in of a client: takes the tokens of the code of the issuer, and gives the
/// client a code of the app.
pub async fn callback(
    server: &Server,
    headers: &HeaderMap,
    query: Option<&str>,
) -> Result<Response, Failure> {
    signed_in(server, headers, query).await.or_else(|stopped| stop(server, stopped))
}

async fn signed_in(
    server: &Server,
    headers: &HeaderMap,
    query: Option<&str>,
) -> Result<Response, Stopped> {
    let state = parameter(query, "state").filter(|state| !state.is_empty());
    let state = state.ok_or(Stopped::Person("Missing state parameter"))?;
    let (key, sign_in) = step(headers, &state).ok_or(Stopped::Late)?;
    let secret = &server.settings.token_signing_secret;
    let sign_in: Option<SignIn> = sealed::open_value(secret, Use::SignIn, &state, sign_in);
    let opened = now()?;
    let sign_in = sign_in.filter(|sign_in| sign_in.expires_at > opened).ok_or(Stopped::Late)?;
    let SignIn { asked, consent, pending, .. } = sign_in;
    let space = server.spaces.space(&asked.space).await?.ok_or(Stopped::Late)?;
    // The issuer can end the tokens of a code that comes again.
    let used = sqlx::query_scalar!("SELECT id FROM oauth_consents WHERE id = $1", consent)
        .fetch_optional(&server.store.database)
        .await?;
    if used.is_some() {
        return Err(USED);
    }
    let code = parameter(query, "code").filter(|_| parameter(query, "error").is_none());
    let Some(code) = code else {
        let reason = format!("the sign-in at {} failed", space.provider.issuer);
        let failed = [("error", "access_denied"), ("error_description", &*reason)];
        return Ok(goes(&asked.back(server, &failed), [step_cookie(&key, "", 0)?])?);
    };
    let started = match server.authentication.finish(&space.provider, code, pending).await? {
        Ok(started) => started,
        Err(Refused(reason)) => return Ok(server.web_app.say(StatusCode::FORBIDDEN, &reason)),
    };
    let code = random()?;
    let kept_code = id_of(&code);
    let redirect_uri = asked.redirect_uri.as_str();
    let mut change = server.store.database.begin().await?;
    sqlx::query!("DELETE FROM oauth_consents WHERE expires_at <= now()")
        .execute(&mut *change)
        .await?;
    // The consent page and the sign-in can have been open for one step each.
    let first = sqlx::query!(
        "INSERT INTO oauth_consents (id, expires_at) VALUES ($1, now() + make_interval(secs => 2 * $2::BIGINT))
           ON CONFLICT DO NOTHING",
        consent,
        STEP_SECONDS,
    )
    .execute(&mut *change)
    .await?;
    if first.rows_affected() == 0 {
        return Err(USED);
    }
    // A new sign-in of a client ends the one before it in the same space.
    sqlx::query!(
        "DELETE FROM sign_ins
           WHERE issuer = $1 AND subject = $2
             AND id IN (SELECT id FROM oauth_grants WHERE client = $3 AND space = $4)",
        started.issuer,
        started.subject,
        asked.client,
        space.id.key(),
    )
    .execute(&mut *change)
    .await?;
    let id = started.write(&mut change, None).await?;
    sqlx::query!(
        "INSERT INTO oauth_grants (id, space, client, redirect_uri, scope, code_challenge, code, code_ends)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8::BIGINT))",
        id,
        space.id.key(),
        asked.client,
        redirect_uri,
        asked.scope,
        asked.code_challenge,
        kept_code,
        STEP_SECONDS,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    if matches!(server.enter(space, id).await?, Entered::NotMember) {
        server.authentication.end(id).await?;
        let refused =
            [("error", "access_denied"), ("error_description", "you are not in this space")];
        return Ok(goes(&asked.back(server, &refused), [step_cookie(&key, "", 0)?])?);
    }
    Ok(goes(&asked.back(server, &[("code", &code)]), [step_cookie(&key, "", 0)?])?)
}

/// The end of a step: the browser goes to `url` with `cookies`.
fn goes<const N: usize>(url: &str, cookies: [HeaderValue; N]) -> Result<Response, Failure> {
    let mut answer = found(url)?;
    answer.headers_mut().extend(cookies.map(|cookie| (header::SET_COOKIE, cookie)));
    Ok(answer)
}

const USED: Stopped =
    Stopped::Person("This authorization expired or was already used; start again");

/// The key of the step with this handle or `state`, and the cookie of the browser that started it: `None` in
/// another browser, and after the end of the cookie.
fn step<'a>(headers: &'a HeaderMap, handle: &str) -> Option<(String, &'a str)> {
    let key = id_of(handle);
    let browser = cookie(headers, &step_name(&key)).filter(|browser| !browser.is_empty())?;
    Some((key, browser))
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

fn stop(server: &Server, stopped: Stopped) -> Result<Response, Failure> {
    match stopped {
        Stopped::Client(url) => found(&url),
        Stopped::Person(reason) => {
            let again = format!("{reason}: start the sign-in again in the MCP client");
            Ok(server.web_app.say(StatusCode::BAD_REQUEST, &again))
        }
        Stopped::Late => Ok(server.web_app.say(
            StatusCode::BAD_REQUEST,
            "The sign-in took more than 10 minutes, or it started in another browser. Start it again.",
        )),
        Stopped::Failed(failure) => Err(failure),
    }
}

#[cfg(test)]
pub mod tests;
