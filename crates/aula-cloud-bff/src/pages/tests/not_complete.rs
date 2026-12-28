//! A draft with a video that is not complete: a `show` of it has no animation yet.

use std::num::NonZeroU32;

use aula_contract::TEXTS;
use serde_json::{Value, json};

use super::{Install, chapter};

const DAY: &str = "2026-12-01T10:00:00.000Z";
const ONE: &str = "the video \"Funds\" is not complete: parts of it have no animation yet. Ask your agent to finish it, then publish";
const TWO: &str = "2 videos are not complete: parts of them have no animation yet. Ask your agent to finish them, then publish. The tab Videos shows which";

/// What a video says, and the number of its open moves.
type Of<'a> = (&'a str, usize);

fn chapters((text, open): Of<'_>) -> Value {
    let mut one = chapter("one", text);
    let items = one["items"].as_array_mut().unwrap();
    items.extend((0..open).map(|_| json!({ "kind": "open", "text": "a square" })));
    json!([one])
}

impl Install {
    /// The site of `commit` gets the videos Bonds and Funds.
    async fn has(&self, commit: &str, bonds: Of<'_>, funds: Of<'_>) {
        let text = |id: &str, title: &str, of| json!({ "id": id, "title": title, "head": "h", "chapters": chapters(of) });
        let bonds = self.keeps(TEXTS, &text("bonds", "Bonds", bonds)).await;
        let funds = self.keeps(TEXTS, &text("funds", "Funds", funds)).await;
        self.edits_site(commit, |site| {
            site.videos.truncate(1);
            site.videos[0].text = bonds;
            let mut second = site.videos[0].clone();
            second.id = "funds".to_owned();
            second.link_id = "ZnVuZHMtZnVuZHMtZnVuZA".to_owned();
            second.title = "Funds".to_owned();
            second.text = funds;
            site.videos.push(second);
        })
        .await;
    }

    /// Pushes a revision of `branch` whose build passes with the two videos: its commit.
    async fn revision(&self, branch: &str, name: &str, bonds: Of<'_>, funds: Of<'_>) -> String {
        let commit = self.commit(branch, name).await;
        self.passed(branch, &commit, DAY, json!([chapter("one", name)])).await;
        self.has(&commit, bonds, funds).await;
        commit
    }

    /// Why the page of the draft says that nobody can publish it, and which of its videos are complete.
    async fn said_of_draft(&self, branch: &str) -> Value {
        let (_, mut page) = self.page(&format!("/acme/projects/finance/drafts/{branch}")).await;
        let videos = page["current"]["videos"].as_array().unwrap();
        let complete: Vec<_> = videos.iter().map(|video| video["complete"].clone()).collect();
        json!([page["notPublishable"].take(), complete])
    }

    /// Why Publish refused the draft, or null.
    async fn publishes_from(&self, branch: &str, commit: &str, base: Option<&str>) -> Value {
        let body =
            json!({ "address": "finance", "branch": branch, "commit": commit, "base": base });
        let (_, answer) = self.act("draft/publish", body).await;
        answer.pointer("/props/refused").cloned().unwrap_or_default()
    }

    /// The lines of `list` about the videos that are not complete.
    async fn not_complete_lines(&self) -> Vec<String> {
        let list = self.tool("list", json!({})).await;
        let lines = list["content"][0]["text"].as_str().unwrap().lines();
        let lines = lines.filter_map(|line| line.trim_start().strip_prefix("not complete: "));
        lines.map(str::to_owned).collect()
    }

    fn head_of_main(&self) -> String {
        self.git(&["fetch", "-q", "origin", "main"]);
        self.git(&["rev-parse", "FETCH_HEAD"])
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_draft_does_not_publish_a_video_that_is_not_complete() {
    const PUSH: &str = "Give each show its move, or (() => {}) for a hold, and push again";
    let install = Install::with(|settings| {
        settings.limits.mcp_tool_calls_per_person_per_hour = NonZeroU32::MAX;
    })
    .await;
    install.finance().await;
    install.agent().await;
    let refusal = |why: &str| json!(format!("Publish refused: {why}"));

    // With no version, each video is new.
    let branch = "ana/first";
    let first = install.revision(branch, "first", ("a", 1), ("b", 2)).await;
    assert_eq!(install.said_of_draft(branch).await, json!([TWO, [false, false]]));
    assert_eq!(install.publishes_from(branch, &first, None).await, refusal(TWO));
    let line = format!("bonds (1 open move), funds (2 open moves). {PUSH}");
    assert_eq!(install.not_complete_lines().await, [line]);

    // One of the two is complete. With an open comment too, the video comes first.
    let second = install.revision(branch, "second", ("a", 0), ("b", 2)).await;
    let body = json!({ "address": "finance", "branch": branch, "text": "Too fast.",
        "back": format!("/acme/projects/finance/drafts/{branch}") });
    install.act("thread/start", body).await;
    assert_eq!(install.said_of_draft(branch).await, json!([ONE, [true, false]]));
    assert_eq!(install.publishes_from(branch, &second, None).await, refusal(ONE));
    for (video, complete) in [("bonds", true), ("funds", false)] {
        let page = format!("/acme/projects/finance/revisions/2/videos/{video}/{branch}");
        assert_eq!(install.page(&page).await.1["complete"], complete);
    }
    let export = json!({ "address": "acme/finance", "video": "funds", "commit": second });
    let answer = install.tool("export", export).await;
    assert_eq!(answer["isError"], true);
    assert_eq!(
        answer["content"][0]["text"],
        "export refused: the video funds is not complete (2 open moves): give each show its move, or (() => {}) for a hold, push, and export it from the new commit"
    );

    install.sql("UPDATE draft_threads SET open = FALSE").await;
    let third = install.revision(branch, "third", ("a", 0), ("b", 0)).await;
    assert_eq!(install.said_of_draft(branch).await, json!([null, [true, true]]));
    assert_eq!(install.publishes_from(branch, &third, None).await, json!(null));
    assert_eq!(install.not_complete_lines().await, [] as [&str; 0]);

    // A version can have such a video.
    let main = install.head_of_main();
    install.has(&main, ("a", 0), ("b", 2)).await;
    let of_main = "funds (2 open moves). Finish them in a draft";
    assert_eq!(install.not_complete_lines().await, [of_main]);
    let (_, version) = install.page("/acme/projects/finance/history/1").await;
    assert_eq!(version["current"]["videos"][1]["complete"], false);

    // A draft that changes it and does not complete it.
    let branch = "ana/next";
    install.git(&["checkout", "-q", "-B", "work", &main]);
    let changed = install.revision(branch, "changed", ("a", 0), ("c", 2)).await;
    assert_eq!(install.said_of_draft(branch).await, json!([ONE, [true, false]]));
    assert_eq!(install.publishes_from(branch, &changed, Some(&main)).await, refusal(ONE));
    // A draft that changes only the other video.
    let other = install.revision(branch, "other", ("d", 0), ("b", 2)).await;
    assert_eq!(install.said_of_draft(branch).await, json!([null, [true, false]]));
    let of_draft = format!("funds (2 open moves, as in version 1). {PUSH}");
    assert_eq!(install.not_complete_lines().await, [of_main, &of_draft]);
    assert_eq!(install.publishes_from(branch, &other, Some(&main)).await, json!(null));
}
