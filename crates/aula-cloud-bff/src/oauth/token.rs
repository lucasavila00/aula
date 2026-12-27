//! `/<space>/token`: a client gives its code or its refresh token, and gets tokens. It ends a token there too
//! (RFC 7009).

use std::collections::HashMap;
use std::sync::Arc;

use aula_cloud_contract::{MCP, SpacePath, TOKEN};
use aula_cloud_store::random;
use axum::Json;
use axum::body::Body;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use base64::Engine as _;
use base64::prelude::{BASE64_STANDARD, BASE64_URL_SAFE_NO_PAD};
use serde_json::json;
use sha2::{Digest as _, Sha256};
use url::{Url, form_urlencoded};

use super::client::Client;
use super::{NOT_KEPT, OAuthError, read};
use crate::levels::Entered;
use crate::server::Server;
use crate::session::id_of;
use crate::spaces::Space;

/// An access token lasts one hour. A refresh token has no end of its own.
const ACCESS_SECONDS: i64 = 3600;

type Form = HashMap<String, String>;

/// Gives the client its tokens.
pub async fn token(
    server: &Arc<Server>,
    space: Space,
    headers: &HeaderMap,
    body: Body,
) -> Result<Response, OAuthError> {
    let body = read(body, TOKEN.most()).await?;
    let form = form(headers, &body)?;
    let client = client(server, headers, &form)?;
    let grant_type = form.get("grant_type").map(String::as_str);
    let Some(grant_type) = grant_type else {
        let token = form.get("token");
        let token = token.ok_or_else(|| OAuthError::new("unsupported_grant_type", UNSUPPORTED))?;
        end(server, &space, &client, token).await?;
        return Ok((StatusCode::OK, NOT_KEPT).into_response());
    };
    if !server.asks_for_mcp(&space, &body) {
        let reason = "The resource is not the one of this server";
        return Err(OAuthError::new("invalid_target", reason));
    }
    let answer = match grant_type {
        "authorization_code" => of_code(server, space, &client, &form).await?,
        "refresh_token" => of_refresh(server, space, &client, &form).await?,
        _ => return Err(OAuthError::new("unsupported_grant_type", UNSUPPORTED)),
    };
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
/// it, and its sign-in ends.
async fn of_code(
    server: &Arc<Server>,
    space: Space,
    client: &Client,
    form: &Form,
) -> Result<serde_json::Value, OAuthError> {
    let refused = |reason| Err(OAuthError::new("invalid_grant", reason));
    let code = form.get("code");
    let code =
        code.ok_or_else(|| OAuthError::new("invalid_request", "Authorization code is required"))?;
    let code = id_of(code);
    let grant = sqlx::query!(
        "SELECT id, client, redirect_uri, scope, code_challenge, code_used FROM oauth_grants
           WHERE code = $1 AND space = $2 AND (code_used OR code_ends > now())",
        code,
        space.id.key(),
    )
    .fetch_optional(&server.store.database)
    .await?;
    let Some(grant) = grant else {
        return refused("Grant not found or authorization code expired");
    };
    if grant.client != client.key {
        return refused("Client ID mismatch");
    }
    if grant.code_used {
        server.authentication.end(grant.id).await?;
        return refused(CODE_USED);
    }
    let verifier = form.get("code_verifier");
    let verifier =
        verifier.ok_or_else(|| OAuthError::new("invalid_request", "code_verifier is required"))?;
    let challenge = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier));
    if !is_verifier(verifier) || grant.code_challenge != challenge {
        return refused("Invalid PKCE code_verifier");
    }
    // A client of OAuth 2.1 does not send it: PKCE is in its place.
    if let Some(uri) = form.get("redirect_uri")
        && Url::parse(uri).ok().is_none_or(|uri| uri.as_str() != grant.redirect_uri)
    {
        return refused("redirect_uri does not match the authorization request");
    }
    let resource = resource(server, &space);
    renewed(server, space, grant.id).await?;

    let (refresh, access) = (random()?, random()?);
    let kept_refresh = id_of(&refresh);
    let mut change = server.store.database.begin().await?;
    let moved = sqlx::query!(
        "UPDATE oauth_grants SET code_used = TRUE WHERE id = $1 AND NOT code_used",
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    if moved.rows_affected() == 0 {
        // Another request used it since the read above.
        change.rollback().await?;
        server.authentication.end(grant.id).await?;
        return refused(CODE_USED);
    }
    sqlx::query!(
        r#"INSERT INTO oauth_refresh_tokens (id, "grant") VALUES ($1, $2)"#,
        kept_refresh,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    let kept_access = id_of(&access);
    sqlx::query!(
        r#"INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES ($1, $2, now() + make_interval(secs => $3::BIGINT))"#,
        kept_access,
        grant.id,
        ACCESS_SECONDS,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(answer(&resource, &access, &refresh, &grant.scope))
}

/// Whether a code verifier has the form of RFC 7636. A shorter one can be guessed from its challenge.
fn is_verifier(text: &str) -> bool {
    (43..=128).contains(&text.len())
        && text.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-._~".contains(&byte))
}

/// Lets a client go on when its sign-in is that of a member of `space`.
async fn renewed(server: &Server, space: Space, sign_in: i64) -> Result<(), OAuthError> {
    let provider = space.provider.clone();
    match server.enter(space, sign_in).await? {
        Entered::Member(_) => Ok(()),
        Entered::Ended | Entered::NotMember => {
            Err(OAuthError::new("invalid_grant", "The sign-in ended: sign in again"))
        }
        Entered::Unavailable => Err(OAuthError::Refused {
            status: StatusCode::SERVICE_UNAVAILABLE,
            code: "temporarily_unavailable",
            description: provider.try_again(),
            challenge: None,
        }),
    }
}

/// New tokens for a refresh token.
///
/// The newest refresh token works, and also the one before it for 60 seconds, for a client that lost the answer. When that one comes
/// again, its new tokens take the place of those that it gave before. Each other one is old: when it
/// comes, two clients have the tokens of one sign-in, and the sign-in ends.
async fn of_refresh(
    server: &Arc<Server>,
    space: Space,
    client: &Client,
    form: &Form,
) -> Result<serde_json::Value, OAuthError> {
    let given = form.get("refresh_token");
    let given =
        given.ok_or_else(|| OAuthError::new("invalid_request", "Refresh token is required"))?;
    let given = id_of(given);
    let refused = |reason: &str| OAuthError::new("invalid_grant", reason);
    let unknown = || refused("Invalid refresh token");
    let id = sqlx::query_scalar!(
        r#"SELECT "grant" FROM oauth_refresh_tokens JOIN oauth_grants ON oauth_grants.id = "grant"
           WHERE oauth_refresh_tokens.id = $1 AND space = $2"#,
        given,
        space.id.key(),
    )
    .fetch_optional(&server.store.database)
    .await?;
    let id = id.ok_or_else(unknown)?;
    let resource = resource(server, &space);
    renewed(server, space, id).await?;

    // One refresh of a grant at a time. The token is read after the lock: two refreshes with the same token do not
    // read the same state of it.
    let mut change = server.store.database.begin().await?;
    let grant =
        sqlx::query!("SELECT id, client, scope FROM oauth_grants WHERE id = $1 FOR UPDATE", id)
            .fetch_optional(&mut *change)
            .await?;
    let grant = grant.ok_or_else(unknown)?;
    if grant.client != client.key {
        return Err(refused("Client ID mismatch"));
    }
    let given_now = sqlx::query!(
        r#"SELECT accepted_until IS NOT NULL AS "again!", COALESCE(accepted_until <= now(), FALSE) AS "old!"
             FROM oauth_refresh_tokens WHERE id = $1"#,
        given,
    )
    .fetch_one(&mut *change)
    .await?;
    if given_now.old {
        change.rollback().await?;
        server.authentication.end(grant.id).await?;
        return Err(refused("The refresh token was used before: sign in again"));
    }
    let (refresh, access) = (random()?, random()?);
    let (kept_refresh, kept_access) = (id_of(&refresh), id_of(&access));
    sqlx::query!(
        r#"DELETE FROM oauth_tokens WHERE expires_at <= now() OR ("grant" = $1 AND $2)"#,
        grant.id,
        given_now.again,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"UPDATE oauth_refresh_tokens
             SET accepted_until = CASE id WHEN $1 THEN COALESCE(accepted_until, now() + interval '60 seconds')
               ELSE '-infinity' END
             WHERE "grant" = $2 AND accepted_until IS DISTINCT FROM '-infinity'"#,
        given,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"INSERT INTO oauth_refresh_tokens (id, "grant") VALUES ($1, $2)"#,
        kept_refresh,
        grant.id,
    )
    .execute(&mut *change)
    .await?;
    sqlx::query!(
        r#"INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES ($1, $2, now() + make_interval(secs => $3::BIGINT))"#,
        kept_access,
        grant.id,
        ACCESS_SECONDS,
    )
    .execute(&mut *change)
    .await?;
    change.commit().await?;
    Ok(answer(&resource, &access, &refresh, &grant.scope))
}

/// Ends a refresh token with its sign-in, or an access token alone. A token of another client is refused
/// (RFC 7009). One that the space does not know has ended already.
async fn end(
    server: &Server,
    space: &Space,
    client: &Client,
    token: &str,
) -> Result<(), OAuthError> {
    let token = id_of(token);
    let owner = sqlx::query_scalar!(
        r#"SELECT client FROM oauth_grants WHERE space = $2 AND id IN
             (SELECT "grant" FROM oauth_refresh_tokens WHERE id = $1
              UNION SELECT "grant" FROM oauth_tokens WHERE id = $1)"#,
        token,
        space.id.key(),
    )
    .fetch_optional(&server.store.database)
    .await?;
    let Some(owner) = owner else { return Ok(()) };
    if owner != client.key {
        return Err(OAuthError::new("invalid_grant", "Client ID mismatch"));
    }
    sqlx::query!(
        r#"DELETE FROM sign_ins
             WHERE id IN (SELECT "grant" FROM oauth_refresh_tokens WHERE id = $1)"#,
        token,
    )
    .execute(&server.store.database)
    .await?;
    sqlx::query!("DELETE FROM oauth_tokens WHERE id = $1", token)
        .execute(&server.store.database)
        .await?;
    Ok(())
}

/// The URL of the MCP server of `space`.
fn resource(server: &Server, space: &Space) -> String {
    let path = SpacePath { space: space.address.to_string() };
    format!("{}{}", server.settings.app_url.url, MCP.href(&path))
}

fn answer(resource: &str, access: &str, refresh: &str, scope: &str) -> serde_json::Value {
    json!({
        "access_token": access,
        "token_type": "bearer",
        "expires_in": ACCESS_SECONDS,
        "refresh_token": refresh,
        "scope": scope,
        "resource": resource,
    })
}

impl Server {
    /// Whether each `resource` of a form or of a query is the MCP server of `space` (RFC 8707).
    pub fn asks_for_mcp(&self, space: &Space, form: &[u8]) -> bool {
        let app = &self.settings.app_url.root;
        let mut resources = form_urlencoded::parse(form)
            .filter(|(name, value)| name == "resource" && !value.is_empty());
        resources.all(|(_, resource)| {
            Url::parse(&resource).is_ok_and(|url| {
                url.origin() == app.origin()
                    && MCP.read(url.path()).is_some_and(|path| path.space == space.address.as_str())
                    && url.fragment().is_none()
            })
        })
    }
}
