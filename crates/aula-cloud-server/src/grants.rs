//! Who can open a site. The cookie of the app does not reach the media origin.
//!
//! | What | Where it is | How it works |
//! | --- | --- | --- |
//! | A grant | The URL of the frame of a video page | A browser changes it for a cookie, one time, in 60 seconds. |
//! | The cookie `aula-media` | The browser | It opens one site. It has no end of its own. |
//! | A card token | The path of the card of a chat, which has no cookie | It opens one site for one hour. |
//!
//! With no key, `Server::opens` (`readers.rs`) opens the site of a published version of a public project.
//!
//! Each one is a key of a sign-in, and `Server::renew` says if it still works. A grant is a row of
//! `media_grants`. The cookie and the card token are signed: a JSON payload and its
//! HMAC-SHA256 with the secret of the client, each in base64url.

use std::sync::Arc;

use axum::http::{HeaderMap, HeaderValue, Uri, header};
use axum::response::Response;
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac as _};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use url::form_urlencoded;

use crate::answer::{Failure, found};
use crate::media::{OPEN, put};
use crate::readers::Asked;
use crate::server::Server;
use crate::session::{cookie, id_of, now, parameter, random};
use crate::sign_in::Renewed;

const COOKIE: &str = "aula-media";
const GRANT: &str = "grant";
const GRANT_SECONDS: i64 = 60;
const TOKEN_SECONDS: i64 = 3600;

/// What a signed token opens.
#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Kind {
    MediaSession,
    MediaCard,
}

#[derive(Serialize, Deserialize)]
struct Claims {
    kind: Kind,
    site: String,
    sign_in: i64,
    /// The end, in seconds since 1970-01-01 UTC. The cookie has none.
    exp: Option<i64>,
}

/// What the media origin does with a request.
pub enum Access {
    /// For a key of a sign-in.
    Signed,
    /// For anyone: the site is of a public project.
    Public,
    /// The answer that sets the cookie: the browser comes back with no grant.
    Granted(Response),
    Denied,
    /// The issuer is down.
    Unavailable,
}

/// The URL of `path` of a site that is open, for the frame of a video page of a reader. `start` is the query of
/// the place where the video starts, or empty.
pub fn open_url(server: &Server, site: &str, path: &str, start: &str) -> String {
    let query = if start.is_empty() { String::new() } else { format!("?{start}") };
    format!("{}/s/{site}/{path}{query}", server.settings.media.url)
}

/// The URL of `path` of a site, for the frame of a video page of a signed-in person. It has a grant, then
/// `start`, as in `open_url`.
pub async fn frame_url(
    server: &Server,
    sign_in: i64,
    site: &str,
    path: &str,
    start: &str,
) -> Result<String, Failure> {
    let grant = random()?;
    let (id, now) = (id_of(&grant), now()?);
    let end = now + GRANT_SECONDS;
    sqlx::query!("DELETE FROM media_grants WHERE expires_at <= ?", now)
        .execute(&server.database)
        .await?;
    sqlx::query!(
        "INSERT INTO media_grants (id, sign_in, site, expires_at) VALUES (?, ?, ?, ?)",
        id,
        sign_in,
        site,
        end,
    )
    .execute(&server.database)
    .await?;
    let start = if start.is_empty() { String::new() } else { format!("&{start}") };
    Ok(format!("{}/s/{site}/{path}?{GRANT}={grant}{start}", server.settings.media.url))
}

/// The URL of `path` of a site, for the card of a chat. The token is in the path, so each file of the
/// site has it.
pub fn card_url(server: &Server, sign_in: i64, site: &str, path: &str) -> Result<String, Failure> {
    let (site, exp) = (site.to_owned(), Some(now()? + TOKEN_SECONDS));
    let token = sign(server, &Claims { kind: Kind::MediaCard, site: site.clone(), sign_in, exp })?;
    Ok(format!("{}/card/{token}/s/{site}/{path}", server.settings.media.url))
}

/// The access of a card with `token` to `site`.
pub async fn card(server: &Arc<Server>, token: &str, site: &str) -> Result<Access, Failure> {
    access(server, signed(server, token, Kind::MediaCard, site)?).await
}

/// The access of a browser to `site`: with its key, or that of a reader.
pub async fn authorize(
    server: &Arc<Server>,
    uri: &Uri,
    headers: &HeaderMap,
    site: &str,
) -> Result<Access, Failure> {
    let access = with_key(server, uri, headers, site).await?;
    if matches!(access, Access::Denied | Access::Unavailable)
        && server.opens(Asked::Site(site)).await?
    {
        return Ok(Access::Public);
    }
    Ok(access)
}

/// The access that the grant or the cookie of a request gives to `site`.
async fn with_key(
    server: &Arc<Server>,
    uri: &Uri,
    headers: &HeaderMap,
    site: &str,
) -> Result<Access, Failure> {
    if let Some(grant) = parameter(uri.query(), GRANT) {
        let (id, now) = (id_of(&grant), now()?);
        let sign_in = sqlx::query_scalar!(
            "SELECT sign_in FROM media_grants WHERE id = ? AND site = ? AND expires_at > ?",
            id,
            site,
            now,
        )
        .fetch_optional(&server.database)
        .await?;
        if let Some(sign_in) = sign_in {
            let access = access(server, Some(sign_in)).await?;
            if !matches!(access, Access::Signed) {
                return Ok(access);
            }
            let used = sqlx::query!("DELETE FROM media_grants WHERE id = ?", id);
            if used.execute(&server.database).await?.rows_affected() == 1 {
                return Ok(Access::Granted(cookie_of(server, uri, sign_in, site)?));
            }
        }
        // A browser can load the same frame again: it has the cookie then.
    }
    let token = cookie(headers, COOKIE);
    let sign_in = token.map(|token| signed(server, token, Kind::MediaSession, site)).transpose()?;
    access(server, sign_in.flatten()).await
}

/// The access that a key of `sign_in` gives.
async fn access(server: &Arc<Server>, sign_in: Option<i64>) -> Result<Access, Failure> {
    let Some(sign_in) = sign_in else { return Ok(Access::Denied) };
    Ok(match server.renew(sign_in).await? {
        Renewed::Signed(_) => Access::Signed,
        Renewed::Ended => Access::Denied,
        Renewed::Unavailable => Access::Unavailable,
    })
}

/// The answer to a grant: the cookie, and the same URL with no grant.
fn cookie_of(server: &Server, uri: &Uri, sign_in: i64, site: &str) -> Result<Response, Failure> {
    let query = form_urlencoded::parse(uri.query().unwrap_or_default().as_bytes());
    let query = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(query.filter(|(name, _)| name != GRANT))
        .finish();
    let path = uri.path();
    let url = if query.is_empty() { path.to_owned() } else { format!("{path}?{query}") };
    let mut answer = found(&url)?;
    // The page of the app, which is isolated, has this answer in its frame.
    put(&mut answer, [OPEN[1].clone()]);
    let claims = Claims { kind: Kind::MediaSession, site: site.to_owned(), sign_in, exp: None };
    let token = sign(server, &claims)?;
    // The frame is on another site than the page: such a cookie needs these attributes. It ends with the
    // browser: each video page gives a new one.
    let cookie =
        format!("{COOKIE}={token}; Path=/s/{site}/; HttpOnly; SameSite=None; Secure; Partitioned");
    answer.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie)?);
    Ok(answer)
}

fn mac(server: &Server, payload: &str) -> Result<Hmac<Sha256>, Failure> {
    let mut mac = Hmac::<Sha256>::new_from_slice(server.settings.client_secret.as_bytes())?;
    mac.update(payload.as_bytes());
    Ok(mac)
}

/// The token of `claims`.
fn sign(server: &Server, claims: &Claims) -> Result<String, Failure> {
    let payload = BASE64_URL_SAFE_NO_PAD.encode(serde_json::to_vec(claims)?);
    let signature = BASE64_URL_SAFE_NO_PAD.encode(mac(server, &payload)?.finalize().into_bytes());
    Ok(format!("{payload}.{signature}"))
}

/// The sign-in of `token`, when this server signed it for `site` and it has not ended.
fn signed(server: &Server, token: &str, kind: Kind, site: &str) -> Result<Option<i64>, Failure> {
    let Some((payload, signature)) = token.split_once('.') else { return Ok(None) };
    let Ok(signature) = BASE64_URL_SAFE_NO_PAD.decode(signature) else { return Ok(None) };
    if mac(server, payload)?.verify_slice(&signature).is_err() {
        return Ok(None);
    }
    // A token of another use of the secret can have other claims.
    let claims = BASE64_URL_SAFE_NO_PAD.decode(payload).ok();
    let claims = claims.and_then(|claims| serde_json::from_slice::<Claims>(&claims).ok());
    let now = now()?;
    let good = |claims: &Claims| {
        claims.kind == kind && claims.site == site && claims.exp.is_none_or(|exp| exp > now)
    };
    Ok(claims.filter(good).map(|claims| claims.sign_in))
}
