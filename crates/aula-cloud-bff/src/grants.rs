//! Who can open a site: `docs/contracts/public-urls.md`.
//!
//! | What | Where it is |
//! | --- | --- |
//! | The cookie of the web app (`session.rs`) | The browser of a person: `/s/<site id>/<path>` |
//! | A card token | The path of the card of a chat, which has no cookie: `/card/<token>/s/<site id>/<path>` |
//!
//! Each one is a key of a sign-in, and `Server::renew` says if it still works. It opens a site of an archived
//! project only while the person can read that project. A card token opens one site. It is signed: a JSON payload and
//! its HMAC-SHA256 with the secret of the client, each in base64url.

use std::sync::Arc;

use aula_cloud_contract::{CARD_FILE, CardFilePath};
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac as _};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::answer::Failure;
use crate::levels::Reader;
use crate::server::Server;
use crate::sign_in::{Person, Renewed};

/// What a card token opens.
#[derive(Serialize, Deserialize)]
struct Claims {
    site: String,
    sign_in: i64,
}

/// What a person can do with a site.
pub enum Access {
    Open {
        /// The project of the site is archived: the player takes no comment.
        archived: bool,
    },
    Denied,
    /// The issuer is down.
    Unavailable,
}

/// The URL of `path` of a site, for the card of a chat. The token is in the path, so each file of the
/// site has it.
pub fn card_url(server: &Server, sign_in: i64, site: &str, path: &str) -> Result<String, Failure> {
    let site = site.to_owned();
    let token = sign(server, &Claims { site: site.clone(), sign_in })?;
    let file = CARD_FILE.href(&CardFilePath { token, site, path: path.to_owned() });
    Ok(format!("{}{file}", server.settings.app_url.url))
}

/// The access of a card with `token` to `site`.
pub async fn card(server: &Arc<Server>, token: &str, site: &str) -> Result<Access, Failure> {
    match signed(server, token, site)? {
        Some(sign_in) => access(server, server.renew(sign_in).await?, site, Person::in_chat).await,
        None => Ok(Access::Denied),
    }
}

/// The access to `site` of the person of a key. `reader` says where the person watches. The project can be archived, and
/// the level of the person can change, after the person got the key: each request asks for the two.
pub async fn access(
    server: &Server,
    person: Renewed,
    site: &str,
    reader: fn(&Person) -> Reader,
) -> Result<Access, Failure> {
    Ok(match person {
        Renewed::Signed(person) => {
            let archived = server.archived_site(site).await?;
            if archived && !reader(&person).reads_archived() {
                Access::Denied
            } else {
                Access::Open { archived }
            }
        }
        Renewed::Ended => Access::Denied,
        Renewed::Unavailable => Access::Unavailable,
    })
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

/// The sign-in of `token`, when this server signed it for `site`.
fn signed(server: &Server, token: &str, site: &str) -> Result<Option<i64>, Failure> {
    let Some((payload, signature)) = token.split_once('.') else { return Ok(None) };
    let Ok(signature) = BASE64_URL_SAFE_NO_PAD.decode(signature) else { return Ok(None) };
    if mac(server, payload)?.verify_slice(&signature).is_err() {
        return Ok(None);
    }
    // A token of another use of the secret can have other claims.
    let claims = BASE64_URL_SAFE_NO_PAD.decode(payload).ok();
    let claims = claims.and_then(|claims| serde_json::from_slice::<Claims>(&claims).ok());
    Ok(claims.filter(|claims| claims.site == site).map(|claims| claims.sign_in))
}
