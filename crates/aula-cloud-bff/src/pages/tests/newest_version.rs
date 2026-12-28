//! A draft that does not have the newest version of its project.

use serde_json::{Value, json};

use super::{Install, chapter};

const DAY: &str = "2026-12-01T10:00:00.000Z";

impl Install {
    /// The version that the page of the draft `branch` says that it does not have, and why nobody can publish it.
    async fn missing(&self, branch: &str) -> Value {
        let (_, mut page) = self.page(&format!("/acme/projects/finance/drafts/{branch}")).await;
        json!([page["missingVersion"].take(), page["notPublishable"].take()])
    }

    /// Publishes a draft from the version `base`: why the server refused it, or null.
    async fn refused(&self, branch: &str, commit: &str, base: Option<&str>) -> Value {
        let body =
            json!({ "address": "finance", "branch": branch, "commit": commit, "base": base });
        let (_, answer) = self.act("draft/publish", body).await;
        // A publish that was done answers with the path of the next page.
        answer.pointer("/props/refused").cloned().unwrap_or_default()
    }

    fn main(&self) -> String {
        self.git(&["fetch", "-q", "origin", "main"]);
        self.git(&["rev-parse", "FETCH_HEAD"])
    }
}

/// The page of a draft and the refusal of its publish say the version that the draft does not have.
#[tokio::test(flavor = "multi_thread")]
async fn a_draft_with_no_newest_version_cannot_be_published() {
    let install = Install::new().await;
    install.finance().await;
    let chapters = || json!([chapter("one", "Hello.")]);
    let ready = json!([null, null]);
    let missing = |version: u32| {
        json!([
            version,
            format!(
                "version {version} is not in this draft: ask your agent to update the draft, then review its changes again"
            ),
        ])
    };
    let refusal =
        |version: u32| json!(format!("Publish refused: {}", missing(version)[1].as_str().unwrap()));

    // Two drafts before the first version.
    let first = install.commit("ana/first", "first").await;
    install.passed("ana/first", &first, DAY, chapters()).await;
    install.git(&["checkout", "-q", "--orphan", "alone"]);
    let alone = install.commit("ana/alone", "alone").await;
    install.passed("ana/alone", &alone, DAY, chapters()).await;
    assert_eq!(install.missing("ana/alone").await, ready);
    assert_eq!(install.refused("ana/first", &first, None).await, json!(null));
    assert_eq!(install.missing("ana/alone").await, missing(1));
    assert_eq!(install.refused("ana/alone", &alone, None).await, refusal(1));

    // Two drafts from version 1. The build of the second one did not run: the version comes first.
    let one = install.main();
    let start = || install.git(&["checkout", "-q", "-B", "work", &one]);
    start();
    let left = install.commit("ana/left", "left").await;
    install.passed("ana/left", &left, DAY, chapters()).await;
    start();
    let right = install.commit("ana/right", "right").await;
    assert_eq!(install.missing("ana/left").await, ready);
    assert_eq!(install.refused("ana/left", &left, Some(&one)).await, json!(null));
    assert_eq!(install.missing("ana/right").await, missing(2));
    install.passed("ana/right", &right, DAY, chapters()).await;
    assert_eq!(install.missing("ana/right").await, missing(2));
    assert_eq!(install.refused("ana/right", &right, Some(&one)).await, refusal(2));

    // After a merge of main, a person can publish it.
    let two = install.main();
    install.git(&["merge", "-q", "-X", "ours", "-m", "Merge main", &two]);
    let merge = install.commit("ana/right", "merged").await;
    install.passed("ana/right", &merge, DAY, chapters()).await;
    assert_eq!(install.missing("ana/right").await, ready);
    assert_eq!(install.refused("ana/right", &merge, Some(&two)).await, json!(null));
}
