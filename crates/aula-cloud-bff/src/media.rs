//! The sites, their players and their audio. `docs/contracts/public-urls.md` has the URLs and who can open each one.
//!
//! They are on the origin of the app, so nothing that a build gives runs there. A build gives only the kinds of file of
//! `sites.rs`, and each answer at a path of a build has the headers of [`guard`]. The server writes the page of a video,
//! from the player of npm.

use aula_cloud_contract::{
    CARD_FILE, CardFilePath, KeyFilePath, PlayerPath, SITE_FILE, STILL, SiteFilePath, WATCH_FILE,
    WatchPath,
};
use aula_cloud_store::bucket::{Bucket, Object};
use aula_cloud_store::sites::{StoredFile, key};
use aula_contract::{FullStart, HOST_FILE, HostData, MIX_FOLDER, PrebuiltSite};
use aula_site::{View, content_type};
use axum::body::Body;
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, CONTROLS, utf8_percent_encode};
use tokio_util::io::ReaderStream;

use crate::answer::{Failure, SAME_ORIGIN, text};
use crate::embed;
use crate::grants::{self, Access};
use crate::pages::WebApp;
use crate::players;
use crate::server::Server;
use crate::sign_in::Person;
use crate::sites::VideoPage;
use crate::strangers::OpenedFile;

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
/// The headers of an answer at a path of a build. When a browser opens the file, it runs no script and has no origin.
const GUARD: [(HeaderName, HeaderValue); 2] = [
    (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("sandbox; default-src 'none'")),
];
/// The headers of the page of a video, which the server writes. Only the app shows it in a frame.
const PAGE: [(HeaderName, HeaderValue); 2] = [
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("frame-ancestors 'self'")),
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
];
/// The bytes that an ETag cannot have.
const QUOTED: &AsciiSet = &CONTROLS.add(b'"');

/// Puts the headers of a file of a build in the answer at `path`, when it is a path of a build: an error too. Only the
/// page of a video, which the server writes, has a policy of its own.
pub fn guard(path: &str, answer: &mut Response) {
    let of_build = SITE_FILE.read(path).is_some()
        || WATCH_FILE.read(path).is_some()
        || CARD_FILE.read(path).is_some()
        || STILL.read(path).is_some();
    if of_build {
        for (name, value) in GUARD {
            answer.headers_mut().entry(name).or_insert(value);
        }
    }
}

/// The player of the video of a key, for a page of another site.
pub async fn embed(
    app: WebApp,
    (): (),
    _: Request,
    WatchPath { key }: WatchPath,
) -> Result<Response, Failure> {
    Ok(embed::page(&app.server, &key).await?.unwrap_or_else(not_found))
}

/// A file of a site, for anyone with the key of one of its videos.
pub async fn watch_file(
    app: WebApp,
    (): (),
    request: Request,
    KeyFilePath { key, site, path }: KeyFilePath,
) -> Result<Response, Failure> {
    if request.method() == Method::OPTIONS {
        return Ok(may_ask_range());
    }
    let (Parts { headers, .. }, _) = request.into_parts();
    let opened = app.server.opens_file(&key, &site, &path).await?;
    let mut answer = match opened {
        Some(OpenedFile::Page(page)) => {
            let folder = WATCH_FILE.href(&KeyFilePath { key, site, path: String::new() });
            return video_page(&app.server, &folder, page).await;
        }
        Some(OpenedFile::Host { video }) => {
            host_data(&app.server, &site, Viewer::Stranger { video: &video }).await?
        }
        Some(OpenedFile::Stored(file)) => {
            stored(&app.server.store.bucket, &headers, &path, &file, false).await?
        }
        None => return Ok(not_found()),
    };
    // The player of `/embed/<key>` loads these files, and its origin is opaque. A request has no cookie.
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

/// A file of a site, for a browser that signed in to the app.
pub async fn site_file(
    app: WebApp,
    (): (),
    request: Request,
    SiteFilePath { site, path }: SiteFilePath,
) -> Result<Response, Failure> {
    let (Parts { headers, .. }, _) = request.into_parts();
    let server = &app.server;
    let person = server.person(&headers).await?;
    let access = grants::access(server, person, &site, Person::in_web_app).await?;
    if let (Access::Open { .. }, Some(video)) = (&access, page_of(&path)) {
        return match server.video_page(&site, video).await? {
            Some(page) => {
                let folder = SITE_FILE.href(&SiteFilePath { site, path: String::new() });
                video_page(server, &folder, page).await
            }
            None => Ok(not_found()),
        };
    }
    with_access(server, &headers, &site, &path, access, "sign in to watch this video").await
}

/// A file of a site, for a card with a token.
pub async fn card_file(
    app: WebApp,
    (): (),
    request: Request,
    CardFilePath { token, site, path }: CardFilePath,
) -> Result<Response, Failure> {
    if request.method() == Method::OPTIONS {
        return Ok(may_ask_range());
    }
    let (Parts { headers, .. }, _) = request.into_parts();
    let access = grants::card(&app.server, &token, &site).await?;
    let denied = "this card link is not valid or has expired";
    let mut answer = with_access(&app.server, &headers, &site, &path, access, denied).await?;
    put(&mut answer, OPEN);
    Ok(answer)
}

/// The file `path` of the site `id`, for a person with the access `access`. `denied` is why there is none.
async fn with_access(
    server: &Server,
    headers: &HeaderMap,
    id: &str,
    path: &str,
    access: Access,
    denied: &str,
) -> Result<Response, Failure> {
    Ok(match access {
        Access::Open { archived } if path == HOST_FILE => {
            host_data(server, id, Viewer::Person { archived }).await?
        }
        Access::Open { .. } => match server.site_file(id, path).await? {
            Some(file) => stored(&server.store.bucket, headers, path, &file, true).await?,
            None => not_found(),
        },
        Access::Denied => text(StatusCode::FORBIDDEN, denied),
        Access::Unavailable => text(StatusCode::SERVICE_UNAVAILABLE, server.try_again()),
    })
}

/// The answer to `OPTIONS`. The origin of the lite player is opaque, and it asks for a range: some browsers ask for the
/// permission first. The answer is the same for each token and each key: it says nothing of them, and the request after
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

/// The id of the video whose page is at `path` of a site: a view of the video.
pub fn page_of(path: &str) -> Option<&str> {
    let folders = View::ALL.map(|view| format!("/{}", view.folder()));
    let mut videos = folders.iter().filter_map(|folder| path.strip_suffix(folder.as_str()));
    videos.find(|video| !video.contains('/'))
}

/// The page of a video: the full player of the aula version of its build. `folder` is the path of the site.
async fn video_page(
    server: &Server,
    folder: &str,
    VideoPage { aula, page }: VideoPage,
) -> Result<Response, Failure> {
    let start = FullStart { site: format!("{}{folder}", server.settings.app_url.url), page };
    let full = players::pages(&server.store.bucket, &aula).await?.full;
    let html = players::page(server, &aula, &full, "aula-full", &start).await?;
    let mut answer = html.into_response();
    put(&mut answer, PAGE);
    Ok(answer)
}

/// A file of the player of aula `version`, for anyone.
async fn player(
    server: &Server,
    headers: &HeaderMap,
    version: &str,
    path: &str,
) -> Result<Response, Failure> {
    let Some(mut answer) =
        whole(&server.store.bucket, headers, &aula_cloud_store::players::key(version, path))
            .await?
    else {
        return Ok(not_found());
    };
    put(&mut answer, [SAME_ORIGIN]);
    put(
        &mut answer,
        [
            (header::CONTENT_TYPE, HeaderValue::from_static(content_type(path))),
            (header::CACHE_CONTROL, HeaderValue::from_static(aula_cdn::cache_control(path, false))),
        ],
    );
    Ok(answer)
}

/// Who asks for a file of a site.
#[derive(Clone, Copy)]
enum Viewer<'a> {
    /// A person with no sign-in, who watches only `video`.
    Stranger { video: &'a str },
    /// A signed-in person, who can open each file. `archived`: the project of the site is archived.
    Person { archived: bool },
}

/// The file `path` of a site, or the part of it that the request asks for. `signed`: a person must sign in to get it.
async fn stored(
    bucket: &Bucket,
    headers: &HeaderMap,
    path: &str,
    file: &StoredFile,
    signed: bool,
) -> Result<Response, Failure> {
    let mut answer = ranged(bucket, headers, file).await?;
    put(&mut answer, [SAME_ORIGIN]);
    if answer.status() != StatusCode::RANGE_NOT_SATISFIABLE {
        let kept = HeaderValue::from_static(aula_cdn::cache_control(path, signed));
        put(&mut answer, [(header::CACHE_CONTROL, kept)]);
    }
    if answer.status() != StatusCode::NOT_MODIFIED {
        put(&mut answer, [(header::CONTENT_TYPE, HeaderValue::from_str(&file.kind)?)]);
    }
    Ok(answer)
}

/// `aula-host.json`: what the player needs of its host. For a stranger, it has only the one video. The page
/// takes a comment only of a signed-in person, and only while the project is not archived.
async fn host_data(server: &Server, id: &str, viewer: Viewer<'_>) -> Result<Response, Failure> {
    let (only, comment) = match viewer {
        Viewer::Stranger { video } => (Some(video), false),
        Viewer::Person { archived } => (None, !archived),
    };
    let videos = sqlx::query!(
        "SELECT video, player FROM site_videos WHERE site = $1 AND ($2::TEXT IS NULL OR video = $2)",
        id,
        only,
    )
    .fetch_all(&server.store.database)
    .await?;
    let videos = videos.into_iter().map(|row| (row.video, row.player)).collect();
    let data = HostData {
        app: server.settings.app_url.url.clone(),
        prebuilt: PrebuiltSite { videos, mix_folder: MIX_FOLDER.to_owned() },
        comment,
    };
    let mut answer = serde_json::to_string(&data)?.into_response();
    put(
        &mut answer,
        [
            (header::CONTENT_TYPE, HeaderValue::from_static("application/json")),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
            SAME_ORIGIN,
        ],
    );
    Ok(answer)
}

/// Sets each header of `headers`.
pub fn put(answer: &mut Response, headers: impl IntoIterator<Item = (HeaderName, HeaderValue)>) {
    for (name, value) in headers {
        answer.headers_mut().insert(name, value);
    }
}

/// The answer of the object `key` of the bucket, or `None` when there is none.
pub async fn whole(
    bucket: &Bucket,
    request: &HeaderMap,
    key: &str,
) -> Result<Option<Response>, Failure> {
    let tag = match known(request, key)? {
        Tag::Known(answer) => return Ok(Some(answer)),
        Tag::New(tag) => tag,
    };
    let Some(object) = bucket.get(key, None).await? else { return Ok(None) };
    let mut answer = body(object);
    put(&mut answer, [(header::ETAG, tag)]);
    Ok(Some(answer))
}

/// The answer of `file`, or of the part of it that the request asks for.
async fn ranged(
    bucket: &Bucket,
    request: &HeaderMap,
    file: &StoredFile,
) -> Result<Response, Failure> {
    let StoredFile { hash, size, .. } = file;
    let tag = match known(request, hash)? {
        Tag::Known(answer) => return Ok(answer),
        Tag::New(tag) => tag,
    };
    let object = async |range| {
        let object = bucket.get(&key(hash), range).await?;
        object.ok_or_else(|| Failure::from(format!("the bucket has no file {hash}")))
    };
    let asked = request.get(header::RANGE).and_then(|range| range.to_str().ok());
    let mut answer = match range(asked, *size) {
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
fn body(Object { size, body }: Object) -> Response {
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
