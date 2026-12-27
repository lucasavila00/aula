//! Who can open a site or an MP4 file: `docs/contracts/public-urls.md`.
//!
//! | What | Where it is |
//! | --- | --- |
//! | The cookie of the web app (`session.rs`) | The browser of a person: `/<org>/s/<site>/<path>` |
//! | A card token | The path of the card of a chat, which has no cookie: `/<org>/card/<token>/s/<site>/<path>` |
//! | A download token | The link that an agent gives to a person: `/<org>/download/<token>` |
//!
//! The first two are keys of a sign-in, and `Server::renew` says if one still works. They open a site only while the person can
//! read a project of the organization that has it. A card token opens one site. A download token opens one MP4 file,
//! for `DOWNLOAD`. The two tokens are signed: a JSON payload, which names its kind, and its HMAC-SHA256 with
//! `TOKEN_SIGNING_SECRET`, each in base64url.

use std::sync::Arc;

use aula_cloud_contract::{CARD_FILE, CardFilePath, DOWNLOAD_LINK, DownloadLinkPath};
use aula_cloud_store::exports::ExportId;
use aula_cloud_store::orgs::Org;
use aula_cloud_store::projects::Project;
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use chrono::{DateTime, TimeDelta, Utc};
use hmac::{Hmac, Mac as _};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::answer::Failure;
use crate::levels::{Member, Reader};
use crate::server::Server;
use crate::sign_in::Renewed;

/// How long a download token works. It counts at the start of the request.
pub const DOWNLOAD: TimeDelta = TimeDelta::minutes(15);

/// What a token opens. A token of one kind never opens what the other one does.
#[derive(Serialize, Deserialize)]
enum Claims {
    /// A site, for the card of a chat.
    Card { site: String, sign_in: i64 },
    /// The MP4 file with the id `file`, until the second `ends`.
    Download { file: String, ends: i64 },
}

/// What a download token opens.
pub enum Download {
    /// The MP4 file with this id.
    File(String),
    /// Nothing any more.
    Ended,
    /// This server did not sign it.
    Unknown,
}

/// What a person can do with a site.
pub enum Access {
    Open,
    Denied,
    /// The issuer is down.
    Unavailable,
}

/// The URL of `path` of a site, for the card of a chat of `member`. The token is in the path, so each file of the
/// site has it.
pub fn card_url(
    server: &Server,
    member: &Member,
    site: &str,
    path: &str,
) -> Result<String, Failure> {
    let (org, sign_in) = (member.org.address.to_string(), member.person.sign_in);
    let site = site.to_owned();
    let token = sign(server, &Claims::Card { site: site.clone(), sign_in })?;
    let file = CARD_FILE.href(&CardFilePath { org, token, site, path: path.to_owned() });
    Ok(format!("{}{file}", server.settings.app_url.url))
}

/// The access of a card with `token` to `site` in `org`.
pub async fn card(
    server: &Arc<Server>,
    org: Option<&Org>,
    token: &str,
    site: &str,
) -> Result<Access, Failure> {
    match signed(server, token)? {
        Some(Claims::Card { site: of, sign_in }) if of == site => {
            access(server, server.renew(sign_in).await?, org, site, Member::in_chat).await
        }
        _ => Ok(Access::Denied),
    }
}

/// The URL of the MP4 file `id` of `project` for the chat of a person, with no sign-in. It works until `ends`.
pub fn download_url(
    server: &Server,
    project: &Project,
    id: &ExportId,
    ends: DateTime<Utc>,
) -> Result<String, Failure> {
    let claims = Claims::Download { file: id.as_str().to_owned(), ends: ends.timestamp() };
    let link = DOWNLOAD_LINK
        .href(&DownloadLinkPath { org: project.org.to_string(), token: sign(server, &claims)? });
    Ok(format!("{}{link}", server.settings.app_url.url))
}

/// What the download token `token` opens now.
pub fn download(server: &Server, token: &str) -> Result<Download, Failure> {
    Ok(match signed(server, token)? {
        Some(Claims::Download { ends, .. }) if ends <= Utc::now().timestamp() => Download::Ended,
        Some(Claims::Download { file, .. }) => Download::File(file),
        _ => Download::Unknown,
    })
}

/// The access to `site` in `org` of the person of a key. `reader` says where the person watches. The project can be archived, and
/// the level of the person can change, after the person got the key: each request asks for the two.
pub async fn access(
    server: &Server,
    person: Renewed,
    org: Option<&Org>,
    site: &str,
    reader: fn(&Member) -> Reader,
) -> Result<Access, Failure> {
    let person = match person {
        Renewed::Signed(person) => person,
        Renewed::Ended => return Ok(Access::Denied),
        Renewed::Unavailable => return Ok(Access::Unavailable),
    };
    let member = match org {
        Some(org) => server.member(org, &person).await?,
        None => None,
    };
    Ok(match member {
        Some(member) if server.reads_site(site, &reader(&member)).await? => Access::Open,
        Some(_) | None => Access::Denied,
    })
}

fn mac(server: &Server, payload: &str) -> Result<Hmac<Sha256>, Failure> {
    let mut mac = Hmac::<Sha256>::new_from_slice(server.settings.token_signing_secret.as_bytes())?;
    mac.update(payload.as_bytes());
    Ok(mac)
}

/// The token of `claims`.
fn sign(server: &Server, claims: &Claims) -> Result<String, Failure> {
    let payload = BASE64_URL_SAFE_NO_PAD.encode(serde_json::to_vec(claims)?);
    let signature = BASE64_URL_SAFE_NO_PAD.encode(mac(server, &payload)?.finalize().into_bytes());
    Ok(format!("{payload}.{signature}"))
}

/// The claims of `token`, when this server signed it.
fn signed(server: &Server, token: &str) -> Result<Option<Claims>, Failure> {
    let Some((payload, signature)) = token.split_once('.') else { return Ok(None) };
    let Ok(signature) = BASE64_URL_SAFE_NO_PAD.decode(signature) else { return Ok(None) };
    if mac(server, payload)?.verify_slice(&signature).is_err() {
        return Ok(None);
    }
    let claims = BASE64_URL_SAFE_NO_PAD.decode(payload)?;
    Ok(Some(serde_json::from_slice(&claims)?))
}
