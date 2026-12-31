//! The pages of the players (`docs/contracts/build-play.md`). The git + build server puts a player in the bucket.

use aula_cloud_contract::{PLAYER_FILE, PlayerPath};
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::players::{key, list};
use aula_contract::{PlayerList, START_ID, STARTED_SCRIPT, STILL_PLACE, Start};
use axum::response::Html;
use html_escape::encode_double_quoted_attribute;

use crate::answer::Failure;
use crate::server::Server;

/// The list of the files of the player of aula `version`, with its pages. A build that passed kept its player.
pub async fn player(bucket: &Bucket, version: &str) -> Result<PlayerList, Failure> {
    Ok(serde_json::from_str(&bucket.text(&list(version)).await?)?)
}

/// The picture of a video, for its page: it shows until the player draws.
pub struct Still<'a> {
    /// The name of the picture, a file of the video.
    pub picture: &'a str,
    pub title: &'a str,
}

/// The page `path` of the player of aula `version`, that starts with `start` (`docs/contracts/build-play.md`), with the
/// picture `still` in its loading screen. The page tells the page around it that it runs: the player of `version` does not.
pub async fn page(
    server: &Server,
    version: &str,
    path: &str,
    start: &Start,
    still: Option<Still<'_>>,
) -> Result<Html<String>, Failure> {
    let image = still.map(|Still { picture, title }| {
        let url = format!("{}{picture}", start.files);
        let url = encode_double_quoted_attribute(&url);
        format!(
            r#"<div class="splash-still"><img src="{url}" alt="{}"></div>"#,
            encode_double_quoted_attribute(title)
        )
    });
    // JSON in a script element: `<` as an escape, so that no `</script>` ends it.
    let start = serde_json::to_string(start)?.replace('<', "\\u003c");
    let html = server.store.bucket.text(&key(version, path)).await?;
    let (before, after) =
        html.split_once("<head>").ok_or_else(|| format!("the page {path} has no <head>"))?;
    let after = match image {
        Some(image) => after.replacen(STILL_PLACE, &image, 1),
        None => after.to_owned(),
    };
    let folder = PlayerPath { version: version.to_owned(), path: String::new() };
    let folder = format!("{}{}", server.config.app_url.url, PLAYER_FILE.href(&folder));
    Ok(Html(format!(
        "{before}<head><base href=\"{}\"><script id=\"{START_ID}\" type=\"application/json\">{start}</script><script>{STARTED_SCRIPT}</script>{after}",
        encode_double_quoted_attribute(&folder),
    )))
}
