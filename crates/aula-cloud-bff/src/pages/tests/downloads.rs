//! The MP4 files: the tool `export`, the tab Downloads, the download and the activity. No file is made here: the test of the
//! web app (`packages/web-tests/tests/cloud.spec.ts`) makes one.

use aula_cloud_store::exports::ExportId;

use super::strangers::Finance;
use super::*;

const SEE: StatusCode = StatusCode::SEE_OTHER;
const NO_4K: &str = "aula-cloud does not export 4K. Run `aula export` on your computer. For a cloud voice, it needs a narration URL: only an admin can make one.";
const DOWNLOADS: &str = "/projects/finance/downloads";

fn text(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().unwrap()
}

impl Install {
    /// The agent of Ana asks for a file of the published video: its id.
    async fn asks(&self) -> String {
        let asked = self.tool("export", json!({ "address": "finance", "video": "bonds" })).await;
        assert_ne!(asked["isError"], true, "{asked}");
        self.newest_file().await
    }

    async fn newest_file(&self) -> String {
        let id = "SELECT id FROM exports ORDER BY asked_at DESC LIMIT 1";
        sqlx::query_scalar(id).fetch_one(&self.server.store.database).await.unwrap()
    }

    /// Ends the work on each file as the queue does, and gives the file `id` its bytes.
    async fn makes_file(&self, id: &str) {
        let id: ExportId = sqlx::query_scalar("SELECT id FROM exports WHERE id = $1")
            .bind(id)
            .fetch_one(&self.server.store.database)
            .await
            .unwrap();
        self.server.store.bucket.put(&id.file(), b"the film".to_vec().into()).await.unwrap();
        self.sql(
            "UPDATE jobs SET state = 'passed', started_at = '2026-12-27T10:00:00Z', ended_at = '2026-12-27T10:02:05Z' WHERE kind = 'export';
             UPDATE exports SET size = 84000000, expires_at = '2255-01-03T10:00:00Z'",
        )
        .await;
    }

    /// The state of the tool for a file.
    async fn state(&self, id: &str) -> Value {
        self.tool("export", json!({ "address": "finance", "id": id })).await
    }

    /// The rows of the tab.
    async fn files(&self, query: &str) -> Vec<Value> {
        let (component, props) = self.page(&format!("{DOWNLOADS}{query}")).await;
        assert_eq!(component, "Downloads");
        props["downloads"]["items"].as_array().unwrap().clone()
    }

    async fn newest_action(&self) -> Value {
        let (_, props) = self.page("/activity").await;
        props["activity"]["items"][0].clone()
    }
}

impl Finance {
    /// A file that is ready: its id.
    pub async fn film(&self) -> String {
        let id = self.install.asks().await;
        self.install.makes_file(&id).await;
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
    let link = format!("http://app.test{DOWNLOADS}?file={id}");
    let of = format!("the file {id} (\"Bonds\", v1, Nova, 1080p, 60 fps)");
    let again = format!(
        "For its state, call export after about 30 seconds with only the address finance and the id {id}."
    );
    let state = install.state(&id).await;
    assert_eq!(text(&state), format!("waits: {of} has the place 1 in the queue. {again}\n{link}"));
    let files = install.files("").await;
    let row = json!({
        "id": id, "video": "bonds", "title": "Bonds", "commit": finance.main, "version": "v1",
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
        .sql("UPDATE jobs SET state = 'running', started_at = now(), percent = 40 WHERE kind = 'export'")
        .await;
    assert_eq!(text(&install.state(&id).await), format!("runs, 40%: {of}. {again}\n{link}"));
    let runs = json!({ "kind": "runs", "percent": 40 });
    assert_eq!(install.files("").await[0]["state"], runs);

    install.makes_file(&id).await;
    let ready = format!(
        "ready, 84 MB: {of}. Give the person this link. They sign in and download the file, until 2255-01-03 10:00 UTC.\n{link}"
    );
    assert_eq!(text(&install.state(&id).await), ready);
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
        "downloaded the MP4 file of the video Bonds in finance (v1, Nova, 1080p, 60 fps): 0.1 MB";
    assert_eq!(shown, json!([download, BRUNO, "web"]));

    // A file that the bucket does not have, and a file after its last day.
    let expired = async || {
        let state = install.state(&id).await;
        let why = format!(
            "expired: {of} is not there any more. For a new one, call export with the video and no id."
        );
        assert_eq!((&state["isError"], text(&state)), (&json!(true), &*why));
        assert_eq!(install.files("").await[0]["state"], json!({ "kind": "expired" }));
        let (status, page) = install.get(&format!("{DOWNLOADS}/{id}")).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(String::from_utf8(page).unwrap().contains("this file is expired"));
    };
    install.sql("UPDATE exports SET expires_at = now() - interval '1 second'").await;
    expired().await;
    let other = install.asks().await;
    install.sql("UPDATE jobs SET state = 'passed', ended_at = now() WHERE kind = 'export'; UPDATE exports SET size = 1, expires_at = '2255-01-01'").await;
    assert_eq!(install.files(&format!("?file={other}")).await[0]["state"]["kind"], "expired");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_is_wrong_makes_no_file() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert!(install.create("empty").await);
    let main = &finance.main;
    let with = |more: Value| {
        let mut input = json!({ "address": "finance", "video": "bonds" });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        input
    };
    let gives_one =
        "export refused: give video for a new file, or id for the state of a file, one of the two";
    let refused = [
        (with(json!({ "height": 1440 })), NO_4K.to_owned()),
        (with(json!({ "height": 2160 })), NO_4K.to_owned()),
        (with(json!({ "height": "4K" })), NO_4K.to_owned()),
        (
            with(json!({ "height": 480 })),
            "export refused: height is 720 or 1080, not 480".to_owned(),
        ),
        (with(json!({ "fps": 24 })), "export refused: fps is 30 or 60, not 24".to_owned()),
        (with(json!({ "id": "a" })), gives_one.to_owned()),
        (json!({ "address": "finance" }), gives_one.to_owned()),
        (
            json!({ "address": "finance", "id": "a" }),
            "export refused: finance has no file a".to_owned(),
        ),
        (
            with(json!({ "video": "none" })),
            format!("export refused: finance@{main} has no video none. Its videos: bonds, loans"),
        ),
        (
            with(json!({ "narrator": "aula/george" })),
            "export refused: the video bonds has no audio of the voice aula/george. Its voices: nova, dora. To add one, change theme.narration.prebuiltVoices and push".to_owned(),
        ),
        (
            with(json!({ "commit": "0".repeat(40) })),
            format!("export refused: finance@{} has no build that passed: call list, and export it when it shows links", "0".repeat(40)),
        ),
        (
            with(json!({ "address": "empty" })),
            "export refused: empty has no published version: give the commit of a draft, as list gives it".to_owned(),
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
    let first = install.newest_file().await;
    let second = install.asks().await;
    let ids = |files: Vec<Value>| -> Vec<_> {
        files.iter().map(|file| file["id"].as_str().unwrap().to_owned()).collect()
    };
    assert_eq!(ids(install.files("").await), [&*second, &first]);
    assert_eq!(ids(install.files("?video=bonds").await), [&*second, &first]);
    assert_eq!(ids(install.files("?video=loans").await), Vec::<String>::new());
    assert_eq!(ids(install.files(&format!("?file={first}")).await), [&*first]);
    // The project of a file is a part of its link.
    let (_, props) = install.page("/projects/empty/downloads").await;
    assert_eq!(props["downloads"]["items"], json!([]));
    let of_other = install.get(&format!("/projects/empty/downloads/{first}")).await;
    assert_eq!(of_other.0, StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_files_are_jobs_of_the_queue() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let first = install.asks().await;
    let second = install.asks().await;
    let body = |file: &str| json!({ "address": "finance", "file": file, "back": DOWNLOADS });
    let states = async || -> Vec<Value> {
        install.files("").await.iter().map(|file| file["state"].clone()).collect()
    };
    let waits = |place: i64| json!({ "kind": "waits", "place": place });
    assert_eq!(states().await, [waits(2), waits(1)]);
    let moved = install.act("download/move-to-top", body(&second)).await;
    assert_eq!(moved, (SEE, json!(DOWNLOADS)));
    assert_eq!(states().await, [waits(1), waits(2)]);
    assert_eq!(install.act("download/stop", body(&second)).await, (SEE, json!(DOWNLOADS)));
    let stopped = json!({ "kind": "failed", "error": format!("stopped by {ANA}") });
    assert_eq!(states().await, [stopped.clone(), waits(1)]);
    let failed = install.state(&second).await;
    assert_eq!(failed["isError"], true);
    assert!(text(&failed).ends_with(&format!(": stopped by {ANA}")), "{failed}");

    // A server stopped in the middle of the work: the same file has a new job. A file of its video is not in the bucket.
    install
        .sql("UPDATE jobs SET state = 'running', started_at = now(), percent = 40 WHERE kind = 'export' AND state = 'queued'")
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
            let running = "SELECT COUNT(*) FROM jobs WHERE state IN ('queued', 'running')";
            let running: i64 = sqlx::query_scalar(running)
                .fetch_one(&install.server.store.database)
                .await
                .unwrap();
            running == 0
        },
    )
    .await;
    queue.abort();
    let jobs = "SELECT state FROM jobs WHERE kind = 'export' ORDER BY created_at, queued_at";
    let jobs: Vec<String> =
        sqlx::query_scalar(jobs).fetch_all(&install.server.store.database).await.unwrap();
    assert_eq!(jobs, ["stopped", "stopped", "stopped"]);
    let files = install.files(&format!("?file={first}")).await;
    let error = "the work stopped: the bucket has no file gone.wav";
    assert_eq!(files[0]["state"], json!({ "kind": "failed", "error": error }));
}
