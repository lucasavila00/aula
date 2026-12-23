//! `/token`: a client gives its code or its refresh token, and gets tokens. It ends a token there too
//! (RFC 7009).

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use base64::Engine as _;
use base64::prelude::{BASE64_STANDARD, BASE64_URL_SAFE_NO_PAD};
use serde_json::json;
use sha2::{Digest as _, Sha256};
use tokio::time::timeout;
use url::{Url, form_urlencoded};

use super::client::Client;
use super::sealed::{self, Use};
use super::{NOT_KEPT, OAuthError};
use crate::answer::Failure;
use crate::issuer::{Issuer, Refreshed};
use crate::server::Server;
use crate::session::{id_of, now, random};

/// An access token lasts one hour: the longest that a person whom the issuer cut off can still use
/// the tools.
const ACCESS_SECONDS: i64 = 3600;
/// A grant and its refresh token last 30 days from the sign-in.
const GRANT_SECONDS: i64 = 30 * 24 * 3600;
/// How long a client that lost the answer of a refresh can send the same refresh token again.
const AGAIN_SECONDS: i64 = 60;
/// The most time of the issuer for a refresh.
const ISSUER_TIME: Duration = Duration::from_secs(20);

type Form = HashMap<String, String>;

/// `/token`.
pub async fn token(
    State(server): State<Arc<Server>>,
    headers: HeaderMap,
    body: Result<Bytes, BytesRejection>,
) -> Result<Response, OAuthError> {
    let body = body.map_err(|error| OAuthError::unread(&error))?;
    let form = form(&headers, &body)?;
    let client = client(&server, &headers, &form)?;
    let grant_type = form.get("grant_type").map(String::as_str);
    let Some(grant_type) = grant_type else {
        let token = form.get("token");
        let token = token.ok_or_else(|| OAuthError::new("unsupported_grant_type", UNSUPPORTED))?;
        end(&server, &client, token).await?;
        return Ok((StatusCode::OK, NOT_KEPT).into_response());
    };
    if !server.asks_for_mcp(&body) {
        let reason = "The resource is not the one of this server";
        return Err(OAuthError::new("invalid_target", reason));
    }
    let grant_type = grant_type.to_owned();
    // A client that goes away does not stop this: the issuer can have changed its refresh token already.
    let work = async move {
        match &*grant_type {
            "authorization_code" => of_code(&server, &client, &form).await,
            "refresh_token" => of_refresh(&server, &client, &form).await,
            _ => Err(OAuthError::new("unsupported_grant_type", UNSUPPORTED)),
        }
    };
    let answer = tokio::spawn(work).await??;
    Ok((StatusCode::OK, NOT_KEPT, Json(answer)).into_response())
}

const UNSUPPORTED: &str = "Grant type not supported";
const CODE_USED: &str = "Authorization code already used";

/// The fields of the body, each one time. Only `resource` can come again (RFC 8707).
fn form(headers: &HeaderMap, body: &[u8]) -> Result<Form, OAuthError> {
    let kind = headers.get(header::CONTENT_TYPE).and_then(|kind| kind.to_str().ok());
    let kind = kind.and_then(|kind| kind.split(';').next()).unwrap_or_default().trim();
    if !kind.eq_ignore_ascii_case("application/x-www-form-urlencoded") {
        let reason = "Content-Type must be application/x-www-form-urlencoded";
        return Err(OAuthError::new("invalid_request", reason));
    }
    let mut form = Form::new();
    for (name, value) in form_urlencoded::parse(body) {
        if form.insert(name.to_string(), value.into_owned()).is_some() && name != "resource" {
            let reason = format!("The parameter {name} must not be repeated");
            return Err(OAuthError::new("invalid_request", reason));
        }
    }
    // A parameter with no value is as one that is not there (RFC 6749).
    form.retain(|_, value| !value.is_empty());
    Ok(form)
}

/// The client of a request, which proved who it is in the way that it registered.
fn client(server: &Server, headers: &HeaderMap, form: &Form) -> Result<Client, OAuthError> {
    let basic = basic(headers);
    let refused = |reason: &str| OAuthError::Refused {
        status: StatusCode::UNAUTHORIZED,
        code: "invalid_client",
        description: reason.to_owned(),
        challenge: basic.is_some().then(|| r#"Basic realm="OAuth""#.to_owned()),
    };
    let posted = form.get("client_secret");
    if basic.is_some() && posted.is_some() {
        let reason = "Only one client authentication method is allowed";
        return Err(OAuthError::new("invalid_request", reason));
    }
    if let (Some(Some((id, _))), Some(posted)) = (&basic, form.get("client_id"))
        && id != posted
    {
        let reason = "client_id is not the client of the Authorization header";
        return Err(OAuthError::new("invalid_request", reason));
    }
    let (id, secret, method) = match (&basic, posted) {
        (Some(None), _) => return Err(refused("Client authentication failed")),
        (Some(Some((id, secret))), _) => (Some(id), Some(secret), "client_secret_basic"),
        (None, Some(secret)) => (form.get("client_id"), Some(secret), "client_secret_post"),
        (None, None) => (form.get("client_id"), None, "none"),
    };
    let id = id.ok_or_else(|| refused("Client ID is required"))?;
    let client = server.client(id).ok_or_else(|| refused("Client not found"))?;
    // The two are hashes of random secrets: the time of the comparison tells nothing.
    let proved = client.secret == secret.map(|secret| id_of(secret));
    if !proved || !client.auth_method.as_deref().is_none_or(|registered| registered == method) {
        return Err(refused("Client authentication failed"));
    }
    Ok(client)
}

/// The id and the secret of `Authorization: Basic …`: the inner `None` when they cannot be read.
fn basic(headers: &HeaderMap) -> Option<Option<(String, String)>> {
    let (scheme, value) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("basic") {
        return None;
    }
    let decoded = |text: &str| {
        let name = form_urlencoded::parse(text.as_bytes()).next()?.0;
        Some(name.into_owned())
    };
    Some((|| {
        let bytes = BASE64_STANDARD.decode(value.trim()).ok()?;
        let (id, secret) = str::from_utf8(&bytes).ok()?.split_once(':')?;
        Some((decoded(id)?, decoded(secret)?))
    })())
}

/// The tokens of the code of a sign-in. A code works one time: when it comes again, someone else has
/// it, and its grant ends.
async fn of_code(
    server: &Server,
    client: &Client,
    form: &Form,
) -> Result<serde_json::Value, OAuthError> {
    let refused = |reason| Err(OAuthError::new("invalid_grant", reason));
    let code = form.get("code");
    let code =
        code.ok_or_else(|| OAuthError::new("invalid_request", "Authorization code is required"))?;
    let (code, now) = (id_of(code), now()?);
    let grant = sqlx::query!(
        "SELECT id, client, redirect_uri, scope, code_challenge, code_used FROM oauth_grants
           WHERE code = ? AND expires_at > ?",
        code,
        now,
    )
    .fetch_optional(&server.database)
    .await?;
    let Some(grant) = grant else {
        return refused("Grant not found or authorization code expired");
    };
    if grant.client != client.key {
        return refused("Client ID mismatch");
    }
    if grant.code_used != 0 {
        server.end_grant(grant.id).await?;
        return refused(CODE_USED);
    }
    let verifier = form.get("code_verifier");
    let verifier =
        verifier.ok_or_else(|| OAuthError::new("invalid_request", "code_verifier is required"))?;
    let challenge = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier));
    if !is_verifier(verifier) || grant.code_challenge != Some(challenge) {
        return refused("Invalid PKCE code_verifier");
    }
    // A client of OAuth 2.1 does not send it: PKCE is in its place.
    if let Some(uri) = form.get("redirect_uri")
        && Url::parse(uri).ok().is_none_or(|uri| uri.as_str() != grant.redirect_uri)
    {
        return refused("redirect_uri does not match the authorization request");
    }
    let scope = scope(form, &grant.scope)?;

    let (refresh, access) = (random()?, random()?);
    let (kept_refresh, grant_ends) = (id_of(&refresh), now + GRANT_SECONDS);
    let mut change = server.database.begin().await?;
    let moved = sqlx::query!(
        "UPDATE oauth_grants SET code_used = 1, expires_at = ? WHERE id = ? AND code_used = 0",
        grant_ends,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    if moved.rows_affected() == 0 {
        // Another request used it since the read above.
        change.rollback().await?;
        server.end_grant(grant.id).await?;
        return refused(CODE_USED);
    }
    sqlx::query!(
        r#"INSERT INTO oauth_refresh_tokens (id, "grant") VALUES (?, ?)"#,
        kept_refresh,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    let (kept_access, access_ends) = (id_of(&access), now + ACCESS_SECONDS);
    sqlx::query!(
        r#"INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES (?, ?, ?)"#,
        kept_access,
        grant.id,
        access_ends,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(answer(server, &access, &refresh, ACCESS_SECONDS, &scope))
}

/// Whether a code verifier has the form of RFC 7636. A shorter one can be guessed from its challenge.
fn is_verifier(text: &str) -> bool {
    (43..=128).contains(&text.len())
        && text.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-._~".contains(&byte))
}

/// New tokens for a refresh token, when the issuer still signs the person in.
///
/// The newest refresh token works, and also the one before it for `AGAIN_SECONDS`. When that one comes
/// again, its new tokens take the place of those that it gave before. Each other one is old: when it
/// comes, two clients have the tokens of one sign-in, and the grant ends.
async fn of_refresh(
    server: &Server,
    client: &Client,
    form: &Form,
) -> Result<serde_json::Value, OAuthError> {
    let given = form.get("refresh_token");
    let given =
        given.ok_or_else(|| OAuthError::new("invalid_request", "Refresh token is required"))?;
    let given = id_of(given);
    let refused = |reason: &str| OAuthError::new("invalid_grant", reason);
    let id = sqlx::query_scalar!(r#"SELECT "grant" FROM oauth_refresh_tokens WHERE id = ?"#, given)
        .fetch_optional(&server.database)
        .await?;
    let id = id.ok_or_else(|| refused("Invalid refresh token"))?;
    // An issuer can give a refresh token that works one time: two refreshes of a grant cannot use the
    // same one. The grant and the token can change before the lock: the read is after it.
    let locks = &server.refreshes;
    let _turn = locks[usize::try_from(id)? % locks.len()].lock().await;
    let now = now()?;
    let grant = sqlx::query!(
        r#"SELECT oauth_grants.id, client, scope, code, upstream, expires_at, accepted_until
             FROM oauth_refresh_tokens JOIN oauth_grants ON oauth_grants.id = "grant"
             WHERE oauth_refresh_tokens.id = ? AND expires_at > ?"#,
        given,
        now,
    )
    .fetch_optional(&server.database)
    .await?;
    let grant = grant.ok_or_else(|| refused("Invalid refresh token"))?;
    if grant.client != client.key {
        return Err(refused("Client ID mismatch"));
    }
    if grant.accepted_until.is_some_and(|until| until <= now) {
        server.end_grant(grant.id).await?;
        return Err(refused("The refresh token was used before: sign in again"));
    }
    let scope = scope(form, &grant.scope)?;

    let settings = &server.settings;
    let secret = &settings.client_secret;
    let upstream = sealed::open(secret, Use::Refresh, &grant.code, &grant.upstream);
    let Some(upstream) = upstream.and_then(|token| String::from_utf8(token).ok()) else {
        server.end_grant(grant.id).await?;
        return Err(refused("The sign-in cannot be read: sign in again"));
    };
    let unavailable = |cause: &str| {
        eprintln!("aula-cloud error: a refresh at {} failed: {cause}", settings.issuer);
        OAuthError::Refused {
            status: StatusCode::SERVICE_UNAVAILABLE,
            code: "temporarily_unavailable",
            description: format!("{} is down: try again", settings.issuer),
            challenge: None,
        }
    };
    // The next refresh of the grant waits for this one.
    let asked = Issuer::refresh(server, &upstream);
    let asked = timeout(ISSUER_TIME, asked).await;
    let asked = asked.map_err(|_| unavailable("no answer in time"))??;
    let upstream = match asked {
        Refreshed::Signed { refresh } => refresh.unwrap_or(upstream),
        Refreshed::Unavailable(cause) => return Err(unavailable(&cause)),
        Refreshed::Refused => {
            server.end_grant(grant.id).await?;
            let reason = format!("{} refused the sign-in: sign in again", settings.issuer);
            return Err(refused(&reason));
        }
    };

    let (refresh, access) = (random()?, random()?);
    let (kept_refresh, kept_access) = (id_of(&refresh), id_of(&access));
    let access_ends = grant.expires_at.min(now + ACCESS_SECONDS);
    let upstream = sealed::seal(secret, Use::Refresh, &grant.code, upstream.as_bytes())?;
    let mut change = server.database.begin().await?;
    let kept =
        sqlx::query!("UPDATE oauth_grants SET upstream = ? WHERE id = ?", upstream, grant.id)
            .execute(&mut *change)
            .await?;
    if kept.rows_affected() == 0 {
        return Err(refused("The sign-in ended"));
    }
    let again = grant.accepted_until.is_some();
    sqlx::query!(
        r#"DELETE FROM oauth_tokens WHERE expires_at <= ? OR ("grant" = ? AND ?)"#,
        now,
        grant.id,
        again,
    )
    .execute(&mut *change)
    .await?;
    let until = now + AGAIN_SECONDS;
    sqlx::query!(
        r#"UPDATE oauth_refresh_tokens
             SET accepted_until = CASE id WHEN ? THEN COALESCE(accepted_until, ?) ELSE 0 END
             WHERE "grant" = ?"#,
        given,
        until,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"INSERT INTO oauth_refresh_tokens (id, "grant") VALUES (?, ?)"#,
        kept_refresh,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES (?, ?, ?)"#,
        kept_access,
        grant.id,
        access_ends,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(answer(server, &access, &refresh, access_ends - now, &scope))
}

/// Ends a refresh token with its grant, or an access token alone. A token of another client is refused
/// (RFC 7009). One that the server does not know has ended already.
async fn end(server: &Server, client: &Client, token: &str) -> Result<(), OAuthError> {
    let token = id_of(token);
    let owner = sqlx::query_scalar!(
        r#"SELECT client FROM oauth_grants WHERE id IN
             (SELECT "grant" FROM oauth_refresh_tokens WHERE id = ?1
              UNION SELECT "grant" FROM oauth_tokens WHERE id = ?1)"#,
        token,
    )
    .fetch_optional(&server.database)
    .await?;
    if owner.is_some_and(|owner| owner != client.key) {
        return Err(OAuthError::new("invalid_grant", "Client ID mismatch"));
    }
    sqlx::query!(
        r#"DELETE FROM oauth_grants
             WHERE id IN (SELECT "grant" FROM oauth_refresh_tokens WHERE id = ?)"#,
        token,
    )
    .execute(&server.database)
    .await?;
    sqlx::query!("DELETE FROM oauth_tokens WHERE id = ?", token).execute(&server.database).await?;
    Ok(())
}

/// The scopes of the grant that the client asks for: all, when it names none.
fn scope(form: &Form, granted: &str) -> Result<String, OAuthError> {
    let Some(asked) = form.get("scope").filter(|asked| !asked.trim().is_empty()) else {
        return Ok(granted.to_owned());
    };
    let kept: Vec<_> = granted
        .split_whitespace()
        .filter(|one| asked.split_whitespace().any(|asked| asked == *one))
        .collect();
    if kept.is_empty() {
        return Err(OAuthError::new("invalid_scope", "None of the requested scopes were granted"));
    }
    Ok(kept.join(" "))
}

fn answer(
    server: &Server,
    access: &str,
    refresh: &str,
    seconds: i64,
    scope: &str,
) -> serde_json::Value {
    json!({
        "access_token": access,
        "token_type": "bearer",
        "expires_in": seconds,
        "refresh_token": refresh,
        "scope": scope,
        "resource": format!("{}/mcp", server.settings.app.url),
    })
}

impl Server {
    /// Ends a grant and all its tokens.
    async fn end_grant(&self, id: i64) -> Result<(), Failure> {
        sqlx::query!("DELETE FROM oauth_grants WHERE id = ?", id).execute(&self.database).await?;
        Ok(())
    }

    /// Whether each `resource` of a form or of a query is the MCP server of the app (RFC 8707).
    pub fn asks_for_mcp(&self, form: &[u8]) -> bool {
        let app = &self.settings.app.root;
        let mut resources = form_urlencoded::parse(form)
            .filter(|(name, value)| name == "resource" && !value.is_empty());
        resources.all(|(_, resource)| {
            Url::parse(&resource).is_ok_and(|url| {
                url.origin() == app.origin() && url.path() == "/mcp" && url.fragment().is_none()
            })
        })
    }
}
