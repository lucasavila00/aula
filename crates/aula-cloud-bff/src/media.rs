//! The sites, their players and their audio. `docs/contracts/public-urls.md` has the URLs and who can open each one.
//!
//! They are on the origin of the app, so nothing that a build gives runs there. A build gives only the kinds of file of
//! `sites.rs`, and each answer at a path of a build has the headers of [`guard`]. The server writes the page of a video,
//! from the player of its aula version.

use aula_cloud_contract::{
    CARD_FILE, CardFilePath, LinkFilePath, PlayerPath, SITE_FILE, SiteFilePath, WATCH_FILE,
    WatchPath,
};
use aula_cloud_store::bucket::{Bucket, Object};
use aula_cloud_store::stored::file_key;
use aula_contract::{NarrationLanguage, START_FILE, Start};
use aula_site::{ViewName, content_type, video_page};
use axum::Json;
use axum::body::Body;
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, CONTROLS, utf8_percent_encode};
use serde_json::Value;
use tokio_util::io::ReaderStream;

use crate::answer::{Failure, text};
use crate::embed;
use crate::grants::{self, Access};
use crate::pages::WebApp;
use crate::person_settings::language_of;
use crate::players::{self, Still};
use crate::server::Server;
use crate::sign_in::Renewed;
use crate::sites::{Played, VideoFile};
use crate::strangers::OpenedFile;
use aula_cloud_store::orgs::Org;

/// The headers of a file for anyone: a page of another origin can read it.
pub const OPEN: [(HeaderName, HeaderValue); 2] = [
    (header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*")),
    (
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("cross-origin"),
    ),
];
/// No search engine lists the answers to a stranger.
pub const UNLISTED: (HeaderName, HeaderValue) =
    (HeaderName::from_static("x-robots-tag"), HeaderValue::from_static("noindex"));
/// A browser keeps the type that the answer names.
pub const NO_SNIFF: (HeaderName, HeaderValue) =
    (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
/// The headers of a file of a build or of a repository. When a browser opens the file, it runs no script and has no origin.
pub const GUARD: [(HeaderName, HeaderValue); 2] = [
    NO_SNIFF,
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("sandbox; default-src 'none'")),
];
/// The policy of the page of a video, which the server writes. Only the app shows it in a frame.
const PAGE: (HeaderName, HeaderValue) =
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("frame-ancestors 'self'"));
/// The bytes that an ETag cannot have.
const QUOTED: &AsciiSet = &CONTROLS.add(b'"');

/// Puts the headers of a file of a build in the answer at `path`, when it is a path of a build: an error too. Only the
/// page of a video, which the server writes, has a policy of its own.
pub fn guard(path: &str, answer: &mut Response) {
    let of_build = SITE_FILE.read(path).is_some()
        || WATCH_FILE.read(path).is_some()
        || CARD_FILE.read(path).is_some();
    if of_build {
        for (name, value) in GUARD {
            answer.headers_mut().entry(name).or_insert(value);
        }
    }
}

/// The player of the video of a link id, for a page of another site.
pub async fn embed(
    app: WebApp,
    org: Option<Org>,
    request: Request,
    WatchPath { link_id, .. }: WatchPath,
) -> Result<Response, Failure> {
    let Some(org) = org else { return Ok(not_found()) };
    let (Parts { headers, .. }, _) = request.into_parts();
    let language = language_of(app.server.person(&headers).await?.person(), &headers);
    Ok(embed::page(&app.server, &org, &link_id, language).await?.unwrap_or_else(not_found))
}

/// A file of a site, for anyone with the link id of one of its videos.
pub async fn watch_file(
    app: WebApp,
    org: Option<Org>,
    request: Request,
    LinkFilePath { org: address, link_id, site, path }: LinkFilePath,
) -> Result<Response, Failure> {
    if request.method() == Method::OPTIONS {
        return Ok(may_ask_range());
    }
    let Some(org) = org else { return Ok(not_found()) };
    let (Parts { headers, .. }, _) = request.into_parts();
    let opened = app.server.opens_file(&org.id, &link_id, &site, &path).await?;
    let mut answer = match opened {
        Some(OpenedFile::Page(view, played)) => {
            let folder =
                WATCH_FILE.href(&LinkFilePath { org: address, link_id, site, path: String::new() });
            let language = language_of(app.server.person(&headers).await?.person(), &headers);
            return player_page(&app.server, &folder, view, language, played).await;
        }
        Some(OpenedFile::Start(played)) => {
            let folder =
                WATCH_FILE.href(&LinkFilePath { org: address, link_id, site, path: String::new() });
            let language = language_of(app.server.person(&headers).await?.person(), &headers);
            let start = start_of(&app.server, &folder, language, played.player);
            return Ok(Json(start).into_response());
        }
        Some(OpenedFile::File(file)) => {
            stored(&app.server.store.bucket, &headers, &path, file).await?
        }
        None => return Ok(not_found()),
    };
    // The player of `/<org>/embed/<link id>` loads these files, and its origin is opaque. A request has no cookie.
    put(&mut answer, OPEN);
    Ok(answer)
}

/// A file of the player of an aula version, for anyone.
pub async fn player_file(
    app: WebApp,
    (): (),
    request: Request,
    PlayerPath { version, path }: PlayerPath,
) -> Result<Response, Failure> {
    let mut answer = player(&app.server, request.headers(), &version, &path).await?;
    put(&mut answer, OPEN);
    Ok(answer)
}

/// The page or a file of a video, for a browser that signed in to the app.
pub async fn site_file(
    app: WebApp,
    org: Option<Org>,
    request: Request,
    SiteFilePath { org: address, site, path }: SiteFilePath,
) -> Result<Response, Failure> {
    let (Parts { headers, .. }, _) = request.into_parts();
    let server = &app.server;
    let person = server.person(&headers).await?;
    let signed_in = matches!(person, Renewed::Signed(_));
    let language = language_of(person.person(), &headers);
    let access = grants::access(server, person, org.as_ref(), &site).await?;
    if signed_in && matches!(access, Access::Denied) {
        // As a site that does not exist.
        return Ok(not_found());
    }
    if let (Access::Open, Some((video, view))) = (&access, video_page(&path)) {
        let Some(found) = server.site(&site).await? else { return Ok(not_found()) };
        let Some(of) = found.video(video) else { return Ok(not_found()) };
        let played = server.played(&found, of).await?;
        let folder = format!("{video}/");
        return player_page(
            server,
            &SITE_FILE.href(&SiteFilePath { org: address, site, path: folder }),
            view,
            language,
            played,
        )
        .await;
    }
    if let (Access::Open, Some((video, START_FILE))) = (&access, path.split_once('/')) {
        let Some(found) = server.site(&site).await? else { return Ok(not_found()) };
        let Some(of) = found.video(video) else { return Ok(not_found()) };
        let player = server.play(of).await?.player;
        let folder =
            SITE_FILE.href(&SiteFilePath { org: address, site, path: format!("{video}/") });
        return Ok(Json(start_of(server, &folder, language, player)).into_response());
    }
    with_access(server, &headers, &site, &path, access, "sign in to watch this video").await
}

/// A file of a video, for a card with a token.
pub async fn card_file(
    app: WebApp,
    org: Option<Org>,
    request: Request,
    CardFilePath { token, site, path, .. }: CardFilePath,
) -> Result<Response, Failure> {
    if request.method() == Method::OPTIONS {
        return Ok(may_ask_range());
    }
    let (Parts { headers, .. }, _) = request.into_parts();
    let access = grants::card(&app.server, org.as_ref(), &token, &site).await?;
    let denied = "this card link is not valid or has expired";
    let mut answer = with_access(&app.server, &headers, &site, &path, access, denied).await?;
    put(&mut answer, OPEN);
    Ok(answer)
}

/// The file at `path` of the site `hash`, for a person with the access `access`: the `localId` of its video, `/` and its name. `denied` is why there is none.
async fn with_access(
    server: &Server,
    headers: &HeaderMap,
    hash: &str,
    path: &str,
    access: Access,
    denied: &str,
) -> Result<Response, Failure> {
    Ok(match access {
        Access::Open => {
            let (video, name) = path.split_once('/').unwrap_or((path, ""));
            let site = server.site(hash).await?;
            let file = match site.as_ref().and_then(|site| site.video(video)) {
                Some(video) => server.file_of(video, name).await?,
                None => None,
            };
            match file {
                Some(file) => stored(&server.store.bucket, headers, name, file).await?,
                None => not_found(),
            }
        }
        Access::Denied => text(StatusCode::FORBIDDEN, denied),
        Access::Unavailable => text(StatusCode::SERVICE_UNAVAILABLE, server.issuer_is_down()),
    })
}

/// The answer to `OPTIONS`. The origin of the lite player is opaque, and it asks for a range: some browsers ask for the
/// permission first. The answer is the same for each token and each link id: it says nothing of them, and the request after
/// it is refused.
fn may_ask_range() -> Response {
    let mut answer = StatusCode::NO_CONTENT.into_response();
    let range = (header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("range"));
    let day = (header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400"));
    put(&mut answer, OPEN.into_iter().chain([range, day]));
    answer
}

pub fn not_found() -> Response {
    text(StatusCode::NOT_FOUND, "not found")
}

/// The start of the full player with the video `player`. `folder` is the path of its files.
fn start_of(server: &Server, folder: &str, language: NarrationLanguage, player: Value) -> Start {
    let app = server.config.app_url.url.clone();
    let files = format!("{app}{folder}");
    Start { app, files, language, player, takes: None, fills: None, page: None, chapters: None }
}

/// The page of a video: the full player of the aula version of its build. `folder` is the path of its files, and `view` what
/// the page shows. `language` is that of its controls.
async fn player_page(
    server: &Server,
    folder: &str,
    view: ViewName,
    language: NarrationLanguage,
    Played { aula, player, picture, title }: Played,
) -> Result<Response, Failure> {
    let start = start_of(server, folder, language, player);
    // The article and the slides have another loading screen.
    let still = (view == ViewName::Video).then_some(Still { picture: &picture, title: &title });
    let full = players::player(&server.store.bucket, &aula).await?.full;
    let html = players::page(server, &aula, &full, &start, still).await?;
    let mut answer = html.into_response();
    put(&mut answer, [PAGE]);
    Ok(answer)
}

/// A file of the player of aula `version`, for anyone.
async fn player(
    server: &Server,
    headers: &HeaderMap,
    version: &str,
    path: &str,
) -> Result<Response, Failure> {
    typed(&server.store.bucket, headers, &aula_cloud_store::players::key(version, path)).await
}

/// The object `key` of the bucket, with the type of its extension.
pub async fn typed(bucket: &Bucket, headers: &HeaderMap, key: &str) -> Result<Response, Failure> {
    let Some(mut answer) = whole(bucket, headers, key).await? else { return Ok(not_found()) };
    put(&mut answer, [(header::CONTENT_TYPE, HeaderValue::from_static(content_type(key)))]);
    Ok(answer)
}

/// The file `name` of a video, or the part of it that the request asks for. A picture always comes whole.
async fn stored(
    bucket: &Bucket,
    headers: &HeaderMap,
    name: &str,
    file: VideoFile,
) -> Result<Response, Failure> {
    let (mut answer, kind) = match file {
        VideoFile::Picture => {
            let picture = whole(bucket, headers, &file_key(name)).await?;
            let picture = picture.ok_or_else(|| format!("the bucket has no picture {name}"))?;
            (picture, HeaderValue::from_static("image/png"))
        }
        VideoFile::Stored(file) => {
            let answer = ranged(bucket, headers, &file_key(name), name, file.size).await?;
            (answer, HeaderValue::from_str(&file.kind)?)
        }
    };
    if answer.status() != StatusCode::NOT_MODIFIED {
        put(&mut answer, [(header::CONTENT_TYPE, kind)]);
    }
    Ok(answer)
}

/// Sets each header of `headers`.
pub fn put(answer: &mut Response, headers: impl IntoIterator<Item = (HeaderName, HeaderValue)>) {
    for (name, value) in headers {
        answer.headers_mut().insert(name, value);
    }
}

/// The answer of the object `key` of the bucket, or `None` when there is none. A key that a request chose can have a `..`:
/// no object has such a key.
pub async fn whole(
    bucket: &Bucket,
    request: &HeaderMap,
    key: &str,
) -> Result<Option<Response>, Failure> {
    if key.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return Ok(None);
    }
    let tag = match known(request, key)? {
        Tag::Known(answer) => return Ok(Some(answer)),
        Tag::New(tag) => tag,
    };
    let Some(object) = bucket.get(key, None).await? else { return Ok(None) };
    let mut answer = body(object);
    put(&mut answer, [(header::ETAG, tag)]);
    Ok(Some(answer))
}

/// The answer of the object `key`, or of the part of it that the request asks for. It has `size` bytes, and `name` never names
/// other bytes.
pub async fn ranged(
    bucket: &Bucket,
    request: &HeaderMap,
    key: &str,
    name: &str,
    size: u64,
) -> Result<Response, Failure> {
    let tag = match known(request, name)? {
        Tag::Known(answer) => return Ok(answer),
        Tag::New(tag) => tag,
    };
    let object = async |range| {
        let object = bucket.get(key, range).await?;
        object.ok_or_else(|| Failure::from(format!("the bucket has no file {name}")))
    };
    let asked = request.get(header::RANGE).and_then(|range| range.to_str().ok());
    let mut answer = match range(asked, size) {
        Range::Whole => body(object(None).await?),
        Range::Part { first, last } => {
            let mut answer = body(object(Some((first, last))).await?);
            *answer.status_mut() = StatusCode::PARTIAL_CONTENT;
            let part = HeaderValue::from_str(&format!("bytes {first}-{last}/{size}"))?;
            put(&mut answer, [(header::CONTENT_RANGE, part)]);
            answer
        }
        Range::None => {
            let part = HeaderValue::from_str(&format!("bytes */{size}"))?;
            (StatusCode::RANGE_NOT_SATISFIABLE, [(header::CONTENT_RANGE, part)]).into_response()
        }
    };
    let bytes = HeaderValue::from_static("bytes");
    put(&mut answer, [(header::ETAG, tag), (header::ACCEPT_RANGES, bytes)]);
    Ok(answer)
}

/// The bytes of `object` as an answer: a stream.
pub fn body(Object { size, body }: Object) -> Response {
    let mut answer = Body::from_stream(ReaderStream::new(body.into_async_read())).into_response();
    put(&mut answer, [(header::CONTENT_LENGTH, HeaderValue::from(size))]);
    answer
}

/// The ETag of a file, and whether the browser has the file.
enum Tag {
    /// The browser has it: the answer 304.
    Known(Response),
    New(HeaderValue),
}

/// The ETag of the file with the name `name`. A name never gets other bytes.
fn known(request: &HeaderMap, name: &str) -> Result<Tag, Failure> {
    let name = utf8_percent_encode(name, QUOTED).to_string();
    let tag = format!("\"{name}\"");
    let asked = request.get(header::IF_NONE_MATCH).and_then(|asked| asked.to_str().ok());
    let known = asked
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .any(|asked| asked == "*" || asked.strip_prefix("W/").unwrap_or(asked) == tag);
    let tag = HeaderValue::from_str(&tag)?;
    Ok(if known {
        Tag::Known((StatusCode::NOT_MODIFIED, [(header::ETAG, tag)]).into_response())
    } else {
        Tag::New(tag)
    })
}

/// The bytes of a file that a request asks for.
#[derive(Debug, PartialEq)]
enum Range {
    Whole,
    Part {
        first: u64,
        last: u64,
    },
    /// The file has none of them.
    None,
}

/// The range of the header `Range` of a file of `size` bytes. A header with another unit or with more
/// than one range gives the whole file.
fn range(asked: Option<&str>, size: u64) -> Range {
    let parts = asked.and_then(|asked| asked.trim().strip_prefix("bytes=")?.split_once('-'));
    let Some((first, last)) = parts else { return Range::Whole };
    let number = |text: &str| (!text.is_empty()).then(|| text.parse::<u64>());
    let (first, last) = match (number(first), number(last)) {
        (None, None) | (Some(Err(_)), _) | (_, Some(Err(_))) => return Range::Whole,
        (Some(Ok(first)), None) => (first, size.saturating_sub(1)),
        (Some(Ok(first)), Some(Ok(last))) => (first, last.min(size.saturating_sub(1))),
        (None, Some(Ok(0))) => return Range::None,
        (None, Some(Ok(end))) => (size.saturating_sub(end), size.saturating_sub(1)),
    };
    if first >= size || last < first { Range::None } else { Range::Part { first, last } }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_range_is_in_the_file() {
        for (asked, expected) in [
            (None, Range::Whole),
            (Some("items=0-1"), Range::Whole),
            (Some("bytes=0-1,4-5"), Range::Whole),
            (Some("bytes=-"), Range::Whole),
            (Some("bytes=0-99"), Range::Part { first: 0, last: 9 }),
            (Some("bytes=4-"), Range::Part { first: 4, last: 9 }),
            (Some("bytes=-3"), Range::Part { first: 7, last: 9 }),
            (Some("bytes=-30"), Range::Part { first: 0, last: 9 }),
            (Some("bytes=10-"), Range::None),
            (Some("bytes=5-4"), Range::None),
            (Some("bytes=-0"), Range::None),
        ] {
            assert_eq!(range(asked, 10), expected, "{asked:?}");
        }
        assert_eq!(range(Some("bytes=0-"), 0), Range::None);
    }
}
