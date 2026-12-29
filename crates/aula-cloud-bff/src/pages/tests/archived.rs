//! Who reads an archived project, and that nobody changes it: each page, link, file, tool and action, through the
//! router. Ana is an admin, and Bruno has the level `write`.

use super::strangers::{Answer, Finance, actions};
use super::*;

const DRAFT: &str = "ana/more-bonds";
const ARCHIVED: &str = "the project finance is archived";
const NO_PROJECT: &str = "there is no project finance";
const NO_RUN: &str = " in the projects that you can read";
const NO_VIDEO: &str = "is not a link of a video of this app";
/// The link id of no video.
const NO_LINK_ID: &str = "AAAAAAAAAAAAAAAAAAAAAA";
const NO_FRAME: &str = "not found\n";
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
        watched["structuredContent"]["start"]["files"].as_str().unwrap().to_owned()
    }

    /// Bruno gets the answer of a project that does not exist.
    async fn no_project_for_bruno(&self, tool: &str, input: &Value) {
        let refused = self.tool_of("bruno", tool, input.clone()).await;
        assert_eq!(refused["isError"], true, "{tool}");
        let why = if input.to_string().contains("/acme/v/") {
            NO_VIDEO
        } else if input["run"].is_i64() || input["id"].is_i64() {
            NO_RUN
        } else {
            NO_PROJECT
        };
        let said = text_of(&refused).replace("acme/finance", "finance");
        assert!(said.contains(why), "{tool}: {refused}");
        let video = self.video("finance", "bonds").await;
        let link_id = video.strip_prefix("/acme/v/").unwrap();
        let mut none: Value =
            serde_json::from_str(&input.to_string().replace(link_id, NO_LINK_ID)).unwrap();
        let mut number = String::new();
        for name in ["run", "id"] {
            if input[name].is_i64() {
                none[name] = json!(7000);
                number = input[name].to_string();
            }
        }
        let missing = self.tool_of("bruno", tool, no_address(&none)).await;
        assert_eq!(missing["isError"], true, "{tool}");
        let missing = text_of(&missing)
            .replace("missing", "finance")
            .replace(NO_LINK_ID, link_id)
            .replace("7000", &number);
        assert_eq!(text_of(&refused), missing, "{tool}");
    }

    async fn archive(&self) {
        let archived = self.act("project/archive", json!({ "address": "finance" })).await;
        assert_eq!(archived, (StatusCode::SEE_OTHER, json!("/acme")));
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
async fn only_an_admin_opens_the_pages() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    install.create("other").await;
    finance.set("public-listed").await;
    let mut paths = finance.closed();
    // The other project is not archived, and these pages are of no project.
    paths.retain(|path| path.contains("finance"));
    // The log of a run is no page.
    let run = format!("/acme/projects/finance/runs/{}", finance.run);
    paths.extend([format!("{run}/log"), format!("{run}/log.txt")]);
    let mut before = Vec::new();
    for path in &paths {
        before.push(install.sees("ana", path).await.status);
    }
    assert!(before.iter().filter(|status| **status == StatusCode::OK).count() > 15, "{before:?}");
    let video = &*install.video("finance", "bonds").await;
    assert_eq!(install.sees("bruno", video).await.status, StatusCode::OK);
    install.archive().await;

    // This action only reads.
    let commits = json!({ "address": "finance", "branch": "main", "cursor": null });
    // For Bruno, there is no project.
    for path in &paths {
        let answer = install.sees("bruno", path).await;
        assert_eq!(answer.status, StatusCode::NOT_FOUND, "{path}: {answer:?}");
        if path.starts_with("/acme/projects/") {
            let ghost = install.sees("bruno", &path.replace("finance", "missing")).await;
            assert_eq!(answer.body.replace("finance", "missing"), ghost.body, "{path}");
            assert_eq!(answer.headers, ghost.headers, "{path}");
        }
    }
    let (status, page) = install.act_of("bruno", "commits/show", commits.clone()).await;
    let no_project = (StatusCode::NOT_FOUND, &json!(NO_PROJECT));
    assert_eq!((status, &page["props"]["message"]), no_project);
    let gone = install.sees("bruno", video).await;
    assert_eq!(gone, install.sees("bruno", &format!("/acme/v/{NO_LINK_ID}")).await);
    assert_eq!(gone.status, StatusCode::NOT_FOUND, "{gone:?}");
    let (_, home) = install.page_of("bruno", "/acme").await;
    assert_eq!(home["projects"].as_array().unwrap().len(), 1);
    assert_eq!(home["projects"][0]["address"], "other");

    // For Ana, each page is as before.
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
    let (_, home) = install.page("/acme").await;
    let list: Vec<_> = home["projects"].as_array().unwrap().iter().collect();
    let mark = |at: usize| json!([list[at]["address"], list[at]["archived"]["person"]]);
    assert_eq!((mark(0), mark(1)), (json!(["other", null]), json!(["finance", ANA])));
    let (_, props) = install.page("/acme/projects/finance").await;
    assert_eq!(json!([props["bar"]["archived"], props["project"]["share"]]), json!([true, null]));
    let (_, props) = install.page(video).await;
    assert_eq!(json!([props["bar"]["archived"], props["share"]]), json!([true, null]));
    assert_eq!(props["takes"], json!(null));
    let (_, props) = install.page("/acme/projects/finance/runs").await;
    assert_eq!(props["runs"]["items"].as_array().unwrap().len(), 2);
    let (_, props) =
        install.page(&format!("/acme/projects/finance/commit/{}", finance.draft)).await;
    assert_eq!(props["commit"]["build"]["retryable"], json!(false));
    assert_eq!(install.act("commits/show", commits.clone()).await.0, StatusCode::OK);
    let activity = install.activity_of("ana", "all").await;
    assert_eq!(activity["activity"]["items"][0]["href"], "/acme/projects/finance");

    // A person with no sign-in sees no project, also when an admin sees it. (`closed` compares with a project
    // that does not exist.)
    for path in &paths {
        install.closed(path).await;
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
        .sql("UPDATE runs SET state = 'queued', queued_at = created_at, ended_at = NULL, report = NULL WHERE id = (SELECT MIN(id) FROM runs);
             UPDATE builds SET site = NULL WHERE task = (SELECT task FROM runs WHERE state = 'queued')")
        .await;
    let (_, mut props) = install.page_of("bruno", "/acme/runs").await;
    let row = props["queue"]["runs"][0].take();
    assert!(row["milliseconds"].is_i64(), "{row}");
    let hidden = json!({
        "kind": "hidden", "state": "queued", "place": 1, "milliseconds": row["milliseconds"],
    });
    assert_eq!(row, hidden);
    let (_, props) = install.page("/acme/runs").await;
    assert_eq!(props["queue"]["runs"][0]["run"]["address"], "finance");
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
        let body = json!({ "person": "bruno", "level": level, "query": {} });
        assert_eq!(install.act("people/level", body).await.0, StatusCode::OK);
    };
    level("admin").await;
    let frame = install.frame("bruno").await;
    let card = install.card("bruno").await;
    let video = |card: &str| format!("{card}a1");
    assert_eq!(install.plays(&frame, "bruno").await.status, StatusCode::OK);
    assert_eq!(install.plays(&video(&card), "nobody").await.status, StatusCode::OK);
    install.archive().await;

    // An admin plays the video on its page and in the chat.
    assert_eq!(install.plays(&frame, "bruno").await.status, StatusCode::OK);
    assert_eq!(install.plays(&video(&card), "nobody").await.status, StatusCode::OK);
    let new_card = install.card("bruno").await;
    assert_eq!(install.plays(&video(&new_card), "nobody").await.status, StatusCode::OK);

    // Bruno is no admin now. His keys are not at their end, and the next request is closed.
    level("write").await;
    let closed = install.plays(&frame, "bruno").await;
    assert_eq!((closed.status, &*closed.body), (StatusCode::NOT_FOUND, NO_FRAME));
    let first = video(&card);
    let (_, rest) = first.split_once("/acme/card/").unwrap().1.split_once('/').unwrap();
    let wrong = install.plays(&format!("http://app.test/acme/card/wrong/{rest}"), "nobody").await;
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
    let on_draft = json!({ "address": "acme/finance", "branch": DRAFT });
    let of_project = json!({ "address": "acme/finance" });
    let issues = install.tool("issues", of_project.clone()).await;
    let issue = issues["structuredContent"]["issues"]["items"][0]["id"].clone();
    let threads = install.tool("threads", on_draft.clone()).await;
    let thread = threads["structuredContent"]["threads"]["items"][0]["id"].clone();
    assert!(issue.is_string() && thread.is_string(), "{issues} {threads}");
    let remote = install.tool("remote", of_project.clone()).await;
    let token = text_of(&remote).split_once("Bearer ").unwrap().1.split('"').next().unwrap();
    let build = install.run("finance", &finance.draft).await;
    let film = finance.film().await;
    for person in ["ana", "bruno"] {
        install.spoke(person, Some(build), "acme/zoey", "A bond pays.", 4100).await;
    }
    let video = &*install.video("finance", "bonds").await;
    let links = [
        format!("http://app.test{video}"),
        "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds".to_owned(),
    ];
    let with = |more: Value| {
        let mut body = on_draft.clone();
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        body
    };
    let reads = [
        ("project", of_project.clone()),
        ("draft", on_draft.clone()),
        ("show", json!({ "links": links })),
        ("watch", json!({ "link": links[0] })),
        ("issues", of_project.clone()),
        ("threads", on_draft.clone()),
        ("errors", json!({ "run": build })),
        ("warnings", json!({ "run": build })),
        // The web app stops a run of an archived project too.
        ("stop", json!({ "run": build })),
        ("run", json!({ "run": film.run })),
        ("stop", json!({ "run": film.run })),
        ("download", json!({ "id": film.id })),
    ];
    install.archive().await;

    // The archived project is last, and it has its mark.
    let list = install.tool("list", json!({})).await;
    let list = text_of(&list);
    let (other, archived) = (
        list.find("other (acme/other): no version yet").unwrap(),
        list.find(
            "ARCHIVED, only to read: finance (acme/finance), archived by ana@example.com at ",
        )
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
            assert_eq!(read["structuredContent"]["start"]["takes"], json!(null), "{read}");
        }
    }

    // No tool writes.
    let rows = install.rows().await;
    let writes = [
        ("remote", of_project.clone()),
        ("retry", json!({ "run": build })),
        ("export", json!({ "address": "acme/finance", "video": "bonds" })),
        ("fixes", with(json!({ "issues": [issue] }))),
        ("answer", with(json!({ "thread": thread, "text": "Done." }))),
        ("start_thread", with(json!({ "text": "Say it again." }))),
        ("write_issue", json!({ "link": links[0], "text": "Slow.", "seconds": 3 })),
        ("archive", json!({ "address": "acme/finance", "id": issue })),
    ];
    for (tool, input) in writes {
        let refused = install.tool(tool, input.clone()).await;
        assert_eq!(refused["isError"], true, "{tool}");
        let said = text_of(&refused).replace("acme/finance", "finance");
        assert!(said.contains(ARCHIVED), "{tool}: {refused}");
        if tool == "remote" {
            // For an address with no project, it makes one.
            let taken = install.tool_of("bruno", tool, input).await;
            assert_eq!(taken["isError"], true);
            let why = "the address acme/finance is taken: call remote with another address";
            assert_eq!(text_of(&taken), why);
        } else {
            install.no_project_for_bruno(tool, &input).await;
        }
    }

    // No action writes. Each action of a project is here.
    let (main, draft) = (&finance.main, &finance.draft);
    let with = |more: Value| {
        let mut body = with(more);
        body["address"] = json!("finance");
        body
    };
    let writes = [
        (
            "project/rename",
            json!({ "address": "finance", "name": "A", "newAddress": "a", "back": "/" }),
        ),
        ("project/archive", json!({ "address": "finance" })),
        (
            "project/visibility",
            json!({ "address": "finance", "visibility": "public-listed", "back": "/" }),
        ),
        ("draft/rename", with(json!({ "name": "A" }))),
        ("draft/publish", with(json!({ "commit": draft }))),
        ("draft/close", with(json!({ "commit": draft }))),
        (
            "issue/write",
            json!({ "address": "finance", "localId": "bonds", "commit": main, "back": video,
            "chapter": "one", "number": 1, "text": "Slow." }),
        ),
        (
            "issue/close",
            json!({ "address": "finance", "issue": issue, "text": "No.", "back": video }),
        ),
        ("thread/start", with(json!({ "text": "Say it again.", "back": "/" }))),
        (
            "thread/write",
            with(json!({ "thread": thread, "text": "Done.", "does": null, "back": "/" })),
        ),
        ("run/retry", json!({ "run": build })),
    ];
    let others = [
        "project/create",
        "issues/of-video",
        "issues/show",
        "commits/show",
        "run/warnings",
        // The two work on a run of an archived project, which has a place in the queue.
        "run/stop",
        "run/move-to-top",
        "downloads/show",
        "runs/show",
        "activity/show",
        "narration/show",
        "people/show",
        "projects/show",
        "people/level",
        "code-mode",
        "org/rename",
    ];
    let mut known: Vec<_> = writes.iter().map(|(action, _)| *action).chain(others).collect();
    let mut all = actions();
    known.sort_unstable();
    all.sort_unstable();
    assert_eq!(known, all);
    let heads = install.git(&["ls-remote", "origin"]);
    let answer = async |person: &str, action: &str, body: &Value| {
        let (status, page) = install.act_of(person, action, body.clone()).await;
        let said = page["props"]["message"].as_str().unwrap_or_default();
        (status, json!(said.replace("acme/finance", "finance")))
    };
    let is_archived = (StatusCode::FORBIDDEN, json!(ARCHIVED));
    let no_project = (StatusCode::NOT_FOUND, json!(NO_PROJECT));
    // The answer for a project or a run that does not exist.
    let none = |body: &Value| match &body["run"] {
        Value::Null => no_project.clone(),
        run => (StatusCode::NOT_FOUND, json!(format!("there is no run {run}{NO_RUN}"))),
    };
    for (action, body) in &writes {
        assert_eq!(answer("ana", action, body).await, is_archived, "{action}");
        let of_bruno = answer("bruno", action, body).await;
        if ["project/archive", "project/visibility"].contains(action) {
            // Only an admin can, in each project.
            assert_eq!(of_bruno, answer("bruno", action, &no_address(body)).await, "{action}");
            continue;
        }
        assert_eq!(of_bruno, none(body), "{action}");
        if body["run"].is_i64() {
            continue;
        }
        let (status, why) = answer("bruno", action, &no_address(body)).await;
        let why = why.as_str().unwrap().replace("missing", "finance");
        assert_eq!((status, json!(why)), no_project, "{action}");
    }
    // The run ended, so the two change nothing.
    let ended = json!({ "run": build, "back": "/" });
    for action in ["run/stop", "run/move-to-top"] {
        let done = install.act(action, ended.clone()).await;
        assert_eq!(done, (StatusCode::SEE_OTHER, json!("/")), "{action}");
        assert_eq!(answer("bruno", action, &ended).await.0, StatusCode::NOT_FOUND, "{action}");
    }
    // The sentences of its builds stay. Only an admin gets the project and the run of them.
    let list = json!({ "query": {}, "cursor": null });
    let page = "/acme/projects/finance";
    let of_ana = [
        ("finance".to_owned(), page.to_owned()),
        (format!("Run {build}"), format!("{page}/runs/{build}")),
    ];
    for (code_mode, (name, href)) in [false, true].into_iter().zip(of_ana) {
        for person in ["ana", "bruno"] {
            let turn = json!({ "codeMode": code_mode, "back": "/" });
            assert_eq!(install.act_of(person, "code-mode", turn).await.0, StatusCode::SEE_OTHER);
        }
        let (_, all) = install.act_of("ana", "narration/show", list.clone()).await;
        let from = json!({ "kind": "build", "name": name, "href": href });
        let calls = all["props"]["calls"]["items"].as_array().unwrap();
        assert_eq!((calls.len(), &calls[0]["from"], &calls[1]["from"]), (2, &from, &from));
        let (_, own) = install.act_of("bruno", "narration/show", list.clone()).await;
        let calls = own["props"]["calls"]["items"].as_array().unwrap();
        assert_eq!((calls.len(), &calls[0]["text"]), (1, &json!("A bond pays.")));
        assert_eq!(calls[0]["from"], json!({ "kind": "hidden" }));
        assert!(!own.to_string().contains("finance"), "{own}");
    }
    install.sql("UPDATE people SET code_mode = FALSE").await;
    assert_eq!(install.git(&["ls-remote", "origin"]), heads);
    // `starts` counts the calls of the tools.
    let changed: Vec<_> =
        install.rows().await.into_iter().zip(rows).filter(|(a, b)| a != b).collect();
    assert!(changed.iter().all(|(now, _)| now.0 == "starts"), "{changed:?}");

    // No clone and no push, with a token from before.
    for service in ["git-upload-pack", "git-receive-pack"] {
        let path = format!("/acme/git/finance.git/info/refs?service={service}");
        let bearer = format!("Bearer {token}");
        let answer = {
            let request = Request::builder().uri(&path).header(header::HOST, "app.test");
            let request = request.header(header::AUTHORIZATION, &bearer);
            install.answered(request.body(Body::empty()).unwrap()).await
        };
        assert!(answer.body.contains("the repository acme/finance is archived"), "{answer:?}");
    }
}
