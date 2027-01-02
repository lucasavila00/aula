//! The MP4 files: the tools `export` and `download`, the tab Downloads, the download and the activity. No file is made here: the test of the
//! web app (`packages/web-tests/tests/cloud.spec.ts`) makes one.

use aula_cloud_store::downloads;
use aula_cloud_store::tasks::TaskId;

use super::strangers::Finance;
use super::*;
use crate::grants::{card_url, download_url};

/// The options that a download has with no choice of the person.
fn options() -> Value {
    json!({ "voice": "Nova", "height": 1080, "fps": 60, "captions": "track" })
}

const SEE: StatusCode = StatusCode::SEE_OTHER;
const DOWNLOADS: &str = "/acme/projects/finance/downloads";

fn text(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().unwrap()
}

/// A download, and a run that makes it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Film {
    pub id: i64,
    pub run: i64,
}

impl Film {
    /// The two numbers in an answer of `export` or `retry`.
    fn of(answer: &Value) -> Self {
        let number = |before: &str| {
            let (_, number) = text(answer).split_once(before).unwrap();
            number.split([' ', '.']).next().unwrap().parse().unwrap()
        };
        Self { id: number("download "), run: number("), run ") }
    }
}

impl Install {
    /// The agent of Ana asks for a file of the published video.
    async fn asks(&self) -> Film {
        self.asks_for(json!({})).await
    }

    /// The link of the published video `video` of `finance`.
    pub async fn link_of(&self, video: &str) -> String {
        format!("http://app.test{}", self.video("finance", video).await)
    }

    /// The agent of Ana asks for a file of the published video Bonds with `options`.
    pub async fn asks_for(&self, options: Value) -> Film {
        let mut input = json!({ "link": self.link_of("bonds").await });
        input.as_object_mut().unwrap().extend(options.as_object().unwrap().clone());
        let asked = self.tool("export", input).await;
        assert_ne!(asked["isError"], true, "{asked}");
        Film::of(&asked)
    }

    /// Ends the work on each file as the queue does, and gives the file of the download `id` its bytes.
    async fn makes_file(&self, id: i64) {
        let file = downloads::file(TaskId::of(id));
        self.server.store.bucket.put(&file, b"the film".to_vec().into()).await.unwrap();
        self.all_pass().await;
    }

    /// Ends the work on each file as the queue does.
    pub async fn all_pass(&self) {
        self.sql(
            "UPDATE runs SET state = 'passed', started_at = '2026-12-27T10:00:00Z', ended_at = '2026-12-27T10:02:05Z'
             WHERE task IN (SELECT task FROM downloads);
             UPDATE downloads SET size = 84000000, expires_at = '2255-01-03T10:00:00Z'",
        )
        .await;
    }

    /// The answer of the tool `name` about the number `run`.
    async fn about(&self, name: &str, run: i64) -> Value {
        self.tool(name, json!({ "run": run })).await
    }

    /// The answer of the tool `download`.
    async fn link(&self, id: i64) -> Value {
        self.tool("download", json!({ "id": id })).await
    }

    /// The rows of the tab.
    async fn files(&self, query: &str) -> Vec<Value> {
        let (component, props) = self.page(&format!("{DOWNLOADS}{query}")).await;
        assert_eq!(component, "Downloads");
        props["downloads"]["items"].as_array().unwrap().clone()
    }

    async fn newest_action(&self) -> Value {
        let props = self.activity_of("ana", "all").await;
        props["activity"]["items"][0].clone()
    }
}

impl Finance {
    /// A file that is ready.
    pub async fn film(&self) -> Film {
        let film = self.install.asks().await;
        self.install.makes_file(film.id).await;
        film
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_asks_for_a_file_and_a_person_downloads_it() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert_eq!(install.files("").await, Vec::<Value>::new());

    let Film { id, run } = install.asks().await;
    let of = "MP4 of Bonds, v1, Nova, 1080p, 60 fps";
    let state = async || text(&install.about("run", run).await).to_owned();
    let says = format!(
        "run {run} of download {id} ({of}) in acme/finance: queued, place 1 in the queue. {ANA} asked for it.\nThe log, "
    );
    assert!(state().await.starts_with(&says), "{}", state().await);
    let waits = install.link(id).await;
    let call = "Call download again after 15 seconds.";
    let says = format!("download {id} is not ready: run {run} is queued. {call}");
    assert_eq!((&waits["isError"], text(&waits)), (&json!(false), &*says));
    let files = install.files("").await;
    let row = json!({
        "id": id, "run": run, "title": "Bonds",
        "link": "http://app.test/acme/projects/finance/history/1/videos/bonds",
        "version": "v1", "options": options(), "person": ANA, "platform": "mcp",
        "askedAt": files[0]["askedAt"],
        "state": { "kind": "run", "state": "queued", "place": 1, "percent": null },
    });
    assert_eq!(files, [row]);
    assert_eq!(install.get(&format!("{DOWNLOADS}/{id}")).await.0, StatusCode::NOT_FOUND);
    let asked = install.newest_action().await;
    let file = "Bonds, v1, Nova, 1080, 60, track";
    let request = format!("downloadRequested: {file}, finance");
    let href = format!("{DOWNLOADS}?download={id}");
    let shown = json!([action_of(&asked), asked["href"], asked["person"], asked["platform"]]);
    assert_eq!(shown, json!([request, href, ANA, "mcp"]));

    install.sql("UPDATE runs SET state = 'running', started_at = now(), step = 'mp4', percent = 40 WHERE state = 'queued'").await;
    let says =
        format!("run {run} of download {id} ({of}) in acme/finance: running at mp4, 40%, 0 s. ");
    assert!(state().await.starts_with(&says), "{}", state().await);
    let says = format!("download {id} is not ready: run {run} is running, 40%. {call}");
    assert_eq!(text(&install.link(id).await), says);
    let runs = json!({ "kind": "run", "state": "running", "place": null, "percent": 40 });
    assert_eq!(install.files("").await[0]["state"], runs);

    install.makes_file(id).await;
    // A run that passed names the tool that gives its result.
    let of_draft = install.run("finance", &finance.draft).await;
    for (run, call) in [
        (run, format!("For the link, call download with {id}.")),
        (finance.run, "For the videos or the errors, call project with acme/finance.".to_owned()),
        (
            of_draft,
            "For the videos or the errors, call draft with acme/finance and ana/more-bonds."
                .to_owned(),
        ),
    ] {
        let said = install.about("run", run).await;
        assert!(text(&said).contains(&format!("\n{call}\nThe log, ")), "{said}");
    }
    let refused = install.about("retry", run).await;
    let says = format!("retry refused: download {id} has its file: call download with {id}");
    assert_eq!((&refused["isError"], text(&refused)), (&json!(true), &*says));
    let given = install.link(id).await;
    let (ready, link) = text(&given).split_once('\n').unwrap();
    let says = format!(
        "download {id} (\"Bonds\", v1, Nova, 1080p, 60 fps), 84 MB. Give this link to the person in the chat. It downloads the file with no sign-in, and works for 15 min 0 s. For a new link, call download again: the file is there until 2255-01-03 10:00 UTC."
    );
    assert_eq!(ready, says);
    assert!(link.starts_with("http://app.test/acme/download/"), "{link}");
    let ready = json!({
        "kind": "ready", "size": { "amount": 84.0, "decimals": 0, "unit": "MB" }, "until": "2255-01-03T10:00:00.000Z",
        "href": format!("{DOWNLOADS}/{id}"),
    });
    assert_eq!(install.files("").await[0]["state"], ready);
    let made = install.newest_action().await;
    assert_eq!(action_of(&made), request);
    let outcome = json!({ "kind": "made", "milliseconds": 125_000, "size": { "amount": 84.0, "decimals": 0, "unit": "MB" } });
    assert_eq!((&made["outcome"], &asked["outcome"]), (&outcome, &json!(null)));

    // Another person downloads it.
    install.sign_in("bruno").await;
    let headers = [("cookie", "aula-session=bruno")];
    let film = install.send(&format!("{DOWNLOADS}/{id}"), &headers).await;
    assert_eq!(film.status(), StatusCode::OK);
    assert_eq!(film.headers()["content-type"], "video/mp4");
    assert_eq!(film.headers()["content-disposition"], "attachment; filename=\"bonds.mp4\"");
    assert_eq!(&to_bytes(film.into_body(), usize::MAX).await.unwrap()[..], b"the film");
    let downloaded = install.newest_action().await;
    let shown = json!([action_of(&downloaded), downloaded["person"], downloaded["platform"]]);
    let download = format!("fileDownloaded: {file}, finance");
    assert_eq!(shown, json!([download, BRUNO, "web"]));
    assert_eq!(downloaded["fileSize"], json!({ "amount": 84.0, "decimals": 0, "unit": "MB" }));

    // A file after its last day.
    install.sql("UPDATE downloads SET expires_at = now() - interval '1 second'").await;
    let expired = install.link(id).await;
    let why = format!("download {id} expired. Call retry with {run}.");
    assert_eq!((&expired["isError"], text(&expired)), (&json!(true), &*why));
    assert_eq!(install.files("").await[0]["state"], json!({ "kind": "expired" }));
    let (status, page) = install.get(&format!("{DOWNLOADS}/{id}")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(String::from_utf8(page).unwrap().contains("this file is expired"));
    // An equal request then starts a new run of the same download.
    let again = install.asks().await;
    assert!(again.id == id && again.run > run, "{again:?}");
    let says = format!("download {id} is not ready: run {} is queued. ", again.run);
    assert!(text(&install.link(id).await).starts_with(&says));
    // A file that the bucket does not have.
    let other = install.asks_for(json!({ "fps": 30 })).await;
    install.all_pass().await;
    let files = install.files(&format!("?download={}", other.id)).await;
    assert_eq!(files[0]["state"]["kind"], "expired");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_link_of_the_agent_downloads_the_file_with_no_sign_in() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let Film { id, .. } = finance.film().await;
    install.sql("UPDATE downloads SET size = 8").await;
    let link = async || {
        let given = install.link(id).await;
        let link = text(&given).lines().last().unwrap().to_owned();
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
    let not_valid = "This link is not valid. Ask for a new one in the chat.";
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
    let ended = "This link is no longer valid. Ask for a new one in the chat.";
    let late = download_url(
        &install.server,
        &install.project("finance").await,
        TaskId::of(id),
        Utc::now(),
    )
    .unwrap();
    let (status, bytes, _) = get(late.strip_prefix("http://app.test").unwrap(), &[]).await;
    assert_eq!((status, &*bytes), (StatusCode::GONE, ended));
    // The new link is of the same file.
    assert_eq!(get(&link().await, &[]).await.0, StatusCode::OK);
    assert_eq!(install.files("").await.len(), 1);
    install.sql("UPDATE downloads SET expires_at = now()").await;
    let (status, bytes, _) = get(&path, &[]).await;
    assert_eq!((status, &*bytes), (StatusCode::GONE, ended));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_is_wrong_makes_no_file() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert!(install.create("empty").await);
    let link = install.link_of("bonds").await;
    let of_draft = |video: &str| {
        format!("http://app.test/acme/projects/finance/revisions/1/videos/{video}/ana/more-bonds")
    };
    let with = |more: Value| {
        let mut input = json!({ "link": link });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        input
    };
    let refused = [
        (
            with(json!({ "height": 2160 })),
            "export refused: height is 720 or 1080, not 2160. For a larger picture, run aula export on your computer".to_owned(),
        ),
        (with(json!({ "fps": 24 })), "export refused: fps is 30 or 60, not 24".to_owned()),
        (
            with(json!({ "link": of_draft("none") })),
            format!("export refused: {} is no video: its build has no video none", of_draft("none")),
        ),
        (
            with(json!({ "narrator": "aula/george" })),
            "export refused: the video \"Bonds\" has no audio of the voice aula/george. Its voices: nova, dora. To add one, change theme.narration.prebuiltVoices and push".to_owned(),
        ),
        (
            with(json!({ "narator": "dora" })),
            "Input validation error: unknown field `narator`, expected one of `link`, `narrator`, `height`, `fps`, `captions`".to_owned(),
        ),
        (
            with(json!({ "link": "http://app.test/acme/v/bonds" })),
            "export refused: http://app.test/acme/v/bonds is not a link of a video of this app".to_owned(),
        ),
    ];
    for (input, why) in refused {
        let answer = install.tool("export", input.clone()).await;
        assert_eq!((&answer["isError"], text(&answer)), (&json!(true), &*why), "{input}");
    }
    // The schema takes only a number.
    let answer = install.answer_of("ana", "export", with(json!({ "height": "4K" }))).await;
    assert!(answer.to_string().contains("invalid type: string \\\"4K\\\""), "{answer}");
    let none = install.link(7000).await;
    let says = "there is no download 7000 in the projects that you can read";
    assert_eq!((&none["isError"], text(&none)), (&json!(true), says));
    // The number of a build is no download.
    let build = "SELECT task FROM builds LIMIT 1";
    let build: i64 =
        sqlx::query_scalar(build).fetch_one(&install.server.store.database).await.unwrap();
    assert_eq!(install.link(build).await["isError"], true);
    assert_eq!(install.files("").await, Vec::<Value>::new());

    // Each option, of a draft.
    let options = json!({
        "link": of_draft("bonds"), "narrator": "dora", "height": 720, "fps": 30, "captions": "picture",
    });
    let asked = install.tool("export", with(options)).await;
    let of = "(MP4 of Bonds, second, Dora, 720p, 30 fps, captions in the picture)";
    assert!(text(&asked).contains(of), "{asked}");
    let first = Film::of(&asked).id;
    let second = install.asks().await.id;
    let ids = |files: Vec<Value>| -> Vec<_> {
        files.iter().map(|file| file["id"].as_i64().unwrap()).collect()
    };
    assert_eq!(ids(install.files("").await), [second, first]);
    assert_eq!(ids(install.files(&format!("?download={first}")).await), [first]);
    // The project of a file is a part of its link.
    let (_, props) = install.page("/acme/projects/empty/downloads").await;
    assert_eq!(props["downloads"]["items"], json!([]));
    let of_other = install.get(&format!("/acme/projects/empty/downloads/{first}")).await;
    assert_eq!(of_other.0, StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn equal_requests_have_one_download() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let runs = async || -> i64 {
        let count = "SELECT COUNT(*) FROM runs WHERE task IN (SELECT task FROM downloads)";
        sqlx::query_scalar(count).fetch_one(&install.server.store.database).await.unwrap()
    };
    // The draft has the same video as the published version.
    let play = install.plays_with("bonds", &json!({}), &json!({})).await;
    for commit in [&finance.main, &finance.draft] {
        let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
        install.edits_site(commit, edit).await;
    }
    let of_draft = || json!({ "link": "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds" });

    // At the same time, then while the work waits, runs, and when the file is there.
    let (id, other) = tokio::join!(install.asks(), install.asks_for(of_draft()));
    assert_eq!(id, other);
    assert_eq!(install.asks().await, id);
    install
        .sql("UPDATE runs SET state = 'running', started_at = now() WHERE state = 'queued'")
        .await;
    assert_eq!(install.asks().await, id);
    install.makes_file(id.id).await;
    assert_eq!(install.asks_for(of_draft()).await, id);
    assert_eq!(runs().await, 1);
    // The activity shows the five requests as one row, because they are the same action.
    let asked = install.newest_action().await;
    let text = action_of(&asked);
    assert!(text.starts_with("downloadRequested: Bonds, "), "{text}");
    assert_eq!(asked["times"], 5);

    // Each option, another video and another version of aula make another download.
    let mut ids = vec![id.id];
    for other in [
        json!({ "narrator": "dora" }),
        json!({ "height": 720 }),
        json!({ "fps": 30 }),
        json!({ "captions": "off" }),
        json!({ "link": install.link_of("loans").await }),
    ] {
        ids.push(install.asks_for(other).await.id);
    }
    let play = install.plays_with("bonds", &json!({ "nova": {} }), &json!({})).await;
    let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
    install.edits_site(&finance.draft, edit).await;
    ids.push(install.asks_for(of_draft()).await.id);
    install.edits_site(&finance.draft, |site| site.aula = "1.8.0".to_owned()).await;
    ids.push(install.asks_for(of_draft()).await.id);
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), 8);
    assert_eq!(runs().await, 8);

    // A stopped run does not answer an equal request: a new run of the same download starts.
    let small = install.asks_for(json!({ "height": 720 })).await;
    let body = json!({ "run": small.run, "back": DOWNLOADS });
    assert_eq!(install.act("run/stop", body).await.0, SEE);
    let again = install.asks_for(json!({ "height": 720 })).await;
    assert!(again.id == small.id && again.run > small.run, "{again:?}");
    assert_eq!(install.asks_for(json!({ "height": 720 })).await, again);
    assert_eq!(runs().await, 9);
}

/// Stop, Retry and the limits are the same for each run: `builds/tests/queue.rs` tests them.
#[tokio::test(flavor = "multi_thread")]
async fn the_page_moves_and_stops_the_run_of_a_download() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let first = install.asks().await;
    let second = install.asks_for(json!({ "fps": 30 })).await;
    let body = |run: i64| json!({ "run": run, "back": DOWNLOADS });
    let states = async || -> Vec<Value> {
        install.files("").await.iter().map(|file| file["state"].clone()).collect()
    };
    let waits =
        |place: i64| json!({ "kind": "run", "state": "queued", "place": place, "percent": null });
    assert_eq!(states().await, [waits(2), waits(1)]);
    let moved = install.act("run/move-to-top", body(second.run)).await;
    assert_eq!(moved, (SEE, json!(DOWNLOADS)));
    assert_eq!(states().await, [waits(1), waits(2)]);
    assert_eq!(install.act("run/stop", body(second.run)).await, (SEE, json!(DOWNLOADS)));
    let stopped = json!({ "kind": "run", "state": "stopped", "place": null, "percent": null });
    assert_eq!(states().await, [stopped, waits(1)]);
    let Film { id, run } = second;
    let link = install.link(id).await;
    let says = format!(
        "download {id} has no file: run {run} stopped: stopped by {ANA}. Call retry with {run}."
    );
    assert_eq!((&link["isError"], text(&link)), (&json!(true), &*says));
    let none = install.about("stop", 7000).await;
    let says = (&none["isError"], text(&none));
    assert_eq!(says, (&json!(true), "there is no run 7000 in the projects that you can read"));

    // A file of the video is not in the bucket.
    let gone = json!({ "gone.wav": { "size": 1, "type": "audio/wav" } });
    let play = install.plays_with("bonds", &json!({}), &gone).await;
    let edit = |site: &mut SiteFile| site.videos[0].play.clone_from(&play);
    install.edits_site(&finance.main, edit).await;
    let queue = aula_cloud_git_build::queue::start(
        &install.git_build,
        aula_cloud_git_build::test_support::ROUND,
    );
    aula_cloud_git_build::test_support::until(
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
    let files = install.files(&format!("?download={}", first.id)).await;
    let error = "the work stopped: the bucket has no file gone.wav";
    let stopped = json!({ "kind": "run", "state": "stopped", "place": null, "percent": null });
    assert_eq!(files[0]["state"], stopped);
    let page = format!("/acme/projects/finance/runs/{}", first.run);
    assert_eq!(
        install.page(&page).await.1["run"]["why"],
        json!({ "kind": "failed", "error": error })
    );
}

/// The lists have a build and a download in one form, and the page of a run is the same for the two. Retry opens the new run.
#[tokio::test(flavor = "multi_thread")]
async fn the_lists_have_the_runs_of_builds_and_of_downloads() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let file = install.asks().await;
    let page = |run: i64| format!("/acme/projects/finance/runs/{run}");
    let shown =
        |row: &Value| json!([row["run"], row["makes"], row["id"], row["href"], row["state"]]);
    let href = format!("{DOWNLOADS}?download={}", file.id);
    let film = |run: i64, state: &str| {
        let makes =
            json!({ "kind": "download", "title": "Bonds", "version": "v1", "options": options() });
        json!([run, makes, file.id, href, state])
    };
    let source = "SELECT source FROM versions";
    let source: String =
        sqlx::query_scalar(source).fetch_one(&install.server.store.database).await.unwrap();
    for list in ["/acme/runs", "/acme/projects/finance/runs"] {
        let (_, props) = install.page(list).await;
        assert_eq!(props["queue"]["runs"].as_array().unwrap().len(), 1, "{list}");
        assert_eq!(shown(&props["queue"]["runs"][0]["run"]), film(file.run, "queued"), "{list}");
        let row = &props["runs"]["items"][1];
        let href = format!("/acme/projects/finance/commits/ana/bonds/{source}");
        assert_eq!(
            (&row["makes"]["kind"], &row["href"]),
            (&json!("build"), &json!(href)),
            "{list}"
        );
        assert_eq!(row["run"], finance.run, "{list}");
    }

    let (component, props) = install.page(&page(file.run)).await;
    assert_eq!((component.as_str(), shown(&props["run"])), ("Run", film(file.run, "queued")));
    assert_eq!((&props["commit"], &props["retryable"]), (&json!(source), &json!(false)));
    let retry = json!({ "run": file.run });
    assert_eq!(install.act("run/retry", retry.clone()).await.0, StatusCode::CONFLICT);
    let stop = json!({ "run": file.run, "back": page(file.run) });
    assert_eq!(install.act("run/stop", stop).await, (SEE, json!(page(file.run))));
    let (_, props) = install.page(&page(file.run)).await;
    assert_eq!((&props["run"]["stoppedBy"], &props["retryable"]), (&json!(ANA), &json!(true)));

    // The stop of a run is only in code mode. The request says what became of the file.
    let asked = install.newest_action().await;
    let why = json!({ "kind": "notMade", "why": null });
    assert_eq!(asked["outcome"], why);

    let (status, link) = install.act("run/retry", retry).await;
    let next = install.asks().await.run;
    assert!(next > file.run);
    assert_eq!((status, link), (SEE, json!(page(next))));
    assert_eq!(shown(&install.page(&page(next)).await.1["run"]), film(next, "queued"));
    // Only the newest run has Retry, and the end of a run never changes.
    let (_, props) = install.page(&page(file.run)).await;
    assert_eq!(
        (shown(&props["run"]), &props["retryable"]),
        (film(file.run, "stopped"), &json!(false))
    );
    // A page that is not of code mode shows itself again.
    let stop = json!({ "run": next, "back": page(next) });
    assert_eq!(install.act("run/stop", stop).await.0, SEE);
    let retry = json!({ "run": next, "back": DOWNLOADS });
    assert_eq!(install.act("run/retry", retry).await, (SEE, json!(DOWNLOADS)));
    // A run opens only in its project.
    install.create("other").await;
    let other = install.page(&format!("/acme/projects/other/runs/{next}")).await;
    assert_eq!((other.0.as_str(), &other.1["status"]), ("Error", &json!(404)));
}
