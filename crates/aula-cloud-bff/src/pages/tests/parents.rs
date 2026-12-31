//! Each page has one parent, and its URL names it: the arrow of the bar goes there from wherever a person came.

use super::strangers::Finance;
use super::*;

const PROJECT: &str = "/acme/projects/finance";
/// The draft `ana/more-bonds` starts from the commit of the draft `ana/bonds`, so the two drafts have that commit.
const DRAFT: &str = "/acme/projects/finance/drafts/ana/more-bonds";
const OLDER: &str = "/acme/projects/finance/drafts/ana/bonds";
const VERSION: &str = "/acme/projects/finance/history/1";

/// The link of the arrow of a page.
fn arrow(props: &Value) -> &str {
    let up = &props["bar"]["up"];
    up["level"]["href"].as_str().or_else(|| up["href"].as_str()).unwrap()
}

/// The path of a link of the app.
fn path(link: &Value) -> &str {
    let link = link.as_str().unwrap();
    link.strip_prefix("http://app.test").unwrap_or(link)
}

#[tokio::test(flavor = "multi_thread")]
async fn the_arrow_of_a_video_goes_to_the_parent_that_its_url_names() {
    let finance = Finance::new().await;
    let install = &finance.install;
    // The page, its arrow, and the link of the page to its first video.
    let pages = [
        (DRAFT, "/current/videos/0/link", DRAFT),
        (DRAFT, "/changes/videos/1/href", DRAFT),
        (DRAFT, "/changes/videos/1/link", DRAFT),
        (OLDER, "/newest/video", OLDER),
        (VERSION, "/current/videos/0/link", VERSION),
        (PROJECT, "/playlists/0/videos/0/link", PROJECT),
    ];
    for (page, link, parent) in pages {
        let (_, props) = install.page(page).await;
        let link = props.pointer(link).unwrap();
        let (_, props) = install.page(path(link)).await;
        assert_eq!(arrow(&props), parent, "{link}");
    }
    let changes = format!("{PROJECT}/history/1/changes/{}", finance.link_id("bonds").await);
    assert_eq!(arrow(&install.page(&changes).await.1), VERSION);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_playlist_of_a_video_is_that_of_the_same_revision_or_version() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let (bonds, loans) = (finance.link_id("bonds").await, finance.link_id("loans").await);
    for (first, second) in [
        (
            format!("{PROJECT}/revisions/1/videos/bonds/ana/more-bonds"),
            format!("{PROJECT}/revisions/1/videos/loans/ana/more-bonds"),
        ),
        (format!("{PROJECT}/history/1/videos/bonds"), format!("{PROJECT}/history/1/videos/loans")),
        (format!("/acme/v/{bonds}"), format!("/acme/v/{loans}")),
    ] {
        let (_, props) = install.page(&first).await;
        let playlist = &props["playlist"];
        let after = &playlist["after"];
        assert_eq!((&after["type"], &after["number"]), (&json!("video"), &json!(2)));
        let next = &after["next"];
        assert_eq!((&next["title"], &next["link"]), (&json!("How loans work"), &json!(second)));
        let (_, of_next) = install.page(&second).await;
        assert_eq!(next["frame"], of_next["frame"]);
        assert_eq!(of_next["playlist"]["after"], json!({ "type": "end", "playlist": "Money" }));
        // Each page has all the videos of the playlist.
        assert_eq!(playlist["title"], "Money");
        assert_eq!((&playlist["videos"][0]["link"], &playlist["videos"][1]), (&json!(first), next));
        assert_eq!(playlist["videos"], of_next["playlist"]["videos"]);
        // The player reads the rest of the next video from its start.
        let start = format!("{}start.json", path(&next["frame"]));
        let start = install.send(&start, &[("cookie", "aula-session=ana")]).await;
        assert_eq!(start.headers()["cache-control"], "private, no-store");
        let start = to_bytes(start.into_body(), usize::MAX).await.unwrap();
        let start: Value = serde_json::from_slice(&start).unwrap();
        assert_eq!(start["player"], json!({ "of the player": "loans" }));
        assert_eq!(start["files"], next["frame"]);
    }
}

/// In code mode, the page of a commit has the link of the revision or of the version that has it.
#[tokio::test(flavor = "multi_thread")]
async fn a_commit_links_to_its_revision_or_to_its_version() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let link = async |branch: &str, commit: &str| {
        let (_, props) = install.page(&format!("{PROJECT}/commits/{branch}/{commit}")).await;
        assert_eq!(props["changes"]["videos"][0]["link"], props["commit"]["video"]);
        props["commit"]["video"].clone()
    };
    let of_draft = link("ana/more-bonds", &finance.draft).await;
    assert_eq!(path(&of_draft), format!("{PROJECT}/revisions/1/videos/bonds/ana/more-bonds"));
    let of_version = link("main", &finance.main).await;
    assert_eq!(path(&of_version), format!("{PROJECT}/history/1/videos/bonds"));
    // The commit is a revision of the older draft only.
    let source = sqlx::query_scalar::<_, String>("SELECT source FROM versions");
    let source = source.fetch_one(&install.server.store.database).await.unwrap();
    let of_older = link("ana/bonds", &source).await;
    assert_eq!(path(&of_older), format!("{PROJECT}/revisions/1/videos/bonds/ana/bonds"));
    assert_eq!(link("ana/more-bonds", &source).await, json!(null));
    // A commit that the branch does not have, and a branch that is not there.
    for path in [("main", &finance.draft), ("ana/bonds", &finance.draft), ("none", &finance.draft)]
    {
        let (component, props) =
            install.page(&format!("{PROJECT}/commits/{}/{}", path.0, path.1)).await;
        assert_eq!((component.as_str(), &props["status"]), ("Error", &json!(404)), "{path:?}");
    }
}
