//! Only the `linkId` says which video it is in two builds, and a publish deletes the link ids that the project does not use.

use super::tools::said_of_changes;
use super::*;

const SEE: StatusCode = StatusCode::SEE_OTHER;
const DAY: &str = "2026-12-01T10:00:00.000Z";
const SAYS: &str = "The interest is on 100.";
// The link ids of three videos.
const BONDS: &str = "Ym9uZHMtYm9uZHMtYm9uZA";
const LOANS: &str = "bG9hbnMtbG9hbnMtbG9hbg";
const SWAPS: &str = "c3dhcHMtc3dhcHMtc3dhcA";

impl Install {
    /// The site of the project at `address` with `videos`: the id, the title and the link id of each. Each one says `SAYS`.
    async fn site_with(&self, address: &str, videos: &[[&str; 3]]) -> SiteFile {
        let starts = json!({ "nova": { "chapters": [2.5], "paragraphs": [[3.0]], "end": 7.0 } });
        let mut of_site = Vec::new();
        for [id, title, link_id] in videos {
            let text = json!({ "id": id, "title": title, "head": "h", "chapters": [chapter("one", SAYS)] });
            of_site.push(json!({
                "id": id, "linkId": link_id, "title": title, "seconds": 7.0, "narrator": "nova",
                "voices": ["nova"], "picture": PICTURE,
                "chapters": [{ "id": "one", "heading": "ONE", "start": 2.5 }],
                "text": self.keeps(TEXTS, &text).await,
                "play": self.plays_with(id, &starts, &json!({})).await,
            }));
        }
        let ids: Vec<_> = videos.iter().map(|[id, ..]| id).collect();
        serde_json::from_value(json!({
            "project": self.id(address).await.key(), "aula": "1.9.0",
            "playlists": [{ "id": "money", "title": "Money", "videos": ids }], "videos": of_site,
        }))
        .unwrap()
    }

    /// A push of the draft of `finance`, whose build passed with `videos`: its commit.
    async fn draft_with(&self, draft: &str, videos: &[[&str; 3]]) -> String {
        let text = format!("{draft} {}", self.git(&["rev-list", "--all", "--count"]));
        let commit = self.commit(draft, &text).await;
        let site = self.site_with("finance", videos).await;
        self.built("finance", draft, &commit, DAY, &site).await;
        commit
    }

    /// Publishes the draft: why the server refused it, or null.
    async fn publish_draft(&self, draft: &str, commit: &str) -> Value {
        let body = json!({ "address": "finance", "branch": draft, "commit": commit, "back": "/" });
        let (_, answer) = self.act("draft/publish", body).await;
        let main = self.main();
        self.git(&["checkout", "-q", "-B", "work", &main]);
        answer.pointer("/props/refused").cloned().unwrap_or_default()
    }

    /// The link ids of `finance`.
    async fn links(&self) -> Vec<String> {
        sqlx::query_scalar("SELECT link_id FROM link_ids WHERE project = $1 ORDER BY link_id")
            .bind(self.id("finance").await.key())
            .fetch_all(&self.server.store.database)
            .await
            .unwrap()
    }
}

/// The issue of a video stays on it with another `id`, and does not go to another video with the same `id`.
#[tokio::test(flavor = "multi_thread")]
async fn an_issue_follows_the_link_id_of_its_video() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let first = install.draft_with("ana/first", &[["bonds", "Bonds", BONDS]]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let link = format!("/acme/v/{BONDS}");
    let body = json!({ "address": "finance", "localId": "bonds", "commit": install.main(), "back": link,
        "chapter": "one", "number": 1, "text": "Too fast." });
    assert_eq!(install.act("issue/write", body).await, (SEE, json!(link)));

    // The rows of the tab, with the video of each: its title, its link id and its place.
    let listed = async |search: &str| {
        let (_, page) = install.page(&format!("/acme/projects/finance/issues?q={search}")).await;
        let rows = page["issues"]["items"].as_array().unwrap().iter();
        let rows = rows.map(|one| json!([one["title"], one["linkId"], one["at"]]));
        rows.collect::<Vec<_>>()
    };
    let of_tool = async || {
        let answer = install.tool("issues", json!({ "address": "acme/finance" })).await;
        let issue = &answer["structuredContent"]["issues"]["items"][0];
        json!([issue["linkId"], issue["place"].is_null()])
    };
    let of_activity = async || {
        let mut rows = install.activity_of("ana", "all").await["activity"]["items"].take();
        let mut rows = rows.as_array_mut().unwrap().iter_mut();
        let row = rows.find(|row| text_of_action(row).starts_with("wrote an issue"));
        row.unwrap()["text"]["link"]["href"].take()
    };
    let lost = async || {
        let (_, page) = install.page("/acme/projects/finance").await;
        page["playlists"][0]["videos"][0]["lostIssues"].clone()
    };
    let of_draft = async |draft: &str| {
        let (_, page) = install.page(&format!("/acme/projects/finance/drafts/{draft}")).await;
        let issues = page["issues"].as_array().unwrap().iter();
        let issues = issues.map(|one| json!([one["title"], one["says"]["kind"]]));
        (said_of_changes(&page), issues.collect::<Vec<_>>())
    };

    // Another id.
    let second = install.draft_with("ana/second", &[["notes", "Notes", BONDS]]).await;
    assert_eq!(of_draft("ana/second").await, ("1 video changed.".to_owned(), vec![]));
    // The page of the second revision of the same video is ready, also when its `localId` is not the same.
    let third = install.draft_with("ana/second", &[["papers", "Papers", BONDS]]).await;
    let (_, page) =
        install.page("/acme/projects/finance/revisions/1/videos/notes/ana/second").await;
    let ready = "http://app.test/acme/projects/finance/revisions/2/videos/papers/ana/second";
    let newer = page["bar"]["draft"]["revision"]["ready"]["link"].as_str().unwrap();
    assert!(ready.ends_with(newer), "{newer}");
    assert_ne!(second, third);
    assert_eq!(install.publish_draft("ana/second", &third).await, Value::Null);
    let (_, page) = install.page(&link).await;
    assert_eq!(json!([page["localId"], page["issues"][0]["text"]]), json!(["papers", "Too fast."]));
    let at = json!({ "kind": "sentence", "link": format!("{link}?at=one.1"), "seconds": 3.0 });
    assert_eq!(listed("").await, [json!(["Papers", BONDS, at])]);
    assert_eq!(listed("papers").await.len(), 1);
    assert_eq!(of_tool().await, json!([BONDS, false]));
    assert_eq!(of_activity().await, format!("http://app.test{link}"));
    assert_eq!(lost().await, 0);

    // Another link id, with the same id, title and text.
    let new = install.draft_with("ana/new", &[["papers", "Papers", LOANS]]).await;
    let line = "1 video added, 1 removed.".to_owned();
    assert_eq!(of_draft("ana/new").await, (line.clone(), vec![]));
    // The draft closes the issue on the video that it removes.
    let fixes =
        "INSERT INTO fixes (project, branch, issue) SELECT project, 'ana/new', id FROM issues";
    install.sql(fixes).await;
    assert_eq!(of_draft("ana/new").await, (line, vec![json!(["Papers", "gone"])]));
    install.sql("DELETE FROM fixes").await;
    assert_eq!(install.publish_draft("ana/new", &new).await, Value::Null);
    let (_, page) = install.page(&format!("/acme/v/{LOANS}")).await;
    assert_eq!(json!([page["issues"], page["closed"]["count"]]), json!([[], 0]));
    // The video is gone. It has the title that it had when the person watched it.
    let gone = [json!(["Bonds", BONDS, { "kind": "noVideo" }])];
    assert_eq!(listed("").await, gone);
    assert_eq!(listed("bonds").await, gone);
    assert_eq!(listed("papers").await, <[Value; 0]>::default());
    assert_eq!(of_tool().await, json!([BONDS, true]));
    assert_eq!(of_activity().await, Value::Null);
    assert_eq!(lost().await, 0);
    assert_eq!(install.get(&link).await.0, StatusCode::NOT_FOUND);
}

/// A publish keeps the link ids of its version and of the open drafts, and another project can take each other one.
#[tokio::test(flavor = "multi_thread")]
async fn a_publish_deletes_the_link_ids_that_the_project_does_not_use() {
    let install = Install::new().await;
    install.finance().await;
    let (bonds, loans, swaps) =
        (["bonds", "Bonds", BONDS], ["loans", "Loans", LOANS], ["swaps", "Swaps", SWAPS]);
    let first = install.draft_with("ana/first", &[bonds, loans]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let start = || install.git(&["checkout", "-q", "-B", "work", "FETCH_HEAD"]);

    // An open draft adds a video, and its newest revision has no build yet. A closed draft has the removed one.
    install.draft_with("ana/open", &[bonds, swaps]).await;
    install.commit("ana/open", "no build").await;
    start();
    let closed = install.draft_with("ana/closed", &[bonds, loans]).await;
    let body =
        json!({ "address": "finance", "branch": "ana/closed", "commit": closed, "back": "/" });
    assert_eq!(install.act("draft/close", body).await.0, SEE);
    start();
    let second = install.draft_with("ana/second", &[bonds]).await;
    assert_eq!(install.links().await, [BONDS, LOANS, SWAPS]);
    assert_eq!(install.publish_draft("ana/second", &second).await, Value::Null);
    assert_eq!(install.links().await, [BONDS, SWAPS]);

    // Another project takes the free one, and cannot take the one of the draft.
    assert!(install.create("copy").await);
    let copy = install.id("copy").await;
    let takes = async |video: [&str; 3]| {
        let site = install.site_with("copy", &[video]).await;
        let mut change = install.server.store.database.begin().await.unwrap();
        let took = take_link_ids(&mut change, &copy, &site).await.unwrap();
        if took.is_ok() {
            change.commit().await.unwrap();
        }
        took.map_err(|errors| errors[0].rule.clone().unwrap())
    };
    assert_eq!(takes(loans).await, Ok(()));
    assert_eq!(takes(swaps).await, Err("link-id-taken".to_owned()));

    // A draft whose build passed before another project took one of its link ids.
    let third = install.commit("ana/third", "third").await;
    let site = install.site_with("finance", &[bonds]).await;
    install.built("finance", "ana/third", &third, DAY, &site).await;
    let with_loans = install.site_with("finance", &[bonds, loans]).await;
    let old = install.edits_site(&third, |site| *site = with_loans).await;
    let refused = install.publish_draft("ana/third", &third).await;
    assert_eq!(refused["why"]["code"], "linkIdTaken");
    let errors = refused["why"]["errors"].as_str().unwrap();
    assert!(errors.starts_with("loans [link-id-taken]: "), "{errors}");
    assert_eq!(install.site_of(&third).await, old);
    // When it is free, the publish takes it again.
    install
        .sql("DELETE FROM link_ids WHERE project <> (SELECT project FROM versions LIMIT 1)")
        .await;
    assert_eq!(install.publish_draft("ana/third", &third).await, Value::Null);
    assert_eq!(install.links().await, [BONDS, LOANS, SWAPS]);
}

/// The build of a draft ends while another draft is published. The publish waits, and then keeps the link id of that build.
#[tokio::test(flavor = "multi_thread")]
async fn a_publish_waits_for_a_build_that_takes_its_link_ids() {
    let install = Install::new().await;
    install.finance().await;
    let (bonds, loans) = (["bonds", "Bonds", BONDS], ["loans", "Loans", LOANS]);
    let first = install.draft_with("ana/first", &[bonds, loans]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let other = install.draft_with("ana/other", &[bonds]).await;
    install.git(&["checkout", "-q", "-B", "work", "FETCH_HEAD"]);
    let second = install.draft_with("ana/second", &[bonds]).await;

    let database = &install.server.store.database;
    let site = install.site_with("finance", &[bonds, loans]).await;
    let hash = install.keeps(SITES, &site).await;
    let mut end = database.begin().await.unwrap();
    take_link_ids(&mut end, &install.id("finance").await, &site).await.unwrap().unwrap();
    let row = r#"UPDATE builds SET site = $1 WHERE "commit" = $2"#;
    sqlx::query(row).bind(hash).bind(other).execute(&mut *end).await.unwrap();
    let (refused, ()) = tokio::join!(install.publish_draft("ana/second", &second), async {
        let waits = "SELECT COUNT(*) FROM pg_stat_activity
                     WHERE datname = current_database() AND wait_event_type = 'Lock'";
        until(SOON, "a publish that waits for the lock", async || {
            sqlx::query_scalar::<_, i64>(waits).fetch_one(database).await.unwrap() > 0
        })
        .await;
        end.commit().await.unwrap();
    });
    assert_eq!(refused, Value::Null);
    assert_eq!(install.links().await, [BONDS, LOANS]);
}

/// The first start could not write the link id of an issue: the row has the id of the video, and its build is lost. Each page
/// with the issue says that the video is gone.
#[tokio::test(flavor = "multi_thread")]
async fn an_issue_with_no_link_id_is_of_a_video_that_is_gone() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let bonds = ["bonds", "Bonds", BONDS];
    let first = install.draft_with("ana/first", &[bonds]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let main = install.main();
    let body = json!({ "address": "finance", "localId": "bonds", "commit": main,
        "back": format!("/acme/v/{BONDS}"), "chapter": "one", "number": 1, "text": "Too fast." });
    assert_eq!(install.act("issue/write", body).await.0, SEE);
    let second = install.draft_with("ana/second", &[bonds]).await;
    assert_eq!(install.publish_draft("ana/second", &second).await, Value::Null);
    install.draft_with("ana/open", &[bonds]).await;
    install
        .sql(
            "UPDATE issues SET link_id = 'bonds';
             INSERT INTO fixes (project, branch, issue) SELECT project, 'ana/open', id FROM issues",
        )
        .await;

    // The site file is not there, and then it is not one that the server can read.
    let unreadable = install.keeps(SITES, &json!({ "old": true })).await;
    for site in ["0".repeat(64), unreadable] {
        let row = r#"UPDATE builds SET site = $1 WHERE "commit" = $2"#;
        let row = sqlx::query(row).bind(site).bind(&first);
        row.execute(&install.server.store.database).await.unwrap();
        for list in ["/acme/projects/finance/issues", "/acme/projects/finance/issues?q=bonds"] {
            let (_, page) = install.page(list).await;
            let issue = &page["issues"]["items"][0];
            assert_eq!(
                json!([issue["title"], issue["at"]]),
                json!(["bonds", { "kind": "noVideo" }])
            );
        }
        let (_, page) = install.page("/acme/projects/finance/drafts/ana/open").await;
        let issue = &page["issues"][0];
        assert_eq!(
            json!([page["issues"].as_array().unwrap().len(), issue["title"]]),
            json!([1, "bonds"])
        );
        let answer = install.tool("issues", json!({ "address": "acme/finance" })).await;
        let issue = &answer["structuredContent"]["issues"]["items"][0];
        assert_eq!(json!([issue["linkId"], issue["place"]]), json!(["bonds", null]));
    }
    let id: String = sqlx::query_scalar("SELECT id FROM issues")
        .fetch_one(&install.server.store.database)
        .await
        .unwrap();
    let body = json!({ "address": "finance", "issue": id, "text": "It is gone.", "back": "/" });
    assert_eq!(install.act("issue/close", body).await.0, SEE);
}

/// A draft removes a video, and gives its `localId` to another one: each of the two has its page of the changes. It is the same in the
/// version.
#[tokio::test(flavor = "multi_thread")]
async fn the_changes_of_a_video_are_at_its_link_id() {
    let install = Install::new().await;
    install.finance().await;
    let (bonds, loans) = (["bonds", "Bonds", BONDS], ["loans", "Loans", LOANS]);
    let first = install.draft_with("ana/first", &[bonds, loans]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let second = install.draft_with("ana/second", &[["bonds", "Loans", LOANS]]).await;
    let changes = async |page: &str, link: &dyn Fn(&str) -> String| {
        let (_, page) = install.page(page).await;
        let videos = page["changes"]["videos"].as_array().unwrap();
        let hrefs: Vec<_> = videos.iter().map(|video| video["href"].as_str().unwrap()).collect();
        assert_eq!(hrefs, [link(BONDS), link(LOANS)]);
        for (link_id, title, state) in [(BONDS, "Bonds", "removed"), (LOANS, "Loans", "changed")] {
            let (_, page) = install.page(&link(link_id)).await;
            let video = &page["video"];
            assert_eq!(
                json!([video["localId"], video["title"], video["state"]]),
                json!(["bonds", title, state])
            );
        }
        assert_eq!(install.get(&link("bonds")).await.0, StatusCode::NOT_FOUND);
    };
    let of_project = "/acme/projects/finance";
    changes(&format!("{of_project}/drafts/ana/second"), &|video| {
        format!("{of_project}/changes/{video}/ana/second")
    })
    .await;
    assert_eq!(install.publish_draft("ana/second", &second).await, Value::Null);
    changes(&format!("{of_project}/history/2"), &|video| {
        format!("{of_project}/history/2/changes/{video}")
    })
    .await;
}

/// The link of a published video gives the file of the same video when it has another `localId`, and that of a revision the video of the
/// revision.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_exports_the_video_of_a_link() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let first = install.draft_with("ana/first", &[["bonds", "Bonds", BONDS]]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let videos = [["papers", "Papers", BONDS], ["bonds", "Loans", LOANS]];
    let second = install.draft_with("ana/second", &videos).await;
    assert_eq!(install.publish_draft("ana/second", &second).await, Value::Null);
    let revision = |number: i64, draft: &str| {
        format!("/acme/projects/finance/revisions/{number}/videos/bonds/{draft}")
    };
    // Another height or number of frames is another file: the videos of this test have the same words.
    for (link, title, height, fps) in [
        (format!("/acme/v/{BONDS}"), "Papers", 1080, 60),
        (revision(1, "ana/first"), "Bonds", 1080, 30),
        (revision(1, "ana/second"), "Loans", 720, 60),
        ("/acme/projects/finance/history/1/videos/bonds".to_owned(), "Bonds", 720, 30),
    ] {
        let link = format!("http://app.test{link}");
        let input = json!({ "link": link, "height": height, "fps": fps });
        let answer = install.tool("export", input).await;
        let text = answer["content"][0]["text"].as_str().unwrap();
        assert!(text.contains(&format!("(MP4 of {title}, ")), "{link}: {text}");
    }
}

/// The site file of an open draft is lost: the publish of another draft fails before git changes. When the file is there again,
/// the publish works. A version that git has and the database lost takes its link ids again.
#[tokio::test(flavor = "multi_thread")]
async fn a_publish_reads_the_open_drafts_before_git_changes() {
    let install = Install::new().await;
    install.finance().await;
    let (bonds, loans) = (["bonds", "Bonds", BONDS], ["loans", "Loans", LOANS]);
    let first = install.draft_with("ana/first", &[bonds]).await;
    assert_eq!(install.publish_draft("ana/first", &first).await, Value::Null);
    let open = install.draft_with("ana/open", &[bonds, loans]).await;
    install.git(&["checkout", "-q", "-B", "work", "FETCH_HEAD"]);
    let second = install.draft_with("ana/second", &[bonds]).await;
    let site = install.site_of(&open).await;
    let gives = async |site: &str| {
        let row = r#"UPDATE builds SET site = $1 WHERE "commit" = $2"#;
        let row = sqlx::query(row).bind(site).bind(&open);
        row.execute(&install.server.store.database).await.unwrap();
    };
    gives(&"0".repeat(64)).await;
    let main = install.main();
    let body =
        json!({ "address": "finance", "branch": "ana/second", "commit": second, "back": "/" });
    assert_eq!(install.act("draft/publish", body).await.0, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(install.main(), main);
    gives(&site).await;
    assert_eq!(install.publish_draft("ana/second", &second).await, Value::Null);
    assert_eq!(install.links().await, [BONDS, LOANS]);

    install.sql("DELETE FROM versions WHERE number = 2; DELETE FROM link_ids").await;
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!(install.links().await, [BONDS]);
    assert_eq!(install.get(&format!("/acme/v/{BONDS}")).await.0, StatusCode::OK);
}
