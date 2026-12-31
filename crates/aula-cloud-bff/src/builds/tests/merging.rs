//! A new version in the drafts of other videos, with real builds. `builds/tests.rs` has the install.

use std::collections::BTreeMap;
use std::fs;

use aula_cloud_store::records;
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::support::{BUILT, aula_json, until, video};
use super::{ANA, Install, drafts, push_draft};

impl Install {
    /// The files of a project with the videos `videos`: the id and the link id of each.
    fn videos(&mut self, videos: &[(&str, &str)]) {
        let app = self.server.config.app_url.url.clone();
        let chapter = self.fakes.files["chapter.ts"].clone();
        let mut entries = Vec::new();
        for (id, link_id) in videos {
            let path = format!("{id}.ts");
            entries.push(video(id, link_id, &path));
            self.fakes.files.entry(path).or_insert_with(|| chapter.clone());
        }
        self.fakes.files.insert("aula.json".to_owned(), aula_json(Some(&app), json!(entries)));
    }

    /// Changes what the narrator says in the video `id`.
    fn narrates(&mut self, id: &str, text: &str) {
        let chapter = self.fakes.files.get_mut(&format!("{id}.ts")).unwrap();
        *chapter = chapter.replace("Vello draws a square.", text);
    }

    /// Takes the files `files` again, for the next draft.
    fn takes(&mut self, files: &BTreeMap<String, String>) {
        for path in self.fakes.files.keys().filter(|path| !files.contains_key(*path)) {
            fs::remove_file(self.fakes.at("source").join(path)).unwrap();
        }
        self.fakes.files.clone_from(files);
    }

    /// The newest revision of a draft: its number, the first line of its message, and its person.
    async fn newest(&self, draft: &str) -> (i64, String, String) {
        let row = records::draft(&self.server.store.database, &self.finance().await, draft)
            .await
            .unwrap()
            .unwrap();
        (row.newest.number, row.newest.subject, row.newest.pushed_by.unwrap())
    }
}

const ONE: (&str, &str) = ("one", "b25lLW9uZS1vbmUtb25lLQ");
const TWO: (&str, &str) = ("two", "dHdvLXR3by10d28tdHdvLQ");
const THREE: (&str, &str) = ("three", "dGhyZWUtdGhyZWUtdGhyZQ");
const FOUR: (&str, &str) = ("four", "Zm91ci1mb3VyLWZvdXItZg");

#[tokio::test(flavor = "multi_thread")]
async fn a_new_version_comes_into_the_drafts_of_other_videos() {
    // The person of the drafts is over the limit after the first one.
    let mut install = Install::new(1).await;
    install.sign_in().await;
    // Another person publishes: a merge is by the person of the draft.
    install.server.add_person("bruno", "bruno@acme.com").await;
    install.server.add_sign_in("bruno", Some("bruno")).await;
    let publish = async |install: &Install, body: Value| {
        let (status, answer) = install.act_as("bruno", "draft/publish", body).await;
        assert_eq!(status, StatusCode::SEE_OTHER, "{answer}");
    };
    install.videos(&[ONE, TWO]);
    let first = drafts(&install, "finance", "first", None).await;
    publish(&install, first).await;
    let main = install.main().await;

    // Three drafts from version 1. Two of them add a video at the same place of `aula.json`.
    let start = install.fakes.files.clone();
    install.narrates("one", "The first video draws a square.");
    drafts(&install, "finance", "of-one", Some(&main)).await;
    install.takes(&start);
    install.videos(&[ONE, TWO, FOUR]);
    drafts(&install, "finance", "adds-four", Some(&main)).await;
    install.takes(&start);
    install.narrates("two", "The second video draws a square.");
    install.videos(&[ONE, TWO, THREE]);
    let adds_three = drafts(&install, "finance", "adds-three", Some(&main)).await;
    // The build of the fourth one ends after the publish.
    install.takes(&start);
    install.fakes.files.insert("notes.md".to_owned(), "No video reaches it.".to_owned());
    install.stop_queue().await;
    let (notes, _) = push_draft(&install, "finance", "notes", Some(&main)).await;
    // Another draft has the same commit, and so the same build.
    install.shares("same-notes", &notes).await;
    publish(&install, adds_three).await;

    let revision = |number: i64, what: &str| (number, what.to_owned(), ANA.to_owned());
    let (pushed, added) = (revision(1, "One"), revision(2, "Version 2 added"));
    assert_eq!(install.newest("of-one").await, added);
    assert_eq!(install.newest("adds-four").await, pushed);
    assert_eq!(install.newest("notes").await, pushed);
    let page = install.props("/acme/projects/finance/drafts/adds-four").await;
    let why = page["notPublishable"].as_str().unwrap();
    assert!(why.starts_with("version 2 is not in this draft: "), "{why}");

    install.start_queue();
    until(BUILT, "the merge after the build", async || {
        install.newest("notes").await == added && install.newest("same-notes").await == added
    })
    .await;
    // No build of this commit ends after this push.
    install.shares("late-notes", &notes).await;
    assert_eq!(install.newest("late-notes").await, added);
    // The merge has its build, and a person publishes it: the version has the changes of the two drafts.
    let project = install.finance().await;
    let merged =
        records::draft(&install.server.store.database, &project, "of-one").await.unwrap().unwrap();
    let commit = merged.newest.commit.to_string();
    let build = install.build(&commit, 1).await;
    let (state, error) = install.ended(build).await;
    assert_eq!(state, "Passed", "{error}");
    let by_server = sqlx::query_scalar("SELECT by_server FROM runs WHERE id = $1").bind(build);
    let by_server: bool = by_server.fetch_one(&install.server.store.database).await.unwrap();
    assert!(by_server, "a merge does not count for the limit of the person");
    let draft = json!({ "address": "acme/finance", "branch": "of-one" });
    let (_, draft) = install.tool("draft", draft).await;
    let changes = "changes from version 2: 1 video changed, 2 unchanged.\n";
    assert!(draft["content"][0]["text"].as_str().unwrap().contains(changes), "{draft}");
    let body = json!({ "address": "finance", "branch": "of-one", "commit": commit });
    publish(&install, body).await;
    let main = install.main().await;
    let site = install.server.store.builds_of(&project, &main).await.unwrap().remove(0).site;
    let site = install.server.site(&site.unwrap()).await.unwrap().unwrap();
    let ids: Vec<_> = site.videos.iter().map(|video| video.id.as_str()).collect();
    assert_eq!(ids, ["one", "two", "three"]);
}
