//! The player of one video of a public project in a page of another site: `<media>/embed/<key>`.
//!
//! It is the lite player, the one of a card in a chat (`docs/contracts/build-play.md`). [`Server::opens`]
//! (`strangers.rs`) gives it the video, and it loads the files that the key opens.
//!
//! Each site can show the page, so its header has a sandbox: its origin is opaque, also when a person opens the URL
//! directly. So a site that shows it gets no access to the cookies and the storage of the media origin. The sandbox lets
//! the player open a link in a new window, with no sandbox there: its link to the website of aula.

use std::io::Read as _;

use aula_cloud_contract::{EMBED, KeyFilePath, PLAYER_FILE, PlayerPath, WATCH_FILE, WatchPath};
use aula_contract::LiteStart;
use aula_site::escape_html;
use axum::http::{HeaderName, HeaderValue, header};
use axum::response::{Html, IntoResponse as _, Response};

use crate::answer::Failure;
use crate::media::put;
use crate::pages::view::Passed;
use crate::players;
use crate::server::Server;
use crate::strangers::Opened;

const HEADERS: [(HeaderName, HeaderValue); 3] = [
    (
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; frame-ancestors *",
        ),
    ),
    // The page of now: a new version has another one.
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    // A site with cross-origin isolation can show it too.
    (
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("cross-origin"),
    ),
];

/// The page of `key`, or `None` when it is closed.
pub async fn page(server: &Server, key: &str) -> Result<Option<Response>, Failure> {
    let Some(Opened { published, video, .. }) = server.opens(key).await? else {
        return Ok(None);
    };
    let Passed { id, site, .. } = published;
    let origin = &server.settings.media.url;
    let folder = KeyFilePath { key: key.to_owned(), site: id, path: String::new() };
    let start = LiteStart {
        site: format!("{origin}{}", WATCH_FILE.href(&folder)),
        video: video.id,
        page: video.page,
        comment: false,
        fills: true,
    };
    // JSON in a script element: `<` as an escape, so that no `</script>` ends it.
    let start = serde_json::to_string(&start)?.replace('<', "\\u003c");
    let lite = players::key(&site.aula, &players::lite(&server.files, &site.aula)?);
    let mut html = String::new();
    let page = server.files.read(&lite)?.ok_or_else(|| format!("the store has no {lite}"))?;
    { page }.read_to_string(&mut html)?;
    let (before, after) =
        html.split_once("<head>").ok_or_else(|| format!("{lite} has no <head>"))?;
    let folder = PLAYER_FILE.href(&PlayerPath { version: site.aula.clone(), path: String::new() });
    let folder = format!("{origin}{folder}");
    let html = format!(
        "{before}<head><base href=\"{}\"><script id=\"aula-lite\" type=\"application/json\">{start}</script>{after}",
        escape_html(&folder),
    );
    let mut answer = Html(html).into_response();
    put(&mut answer, HEADERS);
    Ok(Some(answer))
}

/// The code that shows the video of `link` with the title `title` in a page of another site. The origin
/// of the page is opaque, so each permission names all origins (`*`).
pub fn code(server: &Server, link: &WatchPath, title: &str) -> String {
    format!(
        "<iframe src=\"{}{}\" style=\"width:100%;aspect-ratio:16/9;border:0\" \
         allow=\"autoplay *; fullscreen *\" allowfullscreen title=\"{}\"></iframe>",
        server.settings.media.url,
        EMBED.href(link),
        escape_html(title),
    )
}
