//! Who reads an archived project, and the new work that it refuses (ADR 83): each page, link, file, tool and action, through
//! the router. Ana is the owner, and Bruno is a writer.

use super::strangers::{Answer, Finance, actions};
use super::*;

pub const DRAFT: &str = "ana/more-bonds";
const ARCHIVED: &str = "the project acme/finance is archived";
const NO_PROJECT: &str = "there is no project finance";
const NO_RUN: &str = " in the projects that you can read";
const NO_VIDEO: &str = "is not a link of a video of this app";
/// The link id of no video.
const NO_LINK_ID: &str = "AAAAAAAAAAAAAAAAAAAAAA";
const NO_FRAME: &str = "not found\n";
const NO_CARD: &str = "this card link is not valid or has expired\n";

impl Install {
    /// The answer to a request for `path` with the session of `person`.
    pub async fn sees(&self, person: &str, path: &str) -> Answer {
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
    // The log of a run and the changed lines of a file are no page.
    let run = format!("/acme/projects/finance/runs/{}", finance.run);
    paths.extend([
        format!("{run}/log"),
        format!("{run}/log.txt"),
        "/acme/projects/finance/lines".to_owned(),
    ]);
    let mut before = Vec::new();
    for path in &paths {
        before.push(install.sees("ana", path).await.status);
    }
    assert!(before.iter().filter(|status| **status == StatusCode::OK).count() > 15, "{before:?}");
    let video = &*install.video("finance", "bonds").await;
    assert_eq!(install.sees("bruno", video).await.status, StatusCode::OK);
    install.archive().await;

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
    let (_, props) = install
        .page(&format!("/acme/projects/finance/commits/ana/more-bonds/{}", finance.draft))
        .await;
    assert_eq!(props["commit"]["build"]["retryable"], json!(false));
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

/// A run of an archived project that waits or runs: an admin has each right of the role, and stops it and moves it.
#[tokio::test(flavor = "multi_thread")]
async fn a_run_of_an_archived_project_stops_and_moves() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.archive().await;
    install
        .sql("UPDATE runs SET state = 'queued', queued_at = created_at, ended_at = NULL, report = NULL WHERE id = (SELECT MIN(id) FROM runs);
             UPDATE builds SET site = NULL WHERE task = (SELECT task FROM runs WHERE state = 'queued')")
        .await;
    let runs = "/acme/projects/finance/runs";
    let (_, props) = install.page(runs).await;
    let run = props["queue"]["runs"][0]["run"]["run"].as_i64().unwrap();
    let page = format!("{runs}/{run}");
    for path in [runs, &page] {
        let (_, props) = install.page(path).await;
        assert_eq!(props["bar"]["rights"], json!(aula_cloud_rules::Role::Owner.rights()), "{path}");
    }
    let body = json!({ "run": run, "back": page });
    for (action, state) in [("run/move-to-top", "queued"), ("run/stop", "stopped")] {
        assert_eq!(install.act(action, body.clone()).await, (StatusCode::SEE_OTHER, json!(page)));
        assert_eq!(install.page(&page).await.1["run"]["state"], state, "{action}");
    }
}

/// The keys of the files of a video stop with the right to read the project, not at their end.
#[tokio::test(flavor = "multi_thread")]
async fn a_key_of_a_video_stops_when_the_person_cannot_read_the_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    install.sign_in("bruno").await;
    // Bruno is an admin at first.
    let role = async |role: &str| {
        let body = json!({ "person": "bruno", "role": role });
        assert_eq!(install.act("people/role", body).await.0, StatusCode::SEE_OTHER);
    };
    role("admin").await;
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
    role("writer").await;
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
async fn an_archived_project_refuses_only_new_work() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    install.sign_in("bruno").await;
    install.create("other").await;
    let on_draft = json!({ "address": "acme/finance", "branch": DRAFT });
    let of_project = json!({ "address": "acme/finance" });
    let issues = install.tool("issues", of_project.clone()).await;
    let issue = issues["structuredContent"]["issues"]["items"][0]["id"].clone();
    let comments = install.tool("comments", on_draft.clone()).await;
    let comment = comments["structuredContent"]["comments"]["items"][0]["id"].clone();
    assert!(issue.is_string() && comment.is_string(), "{issues} {comments}");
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
        ("comments", on_draft.clone()),
        ("errors", json!({ "run": build })),
        ("warnings", json!({ "run": build })),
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
        list.find("ARCHIVED: finance (acme/finance), archived by ana@example.com at ").unwrap(),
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
            let card = &read["structuredContent"]["cards"][1];
            assert_eq!(card["draft"]["state"], "open", "{card}");
        }
        if tool == "watch" {
            assert_eq!(read["structuredContent"]["start"]["takes"], json!(null), "{read}");
        }
    }

    // Each tool that writes, and if it is new work. Only an answer with a commit closes a comment.
    let writes = [
        ("remote", of_project.clone(), false),
        ("retry", json!({ "run": build }), false),
        ("export", json!({ "link": links[0] }), false),
        ("fixes", with(json!({ "issues": [issue] })), false),
        ("answer", with(json!({ "comment": comment, "text": "Why?" })), true),
        ("write_comment", with(json!({ "text": "Say it again." })), true),
        ("write_issue", json!({ "link": links[0], "text": "Slow.", "seconds": 3 }), true),
        ("archive", json!({ "address": "acme/finance", "id": issue }), false),
    ];
    let issues_before = install.tool("issues", of_project.clone()).await;
    let comments_before = install.tool("comments", on_draft.clone()).await;
    for (tool, input, is_new_work) in writes {
        let answer = install.tool(tool, input.clone()).await;
        assert_eq!(text_of(&answer).contains(ARCHIVED), is_new_work, "{tool}: {answer}");
        if is_new_work {
            assert_eq!(answer["isError"], true, "{tool}");
        }
        if tool == "remote" {
            assert!(text_of(&answer).contains("git clone "), "{answer}");
            // For an address with no project, it makes one.
            let taken = install.tool_of("bruno", tool, input).await;
            assert_eq!(taken["isError"], true);
            let why = "the address acme/finance is taken: call remote with another address";
            assert_eq!(text_of(&taken), why);
        } else {
            install.no_project_for_bruno(tool, &input).await;
        }
    }
    assert_eq!(install.tool("issues", of_project.clone()).await, issues_before);
    assert_eq!(install.tool("comments", on_draft.clone()).await, comments_before);

    // Each action of a project, and if it is new work.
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
            true,
        ),
        ("project/archive", json!({ "address": "finance" }), true),
        (
            "project/visibility",
            json!({ "address": "finance", "visibility": "public-listed", "back": "/" }),
            true,
        ),
        (
            "copy/make",
            json!({ "address": "finance", "host": "github", "repository": "acme/finance", "back": "/" }),
            true,
        ),
        ("copy/now", json!({ "address": "finance", "host": "github", "back": "/" }), true),
        ("copy/remove", json!({ "address": "finance", "host": "github", "back": "/" }), true),
        (
            "issue/write",
            json!({ "address": "finance", "localId": "bonds", "commit": main, "back": video,
            "chapter": "one", "number": 1, "text": "Slow." }),
            true,
        ),
        (
            "comment/write",
            with(json!({ "commit": draft, "place": null, "text": "Say it again.", "back": "/" })),
            true,
        ),
        ("comment/answer", with(json!({ "comment": comment, "text": "Done.", "back": "/" })), true),
        (
            "comment/change",
            with(json!({ "comment": comment, "text": "Done.", "does": "close", "back": "/" })),
            false,
        ),
        (
            "issue/close",
            json!({ "address": "finance", "issue": issue, "text": "No.", "back": video }),
            false,
        ),
        ("draft/rename", with(json!({ "name": "A", "back": "/" })), false),
        ("draft/publish", with(json!({ "commit": draft, "back": "/" })), false),
        ("draft/close", with(json!({ "commit": draft, "back": "/" })), false),
        ("run/retry", json!({ "run": build }), false),
    ];
    let others = [
        "project/create",
        "run/stop",
        "run/move-to-top",
        "people/role",
        "people/add",
        "people/remove",
        "org/leave",
        "org/rename",
        "org/auto-join",
        "org/transfer",
    ];
    let mut known: Vec<_> = writes.iter().map(|(action, ..)| *action).chain(others).collect();
    let mut all = actions();
    known.sort_unstable();
    all.sort_unstable();
    assert_eq!(known, all);
    let answer = async |person: &str, action: &str, body: &Value| {
        let (status, page) = install.act_of(person, action, body.clone()).await;
        let said = page["props"]["refusal"].to_string();
        (status, said.replace("acme/finance", "finance"))
    };
    let no_project = Refusal::NoProject { address: "finance".to_owned() };
    let no_project = (StatusCode::NOT_FOUND, json!(no_project).to_string());
    // The answer for a project or a run that does not exist.
    let none = |body: &Value| match &body["run"] {
        Value::Null => no_project.clone(),
        run => {
            let why = Refusal::NoRun { run: run.as_i64().unwrap() };
            (StatusCode::NOT_FOUND, json!(why).to_string())
        }
    };
    let archived = json!(Refusal::Archived { project: "acme/finance".to_owned() }).to_string();
    for (action, body, is_new_work) in &writes {
        let (status, page) = install.act(action, body.clone()).await;
        assert_eq!(page.to_string().contains(&archived), *is_new_work, "{action}: {page}");
        if !is_new_work && *action != "run/retry" && *action != "draft/close" {
            assert_eq!(status, StatusCode::SEE_OTHER, "{action}: {page}");
        }
        let of_bruno = answer("bruno", action, body).await;
        if action.starts_with("copy/") || ["project/archive", "project/visibility"].contains(action)
        {
            // Only an admin can, in each project.
            assert_eq!(of_bruno, answer("bruno", action, &no_address(body)).await, "{action}");
            continue;
        }
        assert_eq!(of_bruno, none(body), "{action}");
        if body["run"].is_i64() {
            continue;
        }
        let (status, why) = answer("bruno", action, &no_address(body)).await;
        assert_eq!((status, why.replace("missing", "finance")), no_project, "{action}");
    }
    // The run ended, so the two change nothing.
    let ended = json!({ "run": build, "back": "/" });
    for action in ["run/stop", "run/move-to-top"] {
        let done = install.act(action, ended.clone()).await;
        assert_eq!(done, (StatusCode::SEE_OTHER, json!("/")), "{action}");
        assert_eq!(answer("bruno", action, &ended).await.0, StatusCode::NOT_FOUND, "{action}");
    }
    // The sentences of its builds stay. Only an admin gets the project and the run of them.
    let page = "/acme/projects/finance";
    let of_ana = [
        json!({ "kind": "project", "name": "finance", "href": page }),
        json!({ "kind": "run", "run": build, "href": format!("{page}/runs/{build}") }),
    ];
    for (code_mode, from) in [false, true].into_iter().zip(of_ana) {
        for person in ["ana", "bruno"] {
            install.turns_code_mode(person, code_mode).await;
        }
        let (_, all) = install.page_of("ana", "/acme/narration").await;
        let calls = all["calls"]["items"].as_array().unwrap();
        assert_eq!((calls.len(), &calls[0]["from"], &calls[1]["from"]), (2, &from, &from));
        let (_, own) = install.page_of("bruno", "/acme/narration").await;
        let calls = own["calls"]["items"].as_array().unwrap();
        assert_eq!((calls.len(), &calls[0]["text"]), (1, &json!("A bond pays.")));
        assert_eq!(calls[0]["from"], json!({ "kind": "hidden" }));
        assert!(!own.to_string().contains("finance"), "{own}");
    }
    let versions = install.server.store.versions(&install.id("finance").await).await.unwrap();
    assert_eq!(versions.len(), 2);

    // A clone and no push, with a token from before.
    for service in ["git-upload-pack", "git-receive-pack"] {
        let path = format!("/acme/git/finance.git/info/refs?service={service}");
        let bearer = format!("Bearer {token}");
        let answer = {
            let request = Request::builder().uri(&path).header(header::HOST, "app.test");
            let request = request.header(header::AUTHORIZATION, &bearer);
            install.answered(request.body(Body::empty()).unwrap()).await
        };
        let refused = service == "git-receive-pack";
        assert_eq!(answer.body.contains(ARCHIVED), refused, "{answer:?}");
        assert_eq!(answer.body.contains("ERR"), refused, "{answer:?}");
    }
}
