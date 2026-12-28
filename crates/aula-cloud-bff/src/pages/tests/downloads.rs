//! The MP4 files: the tool `export`, the tab Downloads, the download and the activity. No file is made here: the test of the
//! web app (`packages/web-tests/tests/cloud.spec.ts`) makes one.

use aula_cloud_store::exports;
use aula_cloud_store::runs::RunId;

use super::strangers::Finance;
use super::*;
use crate::grants::{card_url, download_url};

const SEE: StatusCode = StatusCode::SEE_OTHER;
const NO_4K: &str = "aula-cloud does not export 4K. Run `aula export` on your computer. For a cloud voice, it needs a narration URL: only an admin can make one.";
const DOWNLOADS: &str = "/acme/projects/finance/downloads";

fn text(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().unwrap()
}

/// The run of the file in an answer of the tool.
fn run_in(answer: &Value) -> i64 {
    let (_, run) = text(answer).split_once("the file of run ").unwrap();
    run.split(' ').next().unwrap().parse().unwrap()
}

impl Install {
    /// The agent of Ana asks for a file of the published video: its run.
    async fn asks(&self) -> i64 {
        self.asks_for(json!({})).await
    }

    /// The agent of Ana asks for a file of the video Bonds with `options`: its run.
    async fn asks_for(&self, options: Value) -> i64 {
        let mut input = json!({ "address": "acme/finance", "video": "bonds" });
        input.as_object_mut().unwrap().extend(options.as_object().unwrap().clone());
        let asked = self.tool("export", input).await;
        assert_ne!(asked["isError"], true, "{asked}");
        run_in(&asked)
    }

    /// Ends the work on each file as the queue does, and gives the file of the run `run` its bytes.
    async fn makes_file(&self, run: i64) {
        let file = exports::file(RunId::of(run));
        self.server.store.bucket.put(&file, b"the film".to_vec().into()).await.unwrap();
        self.sql(
            "UPDATE runs SET state = 'passed', started_at = '2026-12-27T10:00:00Z', ended_at = '2026-12-27T10:02:05Z' WHERE kind = 'export';
             UPDATE exports SET size = 84000000, expires_at = '2255-01-03T10:00:00Z'",
        )
        .await;
    }

    /// The state of the tool for the file of the run `run`.
    async fn state(&self, run: i64) -> Value {
        self.tool("export", json!({ "address": "acme/finance", "run": run })).await
    }

    /// The rows of the tab.
    async fn files(&self, query: &str) -> Vec<Value> {
        let (component, props) = self.page(&format!("{DOWNLOADS}{query}")).await;
        assert_eq!(component, "Downloads");
        props["downloads"]["items"].as_array().unwrap().clone()
    }

    async fn newest_action(&self) -> Value {
        let (_, props) = self.page("/acme/activity").await;
        props["activity"]["items"][0].clone()
    }
}

impl Finance {
    /// A file that is ready: its run.
    pub async fn film(&self) -> i64 {
        let id = self.install.asks().await;
        self.install.makes_file(id).await;
        id
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_asks_for_a_file_and_a_person_downloads_it() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert_eq!(install.files("").await, Vec::<Value>::new());

    let id = install.asks().await;
    let of = format!("the file of run {id} (\"Bonds\", v1, Nova, 1080p, 60 fps)");
    let call = format!("call export with only the address acme/finance and the run {id}");
    let again = format!("For its state, {call}, after about 30 seconds.");
    let state = install.state(id).await;
    assert_eq!(text(&state), format!("waits: {of} has the place 1 in the queue. {again}"));
    let files = install.files("").await;
    let row = json!({
        "run": id, "video": "bonds", "title": "Bonds", "commit": finance.main, "version": "v1",
        "narrator": "nova", "height": 1080, "fps": 60, "captions": "track",
        "options": "Nova, 1080p, 60 fps", "person": ANA, "platform": "mcp",
        "askedAt": files[0]["askedAt"], "time": files[0]["time"],
        "state": { "kind": "waits", "place": 1 },
    });
    assert_eq!(files, [row]);
    assert_eq!(install.get(&format!("{DOWNLOADS}/{id}")).await.0, StatusCode::NOT_FOUND);
    let asked = install.newest_action().await;
    let request = "asked for the MP4 file of the video Bonds in finance (v1, Nova, 1080p, 60 fps)";
    let href = format!("{DOWNLOADS}?file={id}");
    let shown = json!([asked["text"], asked["href"], asked["person"], asked["platform"]]);
    assert_eq!(shown, json!([request, href, ANA, "mcp"]));

    install
        .sql("UPDATE runs SET state = 'running', started_at = now(), percent = 40 WHERE kind = 'export'")
        .await;
    assert_eq!(text(&install.state(id).await), format!("runs, 40%: {of}. {again}"));
    let runs = json!({ "kind": "runs", "percent": 40 });
    assert_eq!(install.files("").await[0]["state"], runs);

    install.makes_file(id).await;
    let state = install.state(id).await;
    let (ready, link) = text(&state).split_once('\n').unwrap();
    let says = format!(
        "ready, 84 MB: {of}. Give this link to the person in the chat. It downloads the file with no sign-in, and works for 15 minutes. For a new link, {call}: the file is there until 2255-01-03 10:00 UTC."
    );
    assert_eq!(ready, says);
    assert!(link.starts_with("http://app.test/acme/download/"), "{link}");
    let ready = json!({
        "kind": "ready", "size": "84 MB", "until": "2255-01-03T10:00:00.000Z",
        "href": format!("{DOWNLOADS}/{id}"),
    });
    assert_eq!(install.files("").await[0]["state"], ready);
    let made = install.newest_action().await;
    assert_eq!(made["text"], format!("{request}: made in 2 min 5 s, 84 MB"));

    // Another person downloads it.
    install.sign_in("bruno").await;
    let headers = [("cookie", "aula-session=bruno")];
    let film = install.send(&format!("{DOWNLOADS}/{id}"), &headers).await;
    assert_eq!(film.status(), StatusCode::OK);
    assert_eq!(film.headers()["content-type"], "video/mp4");
    assert_eq!(film.headers()["content-disposition"], "attachment; filename=\"bonds.mp4\"");
    assert_eq!(&to_bytes(film.into_body(), usize::MAX).await.unwrap()[..], b"the film");
    let downloaded = install.newest_action().await;
    let shown = json!([downloaded["text"], downloaded["person"], downloaded["platform"]]);
    let download =
        "downloaded the MP4 file of the video Bonds in finance (v1, Nova, 1080p, 60 fps): 84 MB";
    assert_eq!(shown, json!([download, BRUNO, "web"]));

    // A file that the bucket does not have, and a file after its last day.
    let expired = async || {
        let state = install.state(id).await;
        let why =
            format!("expired: {of} is not there any more. For a new file, call retry with {id}.");
        assert_eq!((&state["isError"], text(&state)), (&json!(true), &*why));
        assert_eq!(install.files("").await[0]["state"], json!({ "kind": "expired" }));
        let (status, page) = install.get(&format!("{DOWNLOADS}/{id}")).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(String::from_utf8(page).unwrap().contains("this file is expired"));
    };
    install.sql("UPDATE exports SET expires_at = now() - interval '1 second'").await;
    expired().await;
    // An equal request then makes a new file.
    let other = install.asks().await;
    assert_ne!(other, id);
    install.sql("UPDATE runs SET state = 'passed', ended_at = now() WHERE kind = 'export'; UPDATE exports SET size = 1, expires_at = '2255-01-01'").await;
    assert_eq!(install.files(&format!("?file={other}")).await[0]["state"]["kind"], "expired");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_link_of_the_agent_downloads_the_file_with_no_sign_in() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let id = finance.film().await;
    install.sql("UPDATE exports SET size = 8").await;
    let link = async || {
        let state = install.state(id).await;
        let link = text(&state).lines().last().unwrap().to_owned();
        link.strip_prefix("http://app.test").unwrap().to_owned()
    };
    // The status, the bytes and the headers of the answer to a request with no cookie.
    let get = async |path: &str, headers: &[(&str, &str)]| {
        let answer = install.send(path, headers).await;
        let (status, given) = (answer.status(), answer.headers().clone());
        let bytes = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8(bytes.into()).unwrap(), given)
    };
    let path = link().await;
    let last = install.newest_action().await;
    let (status, bytes, headers) = get(&path, &[]).await;
    assert_eq!((status, &*bytes), (StatusCode::OK, "the film"));
    assert_eq!(headers["content-type"], "video/mp4");
    assert_eq!(headers["content-disposition"], "attachment; filename=\"bonds.mp4\"");
    assert_eq!(headers["content-length"], "8");
    assert_eq!(headers["cache-control"], "private, no-store");
    let (status, bytes, headers) = get(&path, &[("range", "bytes=4-")]).await;
    assert_eq!((status, &*bytes), (StatusCode::PARTIAL_CONTENT, "film"));
    assert_eq!(headers["content-range"], "bytes 4-7/8");
    // The server does not know who has the link.
    assert_eq!(install.newest_action().await, last);

    // A changed token, a part of it, the token of a card, and the token of a file in the path of a card.
    let not_valid = "This link is not valid. Ask for a new one in the chat.\n";
    let token = path.strip_prefix("/acme/download/").unwrap();
    let card =
        card_url(&install.server, &install.server.member_of(1).await, &finance.site, "bonds/")
            .unwrap();
    let card = card.split('/').nth(5).unwrap();
    let (claims, signature) = token.split_once('.').unwrap();
    let (of_card, _) = card.split_once('.').unwrap();
    for wrong in [
        claims.to_owned(),
        format!("{claims}."),
        format!("{of_card}.{signature}"),
        format!("{}.{signature}", claims.to_lowercase()),
        card.to_owned(),
    ] {
        let (status, bytes, _) = get(&format!("/acme/download/{wrong}"), &[]).await;
        assert_eq!((status, &*bytes), (StatusCode::NOT_FOUND, not_valid), "{wrong}");
    }
    let in_card = get(&format!("/acme/card/{token}/s/{}/bonds/a", finance.site), &[]).await;
    assert_eq!(in_card.0, StatusCode::FORBIDDEN);

    // A link after its end, and the link of a file that is expired.
    let ended = "This link is no longer valid. Ask for a new one in the chat.\n";
    let late = download_url(
        &install.server,
        &*install.project("finance").await,
        RunId::of(id),
        Utc::now(),
    )
    .unwrap();
    let (status, bytes, _) = get(late.strip_prefix("http://app.test").unwrap(), &[]).await;
    assert_eq!((status, &*bytes), (StatusCode::GONE, ended));
    // The new link is of the same file.
    assert_eq!(get(&link().await, &[]).await.0, StatusCode::OK);
    assert_eq!(install.files("").await.len(), 1);
    install.sql("UPDATE exports SET expires_at = now()").await;
    let (status, bytes, _) = get(&path, &[]).await;
    assert_eq!((status, &*bytes), (StatusCode::GONE, ended));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_is_wrong_makes_no_file() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert!(install.create("empty").await);
    let main = &finance.main;
    let with = |more: Value| {
        let mut input = json!({ "address": "acme/finance", "video": "bonds" });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        input
    };
    let gives_one =
        "export refused: give video for a file, or run for the state of a file, one of the two";
    let refused = [
        (with(json!({ "height": 1440 })), NO_4K.to_owned()),
        (with(json!({ "height": 2160 })), NO_4K.to_owned()),
        (with(json!({ "height": "4K" })), NO_4K.to_owned()),
        (
            with(json!({ "height": 480 })),
            "export refused: height is 720 or 1080, not 480".to_owned(),
        ),
        (with(json!({ "fps": 24 })), "export refused: fps is 30 or 60, not 24".to_owned()),
        (with(json!({ "run": 7000 })), gives_one.to_owned()),
        (json!({ "address": "acme/finance" }), gives_one.to_owned()),
        (
            json!({ "address": "acme/finance", "run": 7000 }),
            "export refused: run 7000 makes no file of acme/finance".to_owned(),
        ),
        (
            with(json!({ "video": "none" })),
            format!("export refused: acme/finance@{main} has no video none. Its videos: bonds, loans"),
        ),
        (
            with(json!({ "narrator": "aula/george" })),
            "export refused: the video bonds has no audio of the voice aula/george. Its voices: nova, dora. To add one, change theme.narration.prebuiltVoices and push".to_owned(),
        ),
        (
            with(json!({ "commit": "0".repeat(40) })),
            format!("export refused: acme/finance@{} has no build that passed: call list, and export it when it shows links", "0".repeat(40)),
        ),
        (
            with(json!({ "address": "acme/empty" })),
            "export refused: acme/empty has no published version: give the commit of a draft, as list gives it".to_owned(),
        ),
    ];
    for (input, why) in refused {
        let answer = install.tool("export", input.clone()).await;
        assert_eq!((&answer["isError"], text(&answer)), (&json!(true), &*why), "{input}");
    }
    assert_eq!(install.files("").await, Vec::<Value>::new());

    // Each option, of a draft.
    let options = json!({
        "commit": finance.draft, "narrator": "dora", "height": "720p", "fps": 30, "captions": "picture",
    });
    let asked = install.tool("export", with(options)).await;
    let of = "(\"Bonds\", second, Dora, 720p, 30 fps, captions in the picture)";
    assert!(text(&asked).contains(of), "{asked}");
    let first = run_in(&asked);
    let second = install.asks().await;
    let ids = |files: Vec<Value>| -> Vec<_> {
        files.iter().map(|file| file["run"].as_i64().unwrap()).collect()
    };
    assert_eq!(ids(install.files("").await), [second, first]);
    assert_eq!(ids(install.files("?video=bonds").await), [second, first]);
    assert_eq!(ids(install.files("?video=loans").await), Vec::<i64>::new());
    assert_eq!(ids(install.files(&format!("?file={first}")).await), [first]);
    // The project of a file is a part of its link.
    let (_, props) = install.page("/acme/projects/empty/downloads").await;
    assert_eq!(props["downloads"]["items"], json!([]));
    let of_other = install.get(&format!("/acme/projects/empty/downloads/{first}")).await;
    assert_eq!(of_other.0, StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn equal_requests_have_one_file() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let runs = async || -> i64 {
        let count = "SELECT COUNT(*) FROM runs WHERE kind = 'export'";
        sqlx::query_scalar(count).fetch_one(&install.server.store.database).await.unwrap()
    };
    // The draft has the same video as the published version.
    let play = install.plays_with("bonds", &json!({}), &json!({})).await;
    for commit in [&finance.main, &finance.draft] {
        let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
        install.edits_site(commit, edit).await;
    }
    let of_draft = || json!({ "commit": finance.draft });

    // At the same time, then while the work waits, runs, and when the file is there.
    let (id, other) = tokio::join!(install.asks(), install.asks_for(of_draft()));
    assert_eq!(id, other);
    assert_eq!(install.asks().await, id);
    install
        .sql("UPDATE runs SET state = 'running', started_at = now() WHERE kind = 'export'")
        .await;
    assert_eq!(install.asks().await, id);
    install.makes_file(id).await;
    assert_eq!(install.asks_for(of_draft()).await, id);
    assert_eq!(runs().await, 1);
    // The activity shows the five requests as one row, because they are the same action.
    let asked = install.newest_action().await;
    let text = asked["text"].as_str().unwrap();
    assert!(text.starts_with("asked for the MP4 file of the video Bonds"), "{text}");
    assert_eq!(asked["times"], 5);

    // Each option, another video and another version of aula make another file.
    let mut ids = vec![id];
    for other in [
        json!({ "narrator": "dora" }),
        json!({ "height": 720 }),
        json!({ "fps": 30 }),
        json!({ "captions": "off" }),
        json!({ "video": "loans" }),
    ] {
        ids.push(install.asks_for(other).await);
    }
    let play = install.plays_with("bonds", &json!({ "nova": {} }), &json!({})).await;
    let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
    install.edits_site(&finance.draft, edit).await;
    ids.push(install.asks_for(of_draft()).await);
    install.edits_site(&finance.draft, |site| site.aula = "1.8.0".to_owned()).await;
    ids.push(install.asks_for(of_draft()).await);
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 8);
    assert_eq!(runs().await, 8);

    // A file that is stopped does not answer an equal request.
    let small = install.asks_for(json!({ "height": 720 })).await;
    let body = json!({ "run": small, "back": DOWNLOADS });
    assert_eq!(install.act("run/stop", body).await.0, SEE);
    let again = install.asks_for(json!({ "height": 720 })).await;
    assert_ne!(again, small);
    assert_eq!(install.asks_for(json!({ "height": 720 })).await, again);
    assert_eq!(runs().await, 9);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_files_are_runs_of_the_queue() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let first = install.asks().await;
    let second = install.asks_for(json!({ "fps": 30 })).await;
    let body = |run: i64| json!({ "run": run, "back": DOWNLOADS });
    let states = async || -> Vec<Value> {
        install.files("").await.iter().map(|file| file["state"].clone()).collect()
    };
    let waits = |place: i64| json!({ "kind": "waits", "place": place });
    assert_eq!(states().await, [waits(2), waits(1)]);
    let moved = install.act("run/move-to-top", body(second)).await;
    assert_eq!(moved, (SEE, json!(DOWNLOADS)));
    assert_eq!(states().await, [waits(1), waits(2)]);
    assert_eq!(install.act("run/stop", body(second)).await, (SEE, json!(DOWNLOADS)));
    let stopped = json!({ "kind": "failed", "error": format!("stopped by {ANA}") });
    assert_eq!(states().await, [stopped.clone(), waits(1)]);
    let failed = install.state(second).await;
    assert_eq!(failed["isError"], true);
    let says = format!(": stopped by {ANA}. To do it again, call retry with {second}.");
    assert!(text(&failed).contains(&says), "{failed}");

    // The agent stops the other file. A second stop changes nothing.
    let third = install.asks_for(json!({ "captions": "off" })).await;
    let title = "MP4 file of Bonds, v1, Nova, 1080p, 60 fps, no captions";
    let stop = |run: i64| install.tool("stop", json!({ "run": run }));
    let says = format!("stopped: run {third} ({title}). To do it again, call retry with {third}.");
    assert_eq!(text(&stop(third).await), says);
    assert_eq!(states().await, [stopped.clone(), stopped.clone(), waits(1)]);
    let again = format!("run {third} ended before: stopped by {ANA}. Nothing changed.");
    assert_eq!(text(&stop(third).await), again);
    let none = stop(7000).await;
    let says = (&none["isError"], text(&none));
    assert_eq!(says, (&json!(true), "there is no run 7000 in the projects that you can read"));

    // Retry of the agent makes a new run. The one that waits is not retried.
    let retry = |run: i64| install.tool("retry", json!({ "run": run }));
    let retried = retry(third).await;
    let (_, new) = text(&retried).split_once("run ").unwrap();
    let new: i64 = new.split(' ').next().unwrap().parse().unwrap();
    let says = format!("run {new} does the work of run {third} again ({title}). For its state,");
    assert!(new > third && text(&retried).starts_with(&says), "{retried}");
    let why = format!("retry refused: run {new} is not ended: retry it when it ends");
    assert_eq!(text(&retry(new).await), why);
    let why = format!("retry refused: run {new} does the work of run {third} again");
    assert_eq!(text(&retry(third).await), why);
    stop(new).await;

    // A server stopped in the middle of the work: a new run makes the same file. A file of its video is not in the bucket.
    install
        .sql("UPDATE runs SET state = 'running', started_at = now(), percent = 40 WHERE kind = 'export' AND state = 'queued'")
        .await;
    let gone = json!({ "gone.wav": { "size": 1, "type": "audio/wav" } });
    let play = install.plays_with("bonds", &json!({}), &gone).await;
    let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
    install.edits_site(&finance.main, edit).await;
    let queue = aula_cloud_git_build::queue::start(&install.git_build).await;
    crate::builds::tests::support::until(
        std::time::Duration::from_secs(10),
        "the end of the work",
        async || {
            let running = "SELECT COUNT(*) FROM runs WHERE state IN ('queued', 'running')";
            let running: i64 = sqlx::query_scalar(running)
                .fetch_one(&install.server.store.database)
                .await
                .unwrap();
            running == 0
        },
    )
    .await;
    queue.abort();
    let runs = "SELECT state FROM runs WHERE kind = 'export' ORDER BY created_at, queued_at";
    let runs: Vec<String> =
        sqlx::query_scalar(runs).fetch_all(&install.server.store.database).await.unwrap();
    assert_eq!(runs, ["stopped", "stopped", "stopped", "stopped", "stopped"]);
    let of_first = install.files(&format!("?file={first}")).await;
    let again = "the run stopped before it ended: the server stopped, or it lost the run. Its work starts again by itself, in a new run.";
    assert_eq!(of_first[0]["state"], json!({ "kind": "failed", "error": again }));
    // The list has only the new one.
    let files = install.files("").await;
    assert!(files.iter().all(|file| file["run"] != first));
    let error = "the work stopped: the bucket has no file gone.wav";
    assert_eq!(files[0]["state"], json!({ "kind": "failed", "error": error }));
}
