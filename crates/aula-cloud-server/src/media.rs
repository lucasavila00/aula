//! The media origin: the sites, their players and their audio. The code of a video runs here, so it
//! cannot act as the app. `docs/contracts/public-urls.md` has the URLs and who can open each one.

use std::fs::File;
use std::io::{Seek as _, SeekFrom};

use aula_cloud_contract::{
    CardFilePath, CardPath, KeyFilePath, PlayerPath, SiteFilePath, SitePath, WatchPath,
};
use aula_contract::{HOST_FILE, HostData, MIX_FOLDER, PLAYER_FOLDER, PrebuiltSite};
use aula_site::content_type;
use axum::body::Body;
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::{AsciiSet, CONTROLS, utf8_percent_encode};
use tokio::io::AsyncReadExt as _;
use tokio_util::io::ReaderStream;

use crate::answer::{Failure, SAME_ORIGIN, text};
use crate::embed;
use crate::files::Files;
use crate::grants::{self, Access};
use crate::making::mix_file;
use crate::pages::WebApp;
use crate::players;
use crate::server::Server;
use crate::stored::Site;
use crate::strangers::OpenedSite;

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
/// The file of a folder of a site.
const INDEX: &str = "index.html";
/// The bytes that an ETag cannot have.
const QUOTED: &AsciiSet = &CONTROLS.add(b'"');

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
    let Some(OpenedSite { site: opened, video }) = opened else { return Ok(not_found()) };
    if let Some(file) = path.strip_prefix(PLAYER_FOLDER) {
        return player(&app.server, &headers, &opened.aula, file);
    }
    let viewer = Viewer::Stranger { video: &video };
    let mut answer = in_site(&app.server, &headers, &site, &opened, &path, viewer).await?;
    // The player of `/embed/<key>` loads these files, and its origin is opaque. A request has no cookie.
    // A file that the video does not have gets the answer of a closed one.
    if answer.status() != StatusCode::NOT_FOUND {
        put(&mut answer, OPEN);
    }
    Ok(answer)
}

/// A file of the player of an aula version, for anyone.
pub async fn player_file(
    app: WebApp,
    (): (),
    request: Request,
    PlayerPath { version, path }: PlayerPath,
) -> Result<Response, Failure> {
    let mut answer = player(&app.server, request.headers(), &version, &path)?;
    put(&mut answer, OPEN);
    Ok(answer)
}

/// The first page of a site.
pub async fn site(
    app: WebApp,
    (): (),
    request: Request,
    SitePath { site }: SitePath,
) -> Result<Response, Failure> {
    site_file(app, (), request, SiteFilePath { site, path: INDEX.to_owned() }).await
}

/// A file of a site, for a browser with a grant or with the cookie of one.
pub async fn site_file(
    app: WebApp,
    (): (),
    request: Request,
    SiteFilePath { site, path }: SiteFilePath,
) -> Result<Response, Failure> {
    let (Parts { uri, headers, .. }, _) = request.into_parts();
    if let Some(answer) = player_of(&app.server, &headers, &site, &path)? {
        return Ok(answer);
    }
    let access = grants::authorize(&app.server, &uri, &headers, &site).await?;
    let denied = "sign in to watch this video";
    with_access(&app.server, &headers, &site, &path, access, denied).await
}

/// The first page of a site, in the card of a chat.
pub async fn card(
    app: WebApp,
    (): (),
    request: Request,
    CardPath { token, site }: CardPath,
) -> Result<Response, Failure> {
    card_file(app, (), request, CardFilePath { token, site, path: INDEX.to_owned() }).await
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
    let mut answer = if let Some(answer) = player_of(&app.server, &headers, &site, &path)? {
        answer
    } else {
        let access = grants::card(&app.server, &token, &site).await?;
        let denied = "this card link is not valid or has expired";
        with_access(&app.server, &headers, &site, &path, access, denied).await?
    };
    put(&mut answer, OPEN);
    Ok(answer)
}

/// The file `path` of the site `id`, when it is one of its player. It is the same for each site, so it needs no access.
fn player_of(
    server: &Server,
    headers: &HeaderMap,
    id: &str,
    path: &str,
) -> Result<Option<Response>, Failure> {
    let Some(file) = path.strip_prefix(PLAYER_FOLDER) else { return Ok(None) };
    Ok(Some(match server.files.site(id)? {
        Some(site) => player(server, headers, &site.aula, file)?,
        None => no_site(),
    }))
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
        Access::Open { archived } => match server.files.site(id)? {
            Some(site) => {
                in_site(server, headers, id, &site, path, Viewer::Person { archived }).await?
            }
            None => no_site(),
        },
        Access::Granted(redirect) => redirect,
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

fn not_found() -> Response {
    text(StatusCode::NOT_FOUND, "not found")
}

fn no_site() -> Response {
    text(StatusCode::NOT_FOUND, "no video at this link")
}

/// A file of the player of aula `version`, for anyone.
fn player(
    server: &Server,
    headers: &HeaderMap,
    version: &str,
    path: &str,
) -> Result<Response, Failure> {
    let Some(mut answer) = whole(&server.files, headers, &players::key(version, path))? else {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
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

/// A file of the site `site`, whose id is `id`, its host data or its audio, for a browser that has access.
async fn in_site(
    server: &Server,
    headers: &HeaderMap,
    id: &str,
    site: &Site,
    path: &str,
    viewer: Viewer<'_>,
) -> Result<Response, Failure> {
    if path == HOST_FILE {
        return host_data(server, id, viewer).await;
    }
    let signed = matches!(viewer, Viewer::Person { .. });
    let kept = HeaderValue::from_static(aula_cdn::cache_control(path, signed));
    if let Some(hash) = path.strip_prefix(MIX_FOLDER) {
        // The build made each scene, picture and sound that its player asks for. The player asks for a sound in
        // parts.
        let key = mix_file(hash);
        let Some(file) = server.files.read(&key)? else {
            return Ok(text(StatusCode::NOT_FOUND, "aula-cloud has no such file of a video"));
        };
        let size = file.metadata()?.len();
        let mut answer = ranged(headers, &key, size, |first| {
            let mut file = file;
            file.seek(SeekFrom::Start(first))?;
            Ok(file)
        })?;
        let kind = HeaderValue::from_static("application/octet-stream");
        put(&mut answer, [(header::CONTENT_TYPE, kind), SAME_ORIGIN]);
        if answer.status() != StatusCode::RANGE_NOT_SATISFIABLE {
            put(&mut answer, [(header::CACHE_CONTROL, kept)]);
        }
        return Ok(answer);
    }
    let index = if path.ends_with('/') { INDEX } else { "" };
    let path = format!("{path}{index}");
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&path, signed));
    let Some(mut answer) = file(&server.files, headers, site, id, &path)? else {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    };
    put(&mut answer, [SAME_ORIGIN]);
    if answer.status() != StatusCode::RANGE_NOT_SATISFIABLE {
        put(&mut answer, [(header::CACHE_CONTROL, kept)]);
    }
    Ok(answer)
}

/// `aula-host.json`: what the player needs of its host. For a stranger, it has only the one video. The page
/// takes a comment only of a signed-in person, and only while the project is not archived.
async fn host_data(server: &Server, id: &str, viewer: Viewer<'_>) -> Result<Response, Failure> {
    let Some(said) = server.said_in(id).await? else {
        return Ok(text(StatusCode::NOT_FOUND, "this site has no passed narration"));
    };
    let (only, comment) = match viewer {
        Viewer::Stranger { video } => (Some(video), false),
        Viewer::Person { archived } => (None, !archived),
    };
    let audio = said.audio.into_iter().filter(|(video, _)| only.is_none_or(|only| video == only));
    let videos = audio.map(|(video, audio)| (video, audio.mix.player)).collect();
    let data = HostData {
        app: server.settings.app.url.clone(),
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

/// The answer of the file `key` of the store, or `None` when there is none.
pub fn whole(files: &Files, request: &HeaderMap, key: &str) -> Result<Option<Response>, Failure> {
    let Some(file) = files.read(key)? else { return Ok(None) };
    let size = file.metadata()?.len();
    Ok(Some(match known(request, key)? {
        Tag::Known(answer) => answer,
        Tag::New(tag) => {
            let mut answer = body(file, size);
            answer.headers_mut().insert(header::ETAG, tag);
            answer
        }
    }))
}

/// The answer of the file `path` of a site, or of the part of it that the request asks for.
fn file(
    files: &Files,
    request: &HeaderMap,
    site: &Site,
    id: &str,
    path: &str,
) -> Result<Option<Response>, Failure> {
    let Some(place) = site.files.get(path) else { return Ok(None) };
    let name = format!("{id}:{path}");
    let mut answer = ranged(request, &name, place.size, |first| Ok(place.open(files, id, first)?))?;
    if answer.status() != StatusCode::NOT_MODIFIED {
        put(&mut answer, [(header::CONTENT_TYPE, HeaderValue::from_str(&place.kind)?)]);
    }
    Ok(Some(answer))
}

/// The answer of the file `name` of `size` bytes, or of the part of it that the request asks for. `open` gives the file
/// from a byte on.
fn ranged(
    request: &HeaderMap,
    name: &str,
    size: u64,
    open: impl FnOnce(u64) -> Result<File, Failure>,
) -> Result<Response, Failure> {
    let tag = match known(request, name)? {
        Tag::Known(answer) => return Ok(answer),
        Tag::New(tag) => tag,
    };
    let asked = request.get(header::RANGE).and_then(|range| range.to_str().ok());
    let mut answer = match range(asked, size) {
        Range::Whole => body(open(0)?, size),
        Range::Part { first, last } => {
            let mut answer = body(open(first)?, last - first + 1);
            *answer.status_mut() = StatusCode::PARTIAL_CONTENT;
            let part = HeaderValue::from_str(&format!("bytes {first}-{last}/{size}"))?;
            answer.headers_mut().insert(header::CONTENT_RANGE, part);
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

/// The next `size` bytes of `file` as an answer.
fn body(file: File, size: u64) -> Response {
    let bytes = tokio::fs::File::from_std(file).take(size);
    let mut answer = Body::from_stream(ReaderStream::new(bytes)).into_response();
    answer.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from(size));
    answer
}

/// The ETag of a file, and whether the browser has the file.
enum Tag {
    /// The browser has it: the answer 304.
    Known(Response),
    New(HeaderValue),
}

/// The ETag of the file with the name `name`. A name of the store never gets other bytes.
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
