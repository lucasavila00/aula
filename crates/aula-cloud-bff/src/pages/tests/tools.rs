//! The tools `list`, `project` and `draft`: the whole text of each. And an argument that a tool does not have.

use aula_cloud_rules::publish::DraftRefusal;
use aula_cloud_rules::sites::{ChangeCounts, SiteFile};
use aula_contract::TEXTS;
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::MANY;
use super::{ANA, Install, chapter, with_intro};

const DAY: &str = "2026-12-01T10:00:00.000Z";

impl Install {
    /// A build of `commit` that passed, with the videos `bonds`, `loans` and `rates`. `rates` says `says`.
    async fn passed_with_three(&self, branch: &str, commit: &str, says: &str) {
        self.passed(branch, commit, DAY, json!([chapter("one", "Hello.")])).await;
        let mut texts = Vec::new();
        for (id, title, says) in [("loans", "Loans", "Hello."), ("rates", "Rates", says)] {
            let chapters = with_intro(title, json!([chapter("one", says)]));
            let text = json!({ "id": id, "title": title, "head": "h", "chapters": chapters });
            texts.push((id, title, self.keeps(TEXTS, &text).await));
        }
        let edit = |site: &mut SiteFile| {
            for (id, title, text) in texts {
                let mut video = site.videos[0].clone();
                (video.id, video.title) = (id.to_owned(), title.to_owned());
                (video.link_id, video.text) = (format!("{id}-{id}-{id}-{id}"), text);
                site.playlists[0].videos.push(video.id.clone());
                site.videos.push(video);
            }
        };
        self.edits_site(commit, edit).await;
    }

    async fn says(&self, tool: &str, input: Value) -> String {
        let answer = self.tool(tool, input).await;
        assert_ne!(answer["isError"], true, "{answer}");
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    }

    /// The tab Changes of the open draft `branch`, `draft` and `project` say `line`, and `draft` lists `count` videos.
    async fn same_line(&self, branch: &str, line: &str, count: usize) {
        let (_, page) = self.page(&format!("/acme/projects/finance/drafts/{branch}")).await;
        assert_eq!(said_of_changes(&page), line);
        let input = json!({ "address": "acme/finance", "branch": branch });
        let draft = self.says("draft", input).await;
        let states = ["    added ", "    changed ", "    removed "];
        let listed =
            draft.lines().filter(|line| states.iter().any(|state| line.starts_with(state)));
        assert_eq!(listed.count(), count, "{draft}");
        assert!(draft.contains(&format!(": {line}\n")), "{draft}");
        let project = self.says("project", json!({ "address": "acme/finance" })).await;
        let of_draft =
            project.lines().find(|line| line.contains(&format!("({branch}) revision "))).unwrap();
        assert!(of_draft.ends_with(&format!(": passed. {line}")), "{of_draft}");
    }

    /// The numbers of the build of `commit` and of its first run.
    async fn numbers(&self, commit: &str) -> String {
        let run = self.run("finance", commit).await;
        let build = sqlx::query_scalar::<_, i64>("SELECT task FROM runs WHERE id = $1").bind(run);
        let build = build.fetch_one(&self.server.store.database).await.unwrap();
        format!("(build {build}, run {run})")
    }
}

/// What an agent reads of the changes of a page.
pub(super) fn said_of_changes(page: &Value) -> String {
    let videos = page["changes"]["videos"].as_array().unwrap();
    let count = |state| videos.iter().filter(|video| video["state"] == state).count();
    let project = !page["changes"]["project"].is_null();
    ChangeCounts {
        added: count("added"),
        removed: count("removed"),
        changed: count("changed"),
        same: count("same"),
        project,
    }
    .to_string()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_run_of_a_build_names_the_tool_that_shows_that_build() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
        settings.builds_per_person_per_hour = MANY;
    })
    .await;
    install.finance().await;
    install.agent().await;
    let mut commits = Vec::new();
    for text in ["one", "two", "three"] {
        let commit = install.commit("ana/rates", text).await;
        install.passed("ana/rates", &commit, DAY, json!([chapter("one", "Hello.")])).await;
        commits.push(commit);
    }
    // The run of `commit` stops, and an agent calls retry with it. The number of the new run is `RUN` in the answer.
    let retried = async |commit: &str| {
        let run = install.run("finance", commit).await;
        let stops = "UPDATE runs SET state = 'stopped' WHERE id = $1";
        let no_site =
            "UPDATE builds SET site = NULL WHERE task = (SELECT task FROM runs WHERE id = $1)";
        for change in [stops, no_site] {
            let change = sqlx::query(change).bind(run);
            change.execute(&install.server.store.database).await.unwrap();
        }
        let said = install.says("retry", json!({ "run": run })).await;
        let newest = sqlx::query_scalar::<_, i64>("SELECT MAX(id) FROM runs");
        let newest = newest.fetch_one(&install.server.store.database).await.unwrap();
        let (_, call) = said.split_once(&format!(", run {newest}. ")).unwrap();
        call.replace(&newest.to_string(), "RUN")
    };
    let [first, second, third] = &*commits else { unreachable!("three commits") };

    // `draft` shows the revision 3 only.
    let older = "It is the build of an older revision. For its state, call run with RUN.";
    assert_eq!(retried(second).await, older);
    let run = install.run("finance", first).await;
    let said = install.says("run", json!({ "run": run })).await;
    assert!(said.contains(": passed. ") && !said.contains("call "), "{said}");

    let publish = json!({ "address": "finance", "branch": "ana/rates", "commit": third });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    let of_main = "For the videos or the errors, call project with acme/finance.";
    assert_eq!(retried(third).await, of_main);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_finds_a_project_and_reads_what_a_draft_changes() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.finance().await;
    install.agent().await;
    let of_project = json!({ "address": "acme/finance" });
    let of = |branch: &str| json!({ "address": "acme/finance", "branch": branch });
    let drafts = "http://app.test/acme/projects/finance/drafts";
    let videos =
        |video: &str| format!("http://app.test/acme/projects/finance/revisions/1/videos/{video}");

    // The first version has nothing to compare with.
    let first = install.commit("ana/first", "first").await;
    install.passed_with_three("ana/first", &first, "The rate is 5%.").await;
    let numbers = install.numbers(&first).await;
    assert_eq!(
        install.says("draft", of("ana/first")).await,
        format!(
            "first (ana/first) in acme/finance: revision 1 @{first}, pushed by {ANA}
  passed {numbers}: check 0 s (total 0 s)
  the first version: 3 videos added.
    added bonds \"Bonds\": {}/ana/first
    added loans \"Loans\": {}/ana/first
    added rates \"Rates\": {}/ana/first
  draft page: {drafts}/ana/first",
            videos("bonds"),
            videos("loans"),
            videos("rates")
        )
    );
    install.same_line("ana/first", "3 videos added.", 3).await;
    let publish = json!({ "address": "finance", "branch": "ana/first", "commit": first });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    install.git(&["fetch", "-q", "origin", "main"]);
    let main = install.git(&["rev-parse", "FETCH_HEAD"]);

    // One draft changes a video. The build of the other one runs.
    install.git(&["checkout", "-q", "-B", "work", &main]);
    let rates = install.commit("ana/rates", "Correct the rate").await;
    install.passed_with_three("ana/rates", &rates, "The rate is 6%.").await;
    install.git(&["checkout", "-q", "-B", "work", &main]);
    let theme = install.commit("ana/theme", "Use the new theme").await;
    install.passed_with_three("ana/theme", &theme, "The rate is 5%.").await;
    let (numbers, waits) = (install.numbers(&rates).await, install.numbers(&theme).await);
    let site = install.site_of(&theme).await;
    // The build of a version is that of its draft, and it has a warning.
    let of_main = install.numbers(&first).await;
    let run = install.run("finance", &first).await;
    let warns = sqlx::query("UPDATE runs SET warnings = 1 WHERE id = $1").bind(run);
    warns.execute(&install.server.store.database).await.unwrap();
    // Its run is the last one.
    install
        .sql(
            "UPDATE runs SET state = 'running', step = 'npm ci', ended_at = NULL, report = NULL
               WHERE id = (SELECT MAX(id) FROM runs);
             UPDATE builds SET site = NULL WHERE task = (SELECT MAX(task) FROM runs);
             UPDATE revisions SET pushed_at = now() + INTERVAL '1 minute' WHERE branch = 'ana/theme'",
        )
        .await;

    let head = format!("finance (acme/finance): version 1, \"first\", published by {ANA}");
    assert_eq!(
        install.says("list", json!({})).await,
        format!("{head} · 3 videos · 2 open drafts · 0 open issues")
    );
    assert_eq!(
        install.says("project", of_project.clone()).await,
        format!(
            "{head}
  main @{main}
  passed {of_main}: check 0 s (total 0 s)
  1 warning: call warnings with run {run}, correct it if it is right in a draft
  3 published videos:
    bonds \"Bonds\": http://app.test/acme/v/Ym9uZHMtYm9uZHMtYm9uZA
    loans \"Loans\": http://app.test/acme/v/loans-loans-loans-loans
    rates \"Rates\": http://app.test/acme/v/rates-rates-rates-rates
  2 open drafts: call draft with this address and the branch
    Use the new theme (ana/theme) revision 1, pushed by {ANA}: building
    Correct the rate (ana/rates) revision 1, pushed by {ANA}: passed. 1 video changed, 2 unchanged."
        )
    );
    assert_eq!(
        install.says("draft", of("ana/rates")).await,
        format!(
            "Correct the rate (ana/rates) in acme/finance: revision 1 @{rates}, pushed by {ANA}
  passed {numbers}: check 0 s (total 0 s)
  changes from version 1: 1 video changed, 2 unchanged.
    changed rates \"Rates\": {}/ana/rates
  draft page: {drafts}/ana/rates",
            videos("rates")
        )
    );
    let says = install.says("draft", of("ana/theme")).await;
    let (before, after) = says.split_once("npm ci, ").unwrap();
    let (seconds, after) = after.split_once(' ').unwrap();
    assert!(seconds.parse::<u32>().is_ok(), "{says}");
    let of_theme = format!(
        "Use the new theme (ana/theme) in acme/finance: revision 1 @{theme}, pushed by {ANA}\n"
    );
    assert_eq!(before, format!("{of_theme}  building: "));
    let page = format!("\n  draft page: {drafts}/ana/theme");
    assert_eq!(after, format!("s {waits}. Call draft again after 15 seconds{page}"));

    // The build passes, and changes nothing.
    let done =
        "UPDATE runs SET state = 'passed', ended_at = now() WHERE id = (SELECT MAX(id) FROM runs)";
    install.sql(done).await;
    let row = sqlx::query("UPDATE builds SET site = $1 WHERE \"commit\" = $2");
    row.bind(site).bind(&theme).execute(&install.server.store.database).await.unwrap();
    assert_eq!(
        install.says("draft", of("ana/theme")).await,
        format!("{of_theme}  passed {waits}\n  changes from version 1: No video changed.{page}")
    );
    install.same_line("ana/theme", "No video changed.", 0).await;
    install.same_line("ana/rates", "1 video changed, 2 unchanged.", 1).await;
    // A draft that removes a video, changes one, and has a new one.
    let edit = |site: &mut SiteFile| site.videos[0].link_id = "stocks-stocks-stocks-s".to_owned();
    install.edits_site(&rates, edit).await;
    install.same_line("ana/rates", "1 video added, 1 removed, 1 changed, 1 unchanged.", 3).await;

    // After the publish of one, the other one does not have the newest version: the page says it too.
    let publish = json!({ "address": "finance", "branch": "ana/theme", "commit": theme });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    let says = install.says("draft", of("ana/rates")).await;
    let why = "version 2 is not in this draft: merge main into it, and push";
    let end = format!("\n  cannot be published: {why}\n  draft page: {drafts}/ana/rates");
    assert!(says.ends_with(&end), "{says}");
    // The base of this draft is not the newest version.
    install.same_line("ana/rates", "1 video added, 1 removed, 1 changed, 1 unchanged.", 3).await;
    let (_, page) = install.page("/acme/projects/finance/drafts/ana/rates").await;
    assert_eq!(page["notPublishable"], json!(DraftRefusal::Missing { version: 2 }));
    let says = install.says("draft", of("ana/theme")).await;
    assert!(says.starts_with(&format!("{of_theme}  published as version 2\n")), "{says}");

    // A wrong name says which tool gives the correct one.
    for (tool, input, why) in [
        (
            "project",
            json!({ "address": "acme/none" }),
            "there is no project acme/none. Call list for the addresses",
        ),
        (
            "draft",
            of("none"),
            "acme/finance has no draft none. Call project with acme/finance for its open drafts",
        ),
    ] {
        let refused = install.tool(tool, input).await;
        assert_eq!(json!([refused["isError"], refused["content"][0]["text"]]), json!([true, why]));
    }
}

/// Fails when an object in the schema `part` takes a field that it does not name.
fn is_closed(tool: &Value, part: &Value) {
    if part["type"] == "object" {
        assert_eq!(part["additionalProperties"], false, "{tool}: {part}");
    }
    match part {
        Value::Object(fields) => fields.values().for_each(|part| is_closed(tool, part)),
        Value::Array(parts) => parts.iter().for_each(|part| is_closed(tool, part)),
        _ => (),
    }
}

/// An agent that misspells an argument learns it: its schema and its answer say so, for each tool of the list.
#[tokio::test(flavor = "multi_thread")]
async fn each_tool_refuses_an_argument_that_it_does_not_have() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    let list = install.mcp("ana", "tools/list", json!({})).await["result"]["tools"].take();
    let list = list.as_array().unwrap();
    assert!(!list.is_empty());
    for tool in list {
        let (name, schema) = (&tool["name"], &tool["inputSchema"]);
        assert_eq!(schema["type"], "object", "{name}");
        is_closed(name, schema);
        let answer = install.tool(name.as_str().unwrap(), json!({ "narator": "dora" })).await;
        let says = answer["content"][0]["text"].as_str().unwrap();
        assert_eq!(answer["isError"], true, "{name}: {says}");
        assert!(
            says.starts_with("Input validation error: unknown field `narator`, "),
            "{name}: {says}"
        );
        for argument in schema["properties"].as_object().unwrap().keys() {
            assert!(says.contains(&format!("`{argument}`")), "{name}: {says}");
        }
    }
}
