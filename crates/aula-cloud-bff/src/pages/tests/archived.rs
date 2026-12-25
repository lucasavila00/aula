//! Who reads an archived project, and that nobody changes it: each page, link, file, tool and action, through the
//! router. Ana is an admin, and Bruno has the level `write`.

use super::strangers::{Answer, Finance, actions};
use super::*;

const DRAFT: &str = "ana/more-bonds";
const ARCHIVED: &str = "the project finance is archived";
const NO_PROJECT: &str = "there is no project finance";
const NO_VIDEO: &str = "is not a link of a video of this app";
/// The key of no video.
const NO_KEY: &str = "AAAAAAAAAAAAAAAAAAAAAA";
const NO_FRAME: &str = "sign in to watch this video\n";
const NO_CARD: &str = "this card link is not valid or has expired\n";

impl Install {
    /// The answer to a request for `path` with the session of `person`.
    async fn sees(&self, person: &str, path: &str) -> Answer {
        let request = Request::builder().uri(path).header(header::HOST, "app.test");
        let request = request.header(header::COOKIE, format!("aula-session={person}"));
        self.answered(request.body(Body::empty()).unwrap()).await
    }

    /// The answer to `url`, for the browser of `person`.
    async fn plays(&self, url: &str, person: &str) -> Answer {
        self.sees(person, url.strip_prefix("http://app.test").unwrap()).await
    }

    /// The URL of the frame of the page of the published video.
    async fn frame(&self, person: &str) -> String {
        let (_, props) = self.page_of(person, &self.video("finance", "bonds").await).await;
        props["frame"].as_str().unwrap().to_owned()
    }

    /// The URL of the folder of the site that the card of a chat of `person` reads.
    pub async fn card(&self, person: &str) -> String {
        let video = self.video("finance", "bonds").await;
        let link = json!({ "link": format!("http://app.test{video}") });
        let watched = self.tool_of(person, "watch", link).await;
        watched["structuredContent"]["start"]["site"].as_str().unwrap().to_owned()
    }

    async fn show_archived(&self, on: bool) {
        let body = json!({ "showArchived": on, "back": "/" });
        let shown = self.act("archived-projects", body).await;
        assert_eq!(shown, (StatusCode::SEE_OTHER, json!("/")));
    }

    /// Bruno gets the answer of a project that does not exist.
    async fn no_project_for_bruno(&self, tool: &str, input: &Value) {
        let refused = self.tool_of("bruno", tool, input.clone()).await;
        assert_eq!(refused["isError"], true, "{tool}");
        let why = if input.to_string().contains("/v/") { NO_VIDEO } else { NO_PROJECT };
        assert!(text_of(&refused).contains(why), "{tool}: {refused}");
        let video = self.video("finance", "bonds").await;
        let key = video.strip_prefix("/v/").unwrap();
        let none = serde_json::from_str(&input.to_string().replace(key, NO_KEY)).unwrap();
        let missing = self.tool_of("bruno", tool, no_address(&none)).await;
        assert_eq!(missing["isError"], true, "{tool}");
        let missing = text_of(&missing).replace("missing", "finance").replace(NO_KEY, key);
        assert_eq!(text_of(&refused), missing, "{tool}");
    }

    async fn archive(&self) {
        let archived = self.act("project/archive", json!({ "address": "finance" })).await;
        assert_eq!(archived, (StatusCode::SEE_OTHER, json!("/")));
    }
}

/// `input` with an address that no project has.
fn no_address(input: &Value) -> Value {
    serde_json::from_str(&input.to_string().replace("finance", "missing")).unwrap()
}

fn text_of(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_with_the_setting_opens_the_pages() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    install.create("other").await;
    finance.set("public-listed").await;
    let api = "/api/artifacts/namespaces/default/repos/finance";
    let mut paths = finance.closed();
    // The other project is not archived, and these pages are of no project.
    paths.retain(|path| path.contains("finance"));
    paths.extend([api.to_owned(), format!("{api}/raw/main/videos/index.ts")]);
    // The log of a build is no page.
    let build = format!("/projects/finance/builds/{}/1", finance.main);
    paths.extend([format!("{build}/log"), format!("{build}/log.txt")]);
    let mut before = Vec::new();
    for path in &paths {
        before.push(install.sees("ana", path).await.status);
    }
    assert!(before.iter().filter(|status| **status == StatusCode::OK).count() > 15, "{before:?}");
    let video = &*install.video("finance", "bonds").await;
    assert_eq!(install.sees("bruno", video).await.status, StatusCode::OK);
    install.archive().await;

    // Bruno, also with the setting in the database, and Ana with the setting off: there is no project.
    let hidden = async |person: &str| {
        for path in &paths {
            let answer = install.sees(person, path).await;
            assert_eq!(answer.status, StatusCode::NOT_FOUND, "{person} {path}: {answer:?}");
            if path.starts_with("/projects/") {
                let ghost = install.sees(person, &path.replace("finance", "missing")).await;
                assert_eq!(answer.body.replace("finance", "missing"), ghost.body, "{path}");
                assert_eq!(answer.headers, ghost.headers, "{path}");
            } else if path.starts_with("/stills/") {
                let none = install.sees(person, "/stills/finance/none").await;
                assert_eq!((answer.body, answer.headers), (none.body, none.headers), "{path}");
            } else if path.starts_with("/api/") {
                let ghost = install.sees(person, &path.replace("finance", "missing")).await;
                assert_eq!(answer, ghost, "{path}");
            }
        }
        let gone = install.sees(person, video).await;
        assert_eq!(gone, install.sees(person, &format!("/v/{NO_KEY}")).await);
        assert_eq!(gone.status, StatusCode::NOT_FOUND, "{gone:?}");
        let (_, home) = install.page_of(person, "/").await;
        assert_eq!(home["projects"].as_array().unwrap().len(), 1);
        assert_eq!(home["projects"][0]["address"], "other");
    };
    hidden("ana").await;
    hidden("bruno").await;
    install.sql("UPDATE people SET show_archived = TRUE WHERE id = 'bruno'").await;
    hidden("bruno").await;
    let on = json!({ "showArchived": true, "back": "/" });
    let (status, page) = install.act_of("bruno", "archived-projects", on).await;
    let why = json!("Only an admin can see the archived projects.");
    assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &why));

    // Ana with the setting on: each page as before.
    install.show_archived(true).await;
    for (path, before) in paths.iter().zip(&before) {
        let answer = install.sees("ana", path).await;
        if path.ends_with("/settings") {
            // Each control of the page writes.
            assert_eq!(answer.status, StatusCode::FORBIDDEN, "{path}: {answer:?}");
            assert!(answer.body.contains(ARCHIVED), "{answer:?}");
            continue;
        }
        assert_eq!(answer.status, *before, "{path}: {answer:?}");
    }
    let (_, home) = install.page("/").await;
    let list: Vec<_> = home["projects"].as_array().unwrap().iter().collect();
    let mark = |at: usize| json!([list[at]["address"], list[at]["archived"]["person"]]);
    assert_eq!((mark(0), mark(1)), (json!(["other", null]), json!(["finance", ANA])));
    let (_, props) = install.page("/projects/finance").await;
    assert_eq!(json!([props["bar"]["archived"], props["project"]["share"]]), json!([true, null]));
    let (_, props) = install.page(video).await;
    assert_eq!(json!([props["bar"]["archived"], props["share"]]), json!([true, null]));
    let (_, props) = install.page("/projects/finance/builds").await;
    assert_eq!(props["builds"]["total"], json!(2));
    let (_, props) = install.page(&format!("/projects/finance/commit/{}", finance.draft)).await;
    assert_eq!(props["retryable"], json!(false));
    let repository = install.sees("ana", api).await.body;
    assert!(repository.contains(r#""read_only":true"#), "{repository}");
    let (_, activity) = install.page("/activity").await;
    assert_eq!(activity["activity"]["items"][0]["href"], "/projects/finance");

    // A person with no sign-in sees no project, whatever the setting of Ana is. (`closed` compares with a project
    // that does not exist.)
    for path in &paths {
        if path.starts_with("/api/") {
            let answer = install.sees("nobody", path).await;
            let ghost = install.sees("nobody", &path.replace("finance", "missing")).await;
            assert_eq!((answer.status, &answer), (StatusCode::UNAUTHORIZED, &ghost), "{path}");
        } else {
            install.closed(path).await;
        }
    }
}

/// A build of an archived project has its place in the queue. Only who reads the project sees whose it is.
#[tokio::test(flavor = "multi_thread")]
async fn the_queue_has_no_name_of_an_archived_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    install.archive().await;
    install
        .sql("UPDATE builds SET state = 'queued', queued_at = created_at, ended_at = NULL WHERE branch = 'main'")
        .await;
    let (_, mut props) = install.page_of("bruno", "/builds").await;
    let row = props["queue"]["builds"][0].take();
    assert!(row["milliseconds"].is_i64(), "{row}");
    let hidden = json!({
        "kind": "hidden", "state": "queued", "place": 1, "milliseconds": row["milliseconds"],
    });
    assert_eq!(row, hidden);
    install.show_archived(true).await;
    let (_, props) = install.page("/builds").await;
    assert_eq!(props["queue"]["builds"][0]["build"]["address"], "finance");
}

/// The keys of the files of a video stop with the right to read the project, not at their end.
#[tokio::test(flavor = "multi_thread")]
async fn a_key_of_a_video_stops_when_the_person_cannot_read_the_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    install.sign_in("bruno").await;
    // Bruno is an admin at first.
    let level = async |level: &str| {
        let body = json!({ "person": "bruno", "level": level });
        assert_eq!(install.act("people/level", body).await.0, StatusCode::OK);
    };
    level("admin").await;
    let frame = install.frame("bruno").await;
    let card = install.card("bruno").await;
    let host = |site: &str| format!("{}/aula-host.json", site.split("/bonds/").next().unwrap());
    let comment = async |url: String, person: &str| {
        let answer = install.plays(&url.replace("//aula-host", "/aula-host"), person).await;
        assert_eq!(answer.status, StatusCode::OK, "{url}: {answer:?}");
        serde_json::from_str::<Value>(&answer.body).unwrap()["comment"].take()
    };
    let video = |card: &str| format!("{card}bonds/site-01234567.json");
    assert_eq!(install.plays(&frame, "bruno").await.status, StatusCode::OK);
    assert_eq!(install.plays(&video(&card), "nobody").await.status, StatusCode::OK);
    assert_eq!(comment(host(&frame), "bruno").await, json!(true));
    install.archive().await;

    // The setting is off: the page plays nothing, and the chat plays the video.
    let closed = install.plays(&frame, "bruno").await;
    let no_key = install.plays(&frame, "nobody").await;
    assert_eq!((closed.status, &*closed.body), (StatusCode::FORBIDDEN, NO_FRAME));
    assert_eq!(closed, no_key);
    assert_eq!(install.plays(&video(&card), "nobody").await.status, StatusCode::OK);
    let new_card = install.card("bruno").await;
    assert_eq!(install.plays(&video(&new_card), "nobody").await.status, StatusCode::OK);
    // Nobody comments on it.
    assert_eq!(comment(format!("{card}aula-host.json"), "nobody").await, json!(false));

    // The setting is on.
    install.sql("UPDATE people SET show_archived = TRUE WHERE id = 'bruno'").await;
    assert_eq!(install.plays(&frame, "bruno").await.status, StatusCode::OK);
    assert_eq!(comment(host(&frame), "bruno").await, json!(false));

    // Bruno is no admin now. His keys are not at their end, and the next request is closed.
    level("write").await;
    assert_eq!(install.plays(&frame, "bruno").await, no_key);
    let first = video(&card);
    let (_, rest) = first.split_once("/card/").unwrap().1.split_once('/').unwrap();
    let wrong = install.plays(&format!("http://app.test/card/wrong/{rest}"), "nobody").await;
    assert_eq!((wrong.status, &*wrong.body), (StatusCode::FORBIDDEN, NO_CARD));
    for card in [&card, &new_card] {
        assert_eq!(install.plays(&video(card), "nobody").await, wrong);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_agent_of_an_admin_reads_and_nobody_writes() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    install.sign_in("bruno").await;
    install.create("other").await;
    let on_draft = json!({ "address": "finance", "branch": DRAFT });
    let of_project = json!({ "address": "finance" });
    let comments = install.tool("comments", of_project.clone()).await;
    let comment = comments["structuredContent"]["comments"]["items"][0]["id"].clone();
    let threads = install.tool("threads", on_draft.clone()).await;
    let thread = threads["structuredContent"]["threads"]["items"][0]["id"].clone();
    assert!(comment.is_string() && thread.is_string(), "{comments} {threads}");
    let remote = install.tool("remote", of_project.clone()).await;
    let token = text_of(&remote).split_once("Bearer ").unwrap().1.split('"').next().unwrap();
    let build = format!("finance@{}/1", finance.draft);
    let video = &*install.video("finance", "bonds").await;
    let links = [
        format!("http://app.test{video}"),
        format!("http://app.test/projects/finance/commit/{}/videos/bonds", finance.draft),
    ];
    let with = |more: Value| {
        let mut body = on_draft.clone();
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        body
    };
    let reads = [
        ("show", json!({ "links": links })),
        ("watch", json!({ "link": links[0] })),
        ("comments", of_project.clone()),
        ("threads", on_draft.clone()),
        ("errors", json!({ "build": build })),
        ("warnings", json!({ "build": build })),
    ];
    install.archive().await;

    // The setting of the web app is off. The archived project is last, and it has its mark.
    let list = install.tool("list", json!({})).await;
    let list = text_of(&list);
    let (other, archived) = (
        list.find("other (other): no version yet").unwrap(),
        list.find("ARCHIVED, only to read: finance (finance), archived by ana@example.com at ")
            .unwrap(),
    );
    assert!(other < archived, "{list}");
    let of_bruno = install.tool_of("bruno", "list", json!({})).await;
    assert!(!text_of(&of_bruno).contains("finance"), "{of_bruno}");
    for (tool, input) in reads {
        let read = install.tool(tool, input.clone()).await;
        assert_ne!(read["isError"], true, "{tool}: {read}");
        install.no_project_for_bruno(tool, &input).await;
        if tool == "show" {
            let lines = text_of(&read);
            assert_eq!(lines.matches("(finance, archived").count(), 2, "{lines}");
            // The card of an open draft has the button Review and publish.
            let card = &read["structuredContent"]["cards"][1];
            assert_eq!(json!([card["draft"], card["page"]]), json!([null, links[1]]));
        }
        if tool == "watch" {
            assert_eq!(read["structuredContent"]["start"]["comment"], false, "{read}");
        }
    }

    // No tool writes.
    install.show_archived(true).await;
    let rows = install.rows().await;
    let writes = [
        ("remote", of_project.clone()),
        ("retry", json!({ "build": build })),
        ("fixes", with(json!({ "comments": [comment] }))),
        ("answer", with(json!({ "thread": thread, "text": "Done." }))),
        ("start_thread", with(json!({ "text": "Say it again." }))),
        ("write_comment", json!({ "link": links[0], "text": "Slow.", "seconds": 3 })),
        ("archive", json!({ "address": "finance", "id": comment })),
    ];
    for (tool, input) in writes {
        let refused = install.tool(tool, input.clone()).await;
        assert_eq!(refused["isError"], true, "{tool}");
        assert!(text_of(&refused).contains(ARCHIVED), "{tool}: {refused}");
        if tool == "remote" {
            // For an address with no project, it makes one.
            let taken = install.tool_of("bruno", tool, input).await;
            assert_eq!(taken["isError"], true);
            let why = "the address finance is taken: call remote with another address";
            assert_eq!(text_of(&taken), why);
        } else {
            install.no_project_for_bruno(tool, &input).await;
        }
    }

    // No action writes. Each action of a project is here.
    let (main, draft) = (&finance.main, &finance.draft);
    let writes = [
        (
            "project/rename",
            json!({ "address": "finance", "name": "A", "newAddress": "a", "back": "/" }),
        ),
        ("project/archive", of_project.clone()),
        (
            "project/visibility",
            json!({ "address": "finance", "visibility": "public-listed", "back": "/" }),
        ),
        ("draft/rename", with(json!({ "name": "A" }))),
        ("draft/publish", with(json!({ "commit": draft, "base": main }))),
        ("draft/close", with(json!({ "commit": draft }))),
        (
            "comment/write",
            json!({ "address": "finance", "video": "bonds", "commit": main, "back": video,
            "chapter": "one", "number": 1, "text": "Slow." }),
        ),
        (
            "comment/close",
            json!({ "address": "finance", "comment": comment, "text": "No.", "back": video }),
        ),
        ("thread/start", with(json!({ "text": "Say it again.", "back": "/" }))),
        (
            "thread/write",
            with(json!({ "thread": thread, "text": "Done.", "does": null, "back": "/" })),
        ),
        ("build/retry", json!({ "address": "finance", "commit": draft })),
        ("build/restart", json!({ "address": "finance", "commit": draft, "n": 1 })),
    ];
    let others = [
        "project/create",
        "comments/closed",
        "commits/show",
        "build/warnings",
        // The two work on a build of an archived project, which has a place in the queue.
        "build/stop",
        "build/move-to-top",
        "builds/show",
        "activity/show",
        "people/show",
        "projects/show",
        "people/level",
        "code-mode",
        "archived-projects",
        "sign-out",
    ];
    let mut known: Vec<_> = writes.iter().map(|(action, _)| *action).chain(others).collect();
    let mut all = actions();
    known.sort_unstable();
    all.sort_unstable();
    assert_eq!(known, all);
    let heads = install.git(&["ls-remote", "origin"]);
    let answer = async |person: &str, action: &str, body: &Value| {
        let (status, page) = install.act_of(person, action, body.clone()).await;
        (status, page["props"]["message"].clone())
    };
    let is_archived = (StatusCode::FORBIDDEN, json!(ARCHIVED));
    let no_project = (StatusCode::NOT_FOUND, json!(NO_PROJECT));
    for (action, body) in &writes {
        assert_eq!(answer("ana", action, body).await, is_archived, "{action}");
        let of_bruno = answer("bruno", action, body).await;
        if ["project/archive", "project/visibility"].contains(action) {
            // Only an admin can, in each project.
            assert_eq!(of_bruno, answer("bruno", action, &no_address(body)).await, "{action}");
            continue;
        }
        assert_eq!(of_bruno, no_project, "{action}");
        let (status, why) = answer("bruno", action, &no_address(body)).await;
        let why = why.as_str().unwrap().replace("missing", "finance");
        assert_eq!((status, json!(why)), no_project, "{action}");
    }
    // The build ended, so the two change nothing.
    let build = json!({ "address": "finance", "commit": draft, "n": 1, "back": "/" });
    for action in ["build/stop", "build/move-to-top"] {
        let done = install.act(action, build.clone()).await;
        assert_eq!(done, (StatusCode::SEE_OTHER, json!("/")), "{action}");
        assert_eq!(answer("bruno", action, &build).await.0, StatusCode::NOT_FOUND, "{action}");
    }
    install.show_archived(false).await;
    for (action, body) in &writes {
        assert_eq!(answer("ana", action, body).await, no_project, "{action}");
    }
    assert_eq!(install.git(&["ls-remote", "origin"]), heads);
    // `starts` counts the calls of the tools.
    let changed: Vec<_> =
        install.rows().await.into_iter().zip(rows).filter(|(a, b)| a != b).collect();
    assert!(changed.iter().all(|(now, _)| now.0 == "starts"), "{changed:?}");

    // No clone and no push, with a token from before.
    for service in ["git-upload-pack", "git-receive-pack"] {
        let path = format!("/git/finance.git/info/refs?service={service}");
        let bearer = format!("Bearer {token}");
        let answer = {
            let request = Request::builder().uri(&path).header(header::HOST, "app.test");
            let request = request.header(header::AUTHORIZATION, &bearer);
            install.answered(request.body(Body::empty()).unwrap()).await
        };
        assert!(answer.body.contains("the repository finance is archived"), "{answer:?}");
    }
}
