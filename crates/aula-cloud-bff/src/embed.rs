//! The player of one video of a public project in a page of another site: `<app>/embed/<link id>`.
//!
//! It is the lite player, the one of a card in a chat (`docs/contracts/build-play.md`). [`Server::opens`]
//! (`strangers.rs`) gives it the video, and it loads the files that the link id opens.
//!
//! Each site can show the page, so its header has a sandbox: its origin is opaque, also when a person opens the URL
//! directly. So a site that shows it gets no access to the cookies and the storage of the app. The sandbox lets
//! the player open a link in a new window, with no sandbox there: its link to the website of aula.

use aula_cloud_contract::{EMBED, LinkFilePath, WATCH_FILE, WatchPath};
use aula_contract::Start;
use aula_site::escape_html;
use axum::http::{HeaderName, HeaderValue, header};
use axum::response::{IntoResponse as _, Response};

use crate::answer::Failure;
use crate::media::put;
use crate::players;
use crate::server::Server;
use crate::sites::Played;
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

/// The page of `link_id`, or `None` when it is closed.
pub async fn page(server: &Server, link_id: &str) -> Result<Option<Response>, Failure> {
    let Some(Opened { site, video, .. }) = server.opens(link_id).await? else {
        return Ok(None);
    };
    let Some(Played { aula, player }) = server.played(&site, &video.id).await? else {
        return Ok(None);
    };
    let folder = LinkFilePath { link_id: link_id.to_owned(), site, path: String::new() };
    let app = server.settings.app_url.url.clone();
    let start = Start {
        files: format!("{app}{}", WATCH_FILE.href(&folder)),
        app,
        player,
        comment: None,
        fills: Some(true),
    };
    let lite = players::player(&server.store.bucket, &aula).await?.lite;
    let html = players::page(server, &aula, &lite, &start).await?;
    let mut answer = html.into_response();
    put(&mut answer, HEADERS);
    Ok(Some(answer))
}

/// The code that shows the video of the link id `link_id` with the title `title` in a page of another site. The origin
/// of the page is opaque, so each permission names all origins (`*`).
pub fn code(server: &Server, link_id: &str, title: &str) -> String {
    format!(
        "<iframe src=\"{}{}\" style=\"width:100%;aspect-ratio:16/9;border:0\" \
         allow=\"autoplay *; fullscreen *\" allowfullscreen title=\"{}\"></iframe>",
        server.settings.app_url.url,
        EMBED.href(&WatchPath { link_id: link_id.to_owned() }),
        escape_html(title),
    )
}
