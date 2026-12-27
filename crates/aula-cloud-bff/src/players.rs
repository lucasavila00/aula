//! The pages of the players (`docs/contracts/build-play.md`). The git + build server puts a player in the bucket.

use aula_cloud_contract::{PLAYER_FILE, PlayerPath};
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::players::{key, list};
use aula_contract::PlayerList;
use aula_site::escape_html;
use axum::response::Html;
use serde::Serialize;

use crate::answer::Failure;
use crate::server::Server;

/// The list of the files of the player of aula `version`, with its pages. A build that passed kept its player.
pub async fn player(bucket: &Bucket, version: &str) -> Result<PlayerList, Failure> {
    Ok(serde_json::from_str(&bucket.text(&list(version)).await?)?)
}

/// The page `path` of the player of aula `version`, with its start data `start` in the element `element`
/// (`docs/contracts/build-play.md`).
pub async fn page(
    server: &Server,
    version: &str,
    path: &str,
    element: &str,
    start: &impl Serialize,
) -> Result<Html<String>, Failure> {
    // JSON in a script element: `<` as an escape, so that no `</script>` ends it.
    let start = serde_json::to_string(start)?.replace('<', "\\u003c");
    let html = server.store.bucket.text(&key(version, path)).await?;
    let (before, after) =
        html.split_once("<head>").ok_or_else(|| format!("the page {path} has no <head>"))?;
    let folder = PlayerPath { version: version.to_owned(), path: String::new() };
    let folder = format!("{}{}", server.settings.app_url.url, PLAYER_FILE.href(&folder));
    Ok(Html(format!(
        "{before}<head><base href=\"{}\"><script id=\"{element}\" type=\"application/json\">{start}</script>{after}",
        escape_html(&folder),
    )))
}
