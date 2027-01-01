//! Who can open a site or an MP4 file, or use the voices: `docs/contracts/public-urls.md`.
//!
//! | What | Where it is |
//! | --- | --- |
//! | The cookie of the web app (`session.rs`) | The browser of a person: `/<org>/s/<site>/<path>` |
//! | A card token | The path of the card of a chat, which has no cookie: `/<org>/card/<token>/s/<site>/<path>` |
//! | A download token | The link that an agent gives to a person: `/<org>/download/<token>` |
//! | A speech token | The narration URL of a person: `/<org>/speech/<token>` |
//!
//! The cookie, a card token and a speech token are keys of a sign-in, and `Server::renew` says if one still works. The first
//! two open a site only while the person can read a project of the organization that has it. A card token opens one site. A
//! download token opens one MP4 file, for `DOWNLOAD`. A speech token opens the voices of the install, for `SPEECH`, while the
//! role of the person in its organization has the right. The three tokens are signed: a JSON payload, which names its kind, and its HMAC-SHA256 with
//! `TOKEN_SIGNING_SECRET`, each in base64url.

use std::sync::Arc;

use aula_cloud_contract::{CARD_FILE, CardFilePath, DOWNLOAD_LINK, DownloadLinkPath, Refusal};
use aula_cloud_rules::Right;
use aula_cloud_store::orgs::Org;
use aula_cloud_store::projects::Project;
use aula_cloud_store::tasks::TaskId;
use base64::Engine as _;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use chrono::{DateTime, TimeDelta, Utc};
use hmac::{Hmac, Mac as _};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::answer::Failure;
use crate::roles::{Allowed, Member};
use crate::server::Server;
use crate::sign_in::Renewed;

/// How long a download token works. It counts at the start of the request.
pub const DOWNLOAD: TimeDelta = TimeDelta::minutes(15);

/// How long a narration URL works: as long as a write token of git.
pub const SPEECH: TimeDelta = TimeDelta::hours(1);

/// What a token opens. A token of one kind never opens what the other one does.
#[derive(Serialize, Deserialize)]
enum Claims {
    /// A site, for the card of a chat.
    Card { site: String, sign_in: i64 },
    /// The MP4 file of the download `id`, until the second `ends`.
    Download { id: TaskId, ends: i64 },
    /// The voices of the install, for the person of `sign_in` in the organization with the id `org`, until the second `ends`.
    Speech { org: String, sign_in: i64, ends: i64 },
}

/// Who asks with a speech token.
pub enum Speaker {
    Member(Member),
    /// The role of the person no longer has the right: why.
    Refused(Refusal),
    /// The hour is over, or the person signed out or left the organization.
    Ended,
    /// This server did not sign it for this organization.
    Unknown,
    /// The issuer is down.
    Unavailable,
}

/// What a download token opens.
pub enum Opens {
    /// The MP4 file of this download.
    File(TaskId),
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
    Ok(format!("{}{file}", server.config.app_url.url))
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
            access(server, server.renew(sign_in).await?, org, site).await
        }
        _ => Ok(Access::Denied),
    }
}

/// The URL of the MP4 file of the download `id` of `project` for the chat of a person, with no sign-in. It works until `ends`.
pub fn download_url(
    server: &Server,
    project: &Project,
    id: TaskId,
    ends: DateTime<Utc>,
) -> Result<String, Failure> {
    let claims = Claims::Download { id, ends: ends.timestamp() };
    let link = DOWNLOAD_LINK
        .href(&DownloadLinkPath { org: project.org.to_string(), token: sign(server, &claims)? });
    Ok(format!("{}{link}", server.config.app_url.url))
}

/// What the download token `token` opens now.
pub fn download(server: &Server, token: &str) -> Result<Opens, Failure> {
    Ok(match signed(server, token)? {
        Some(Claims::Download { ends, .. }) if ends <= Utc::now().timestamp() => Opens::Ended,
        Some(Claims::Download { id, .. }) => Opens::File(id),
        _ => Opens::Unknown,
    })
}

/// A narration URL of the person. It works until `ends`.
pub fn narration_url(
    server: &Server,
    Allowed { person, org, .. }: &Allowed,
    ends: DateTime<Utc>,
) -> Result<String, Failure> {
    let (of, sign_in) = (org.id.key().to_owned(), person.sign_in);
    let token = sign(server, &Claims::Speech { org: of, sign_in, ends: ends.timestamp() })?;
    let app = &server.config.app_url.url;
    Ok(format!("{app}/{}/speech/{token}", org.address))
}

/// Who asks with the speech token `token` at a path of `org`.
pub async fn speaker(
    server: &Arc<Server>,
    org: Option<&Org>,
    token: &str,
) -> Result<Speaker, Failure> {
    let (Some(org), Some(Claims::Speech { org: of, sign_in, ends })) =
        (org, signed(server, token)?)
    else {
        return Ok(Speaker::Unknown);
    };
    if org.id.key() != of {
        return Ok(Speaker::Unknown);
    }
    if ends <= Utc::now().timestamp() {
        return Ok(Speaker::Ended);
    }
    let person = match server.renew(sign_in).await? {
        Renewed::Signed(person) => person,
        Renewed::Ended => return Ok(Speaker::Ended),
        Renewed::Unavailable => return Ok(Speaker::Unavailable),
    };
    let Some(member) = server.member(org, &person).await? else { return Ok(Speaker::Ended) };
    Ok(match member.allow(Right::UseNarrationUrl) {
        Ok(_) => Speaker::Member(member),
        Err(why) => Speaker::Refused(why),
    })
}

/// The access to `site` in `org` of the person of a key. The project can be archived, and
/// the role of the person can change, after the person got the key: each request asks for the two.
pub async fn access(
    server: &Server,
    person: Renewed,
    org: Option<&Org>,
    site: &str,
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
        Some(member) if server.reads_site(site, &member.reader()).await? => Access::Open,
        Some(_) | None => Access::Denied,
    })
}

fn mac(server: &Server, payload: &str) -> Result<Hmac<Sha256>, Failure> {
    let mut mac = Hmac::<Sha256>::new_from_slice(server.config.token_signing_secret.as_bytes())?;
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
