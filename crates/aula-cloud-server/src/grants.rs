//! Who can open a site. The session of the app does not reach the media origin.
//!
//! | What | Where it is | How it works |
//! | --- | --- | --- |
//! | A grant | The URL of the frame of a video page | A browser changes it for a cookie, one time, in 60 seconds. |
//! | The cookie `aula-media` | The browser | It opens one site for one hour. |
//! | A card token | The path of the card of a chat, which has no cookie | It opens one site for one hour. |
//!
//! A grant is a row of `media_grants`. The cookie and the card token are signed: a JSON payload and its
//! HMAC-SHA256 with the secret of the client, each in base64url.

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
use crate::server::Server;
use crate::session::{cookie, id_of, now, parameter, random};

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
    /// The end, in seconds since 1970-01-01 UTC.
    exp: i64,
}

/// What the media origin does with a request.
pub enum Access {
    Open,
    /// The answer that sets the cookie: the browser comes back with no grant.
    Granted(Response),
    Denied,
}

/// The URL of `path` of a site, for the frame of a video page. It has a grant.
#[cfg_attr(not(test), expect(dead_code, reason = "the video page of the web app uses it"))]
pub async fn frame_url(server: &Server, site: &str, path: &str) -> Result<String, Failure> {
    let grant = random()?;
    let (id, now) = (id_of(&grant), now()?);
    let end = now + GRANT_SECONDS;
    sqlx::query!("DELETE FROM media_grants WHERE expires_at <= ?", now)
        .execute(&server.database)
        .await?;
    sqlx::query!("INSERT INTO media_grants (id, site, expires_at) VALUES (?, ?, ?)", id, site, end)
        .execute(&server.database)
        .await?;
    Ok(format!("{}/s/{site}/{path}?{GRANT}={grant}", server.settings.media.url))
}

/// The URL of `path` of a site, for the card of a chat. The token is in the path, so each file of the
/// site has it.
#[cfg_attr(not(test), expect(dead_code, reason = "the tool `watch` uses it"))]
pub fn card_url(server: &Server, site: &str, path: &str) -> Result<String, Failure> {
    let token = sign(server, Kind::MediaCard, site)?;
    Ok(format!("{}/card/{token}/s/{site}/{path}", server.settings.media.url))
}

/// Whether `token` is a card token of `site`.
pub fn card(server: &Server, token: &str, site: &str) -> Result<bool, Failure> {
    valid(server, token, Kind::MediaCard, site)
}

/// The access of a request to `site`.
pub async fn authorize(
    server: &Server,
    uri: &Uri,
    headers: &HeaderMap,
    site: &str,
) -> Result<Access, Failure> {
    let Some(grant) = parameter(uri.query(), GRANT).filter(|grant| !grant.is_empty()) else {
        let open = match cookie(headers, COOKIE) {
            Some(token) => valid(server, token, Kind::MediaSession, site)?,
            None => false,
        };
        return Ok(if open { Access::Open } else { Access::Denied });
    };
    let (id, now) = (id_of(&grant), now()?);
    let used = sqlx::query!(
        "DELETE FROM media_grants WHERE id = ? AND site = ? AND expires_at > ?",
        id,
        site,
        now,
    )
    .execute(&server.database)
    .await?;
    if used.rows_affected() == 0 {
        return Ok(Access::Denied);
    }
    let rest = form_urlencoded::parse(uri.query().unwrap_or_default().as_bytes());
    let rest = form_urlencoded::Serializer::new(String::new())
        .extend_pairs(rest.filter(|(name, _)| name != GRANT))
        .finish();
    let path = uri.path();
    let to = if rest.is_empty() { path.to_owned() } else { format!("{path}?{rest}") };
    let mut answer = found(&to)?;
    // The page of the app, which is isolated, has this answer in its frame.
    put(&mut answer, [OPEN[1].clone()]);
    let token = sign(server, Kind::MediaSession, site)?;
    // The frame is on another site than the page: such a cookie needs these attributes.
    let cookie = format!(
        "{COOKIE}={token}; Path=/s/{site}/; Max-Age={TOKEN_SECONDS}; HttpOnly; SameSite=None; Secure; Partitioned"
    );
    answer.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie)?);
    Ok(Access::Granted(answer))
}

fn mac(server: &Server, payload: &str) -> Result<Hmac<Sha256>, Failure> {
    let mut mac = Hmac::<Sha256>::new_from_slice(server.settings.client_secret.as_bytes())?;
    mac.update(payload.as_bytes());
    Ok(mac)
}

/// A token of `site` for one hour.
fn sign(server: &Server, kind: Kind, site: &str) -> Result<String, Failure> {
    let claims = Claims { kind, site: site.to_owned(), exp: now()? + TOKEN_SECONDS };
    let payload = BASE64_URL_SAFE_NO_PAD.encode(serde_json::to_vec(&claims)?);
    let signature = BASE64_URL_SAFE_NO_PAD.encode(mac(server, &payload)?.finalize().into_bytes());
    Ok(format!("{payload}.{signature}"))
}

/// Whether this server signed `token` for `site`, and it has not ended.
fn valid(server: &Server, token: &str, kind: Kind, site: &str) -> Result<bool, Failure> {
    let Some((payload, signature)) = token.split_once('.') else { return Ok(false) };
    let Ok(signature) = BASE64_URL_SAFE_NO_PAD.decode(signature) else { return Ok(false) };
    if mac(server, payload)?.verify_slice(&signature).is_err() {
        return Ok(false);
    }
    // A token of another use of the secret can have other claims.
    let claims = BASE64_URL_SAFE_NO_PAD.decode(payload).ok();
    let claims = claims.and_then(|claims| serde_json::from_slice::<Claims>(&claims).ok());
    let now = now()?;
    Ok(claims.is_some_and(|claims| claims.kind == kind && claims.site == site && claims.exp > now))
}
