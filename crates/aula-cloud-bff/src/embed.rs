//! The player of one video of a public project in a page of another site: `<app>/<org>/embed/<link id>`.
//!
//! It is the lite player, the one of a card in a chat (`docs/contracts/build-play.md`). [`Server::opens`]
//! (`strangers.rs`) gives it the video, and it loads the files that the link id opens.
//!
//! Each site can show the page, so its header has a sandbox: its origin is opaque, also when a person opens the URL
//! directly. So a site that shows it gets no access to the cookies and the storage of the app. The sandbox lets
//! the player open a link in a new window, with no sandbox there: its link to the page of the full video.

use aula_cloud_contract::{EMBED, LinkFilePath, WATCH_FILE, WatchPath};
use aula_cloud_store::projects::Project;
use aula_contract::Start;
use axum::http::{HeaderName, HeaderValue, header};
use axum::response::{IntoResponse as _, Response};
use html_escape::encode_double_quoted_attribute;

use crate::answer::Failure;
use crate::media::put;
use crate::players::{self, Still};
use crate::server::Server;
use crate::sites::Played;
use crate::strangers::Opened;
use aula_cloud_store::orgs::Org;

const HEADERS: [(HeaderName, HeaderValue); 2] = [
    (
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; frame-ancestors *",
        ),
    ),
    // A site with cross-origin isolation can show it too.
    (
        HeaderName::from_static("cross-origin-resource-policy"),
        HeaderValue::from_static("cross-origin"),
    ),
];

/// The page of `link_id` in `org`, or `None` when it is closed.
pub async fn page(server: &Server, org: &Org, link_id: &str) -> Result<Option<Response>, Failure> {
    let Some(Opened { project, hash, site, video }) = server.opens(&org.id, link_id).await? else {
        return Ok(None);
    };
    let Played { aula, player, picture, title } = server.played(&site, &video).await?;
    let folder = LinkFilePath {
        org: project.org.to_string(),
        link_id: link_id.to_owned(),
        site: hash,
        path: String::new(),
    };
    let app = server.config.app_url.url.clone();
    let page = server.watch_link(&project, link_id);
    let start = Start {
        files: format!("{app}{}", WATCH_FILE.href(&folder)),
        app,
        player,
        takes: None,
        fills: Some(true),
        page: Some(page),
        chapters: Some(video.chapters.iter().map(|chapter| chapter.id.clone()).collect()),
    };
    let still = Still { picture: &picture, title: &title };
    let lite = players::player(&server.store.bucket, &aula).await?.lite;
    let html = players::page(server, &aula, &lite, &start, Some(still)).await?;
    let mut answer = html.into_response();
    put(&mut answer, HEADERS);
    Ok(Some(answer))
}

/// The code that shows the video of the link id `link_id` of `project` with the title `title` in a page of another site. The origin
/// of the page is opaque, so each permission names all origins (`*`). The background shows before the page loads.
pub fn code(server: &Server, project: &Project, link_id: &str, title: &str) -> String {
    format!(
        "<iframe src=\"{}{}\" title=\"{}\" loading=\"lazy\" \
         style=\"width:100%;aspect-ratio:16/9;border:0;background:#111\" \
         allow=\"autoplay *; fullscreen *\" allowfullscreen></iframe>",
        server.config.app_url.url,
        EMBED.href(&WatchPath { org: project.org.to_string(), link_id: link_id.to_owned() }),
        encode_double_quoted_attribute(title),
    )
}
