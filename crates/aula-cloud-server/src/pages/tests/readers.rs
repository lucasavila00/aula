//! What a request with no sign-in can read (`src/readers.rs`), through the router.

use aula_cloud_contract::typescript;
use axum::http::{HeaderMap, Method};

use super::*;

const APP: &str = "app.test";
const MEDIA: &str = "media.test";
const STILL: &str = "bonds-0123456789abcdef.png";
/// The final sound of a chapter.
const SOUND: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

/// An answer to a request with no sign-in.
#[derive(Debug, PartialEq)]
struct Answer {
    status: StatusCode,
    headers: HeaderMap,
    body: String,
}

impl Answer {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(|value| value.to_str().unwrap())
    }
}

impl Install {
    /// The answer to a request with no sign-in.
    async fn stranger(&self, method: Method, host: &str, path: &str) -> Answer {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, host)
            .header(header::ORIGIN, "http://app.test")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}"))
            .unwrap();
        let answer = router(&self.server).unwrap().oneshot(request).await.unwrap();
        let (parts, body) = answer.into_parts();
        let body = to_bytes(body, usize::MAX).await.unwrap();
        let body = String::from_utf8_lossy(&body).into_owned();
        Answer { status: parts.status, headers: parts.headers, body }
    }

    async fn read(&self, path: &str) -> Answer {
        self.stranger(Method::GET, APP, path).await
    }

    async fn media(&self, path: &str) -> Answer {
        self.stranger(Method::GET, MEDIA, path).await
    }

    /// The component and the props of a page for a reader, and its JSON.
    async fn page_of_reader(&self, path: &str) -> (Value, String) {
        let headers = [("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
        let answer = self.send(path, &headers).await;
        assert_eq!(answer.headers().get(header::SET_COOKIE), None);
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        let text = String::from_utf8(body.into()).unwrap();
        (serde_json::from_str(&text).unwrap_or_else(|_| panic!("{path}: {text}")), text)
    }

    /// Requires that the request signs in and comes back, as for a project that does not exist.
    async fn closed(&self, path: &str) {
        let next: String = url::form_urlencoded::byte_serialize(path.as_bytes()).collect();
        let answer = self.read(path).await;
        assert_eq!(answer.status, StatusCode::FOUND, "{path}: {answer:?}");
        // The two ways to write a path in a query differ in a few characters.
        let link = Url::parse(&format!("http://app.test{}", answer.header("location").unwrap()));
        let link = link.unwrap();
        assert_eq!(link.path(), "/login", "{path}");
        let back = link.query_pairs().next().unwrap();
        assert_eq!((&*back.0, &*back.1), ("next", path), "{next}");
        // The answer has no other trace of the project.
        let ghost = self.read("/projects/ghost").await;
        assert_eq!(
            (&answer.body, answer.headers.len()),
            (&ghost.body, ghost.headers.len()),
            "{path}"
        );
    }

    /// The answers of git, of its files and of the MCP server.
    async fn others(&self) -> [Answer; 3] {
        let git = "/git/finance.git/info/refs?service=git-upload-pack";
        let raw = "/api/artifacts/namespaces/default/repos/finance/raw/main/videos/index.ts";
        [self.read(git).await, self.read(raw).await, self.stranger(Method::POST, APP, "/mcp").await]
    }

    /// The number of the rows of each table.
    async fn rows(&self) -> Vec<(String, i64)> {
        let database = &self.server.database;
        let tables: Vec<String> =
            sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
                .fetch_all(database)
                .await
                .unwrap();
        let mut rows = Vec::new();
        for table in tables {
            let count = format!(r#"SELECT count(*) FROM "{table}""#);
            let count = sqlx::query_scalar(sqlx::AssertSqlSafe(count)).fetch_one(database);
            rows.push((table, count.await.unwrap()));
        }
        rows
    }
}

/// A project with a published video and an open draft. Each has a site, a comment or a thread.
struct Finance {
    install: Install,
    project: RepositoryId,
    main: String,
    draft: String,
}

impl Finance {
    async fn new() -> Self {
        let install = Install::new().await;
        let project = install.finance().await;
        let first = install.commit("ana/bonds", "first");
        let publish = Publish {
            draft: "ana/bonds",
            commit: &CommitId::parse(&first).unwrap(),
            base: None,
            title: "Bonds",
            published_by: ANA,
            aula: "1.9.0",
        };
        let main = install.server.repositories.publish(&project, &publish).unwrap().commit;
        let main = main.as_str().to_owned();
        let draft = install.commit("ana/more-bonds", "second");
        let chapters = json!([chapter("one", "The interest is on 100.")]);
        install.passed("main", &main, "2026-12-02T10:00:00.000Z", chapters.clone()).await;
        install.passed("ana/more-bonds", &draft, "2026-12-03T10:00:00.000Z", chapters).await;
        for commit in [&main, &draft] {
            install.gives_file(&commit[..8]);
        }
        let files = &install.server.files;
        for still in [STILL, "draft-0123456789abcdef.png"] {
            files.write(&format!("stills/{project}/{still}"), b"png").unwrap();
        }
        files.write(&format!("aula-mix/{SOUND}"), b"sound").unwrap();

        let video = "/r/finance/bonds/";
        let comment = json!({ "address": "finance", "video": "bonds", "commit": main, "back": video,
            "chapter": "one", "number": 1, "text": "Too fast." });
        assert_eq!(install.act("comment/write", comment).await.0, StatusCode::SEE_OTHER);
        let thread = json!({ "address": "finance", "branch": "ana/more-bonds", "text": "Say who speaks.",
            "back": "/projects/finance/drafts/ana/more-bonds" });
        assert_eq!(install.act("thread/start", thread).await.0, StatusCode::SEE_OTHER);
        Self { install, project, main, draft }
    }

    async fn set_public(&self, public: bool) {
        let body = json!({ "address": "finance", "public": public, "back": "/projects/finance" });
        let changed = self.install.act("project/visibility", body).await;
        assert_eq!(changed, (StatusCode::SEE_OTHER, json!("/projects/finance")));
    }

    /// What a reader can open in the app when the project is public.
    fn pages(&self) -> [String; 4] {
        [
            "/projects/finance".to_owned(),
            "/projects/finance/playlists/money".to_owned(),
            "/r/finance/bonds/".to_owned(),
            format!("/stills/finance/{STILL}"),
        ]
    }

    /// What a reader can open in the site of a build.
    fn files(commit: &str) -> [String; 4] {
        let site = &commit[..8];
        ["bonds/", "code-01234567.js", "aula-host.json", &format!("aula-mix/{SOUND}")]
            .map(|file| format!("/s/{site}/{file}"))
    }

    /// Each path of the app that a stranger cannot open, also when the project is public: each page of the web
    /// app but the three, and other links.
    fn closed(&self) -> Vec<String> {
        let (main, draft) = (&self.main, &self.draft);
        let contract = typescript();
        let paths =
            contract.lines().filter_map(|line| line.trim().strip_prefix("\"/")?.split_once("\":"));
        let paths: Vec<_> = paths.map(|(path, _)| format!("/{path}")).collect();
        assert!(paths.iter().any(|path| path == "/people"), "{paths:?}");
        let open =
            ["/projects/{address}", "/projects/{address}/playlists/{playlist}", "/r/{...link}"];
        let mut closed: Vec<_> = paths
            .iter()
            .filter(|path| !open.contains(&path.as_str()))
            .filter(|path| !path.starts_with("/actions/"))
            .map(|path| {
                path.replace("{address}", "finance")
                    .replace("{...branch}", "ana/more-bonds")
                    .replace("{commit}", main)
                    .replace("{version}", "1")
                    .replace("{video}", "bonds")
                    .replace("{playlist}", "money")
                    .replace("{...path}", "videos/index.ts")
                    .replace("{n}", "1")
            })
            .collect();
        assert!(closed.iter().all(|path| !path.contains('{')), "{closed:?}");
        closed.extend([
            "/projects".to_owned(),
            "/projects/finance/".to_owned(),
            "/projects/finance/playlists".to_owned(),
            "/projects/finance/playlists/money/more".to_owned(),
            "/projects/finance%2Fdrafts".to_owned(),
            "/projects/other".to_owned(),
            "/r/other/bonds/".to_owned(),
            "/r/finance".to_owned(),
            "/r/finance/".to_owned(),
            format!("/r/finance/@{main}/bonds/"),
            format!("/r/finance/@{draft}/bonds/"),
            format!("/r/finance/%40{draft}/bonds/"),
            format!("/r/finance%2F%40{draft}%2Fbonds%2F"),
            "/stills/finance/draft-0123456789abcdef.png".to_owned(),
            "/stills/finance/none.png".to_owned(),
            format!("/stills/other/{STILL}"),
        ]);
        closed
    }

    /// Requires that a stranger opens nothing of the project.
    async fn requires_closed(&self) {
        for path in self.pages().iter().chain(&self.closed()) {
            self.install.closed(path).await;
        }
        for file in Self::files(&self.main).iter().chain(&Self::files(&self.draft)) {
            let answer = self.install.media(file).await;
            let refused = (StatusCode::FORBIDDEN, "sign in to watch this video\n");
            assert_eq!((answer.status, &*answer.body), refused, "{file}");
        }
    }
}

impl Install {
    /// Gives the site `site` a page and a file with a hash in its name.
    fn gives_file(&self, site: &str) {
        let key = format!("sites/{site}.json");
        let record = std::io::read_to_string(self.server.files.read(&key).unwrap().unwrap());
        let mut record: Value = serde_json::from_str(&record.unwrap()).unwrap();
        record["files"] = json!({
            "bonds/index.html": { "offset": 0, "size": 4, "type": "text/html; charset=utf-8" },
            "code-01234567.js": { "offset": 4, "size": 4, "type": "text/javascript" },
        });
        // The store never writes a file again.
        fs::write(self.server.settings.builds.join("files").join(&key), record.to_string())
            .unwrap();
        self.server.files.write(&format!("sites/{site}.tar"), b"pagecode").unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stranger_watches_only_the_published_videos_of_a_public_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.create("other").await;
    finance.requires_closed().await;
    let others = install.others().await;

    finance.set_public(true).await;
    let before = install.rows().await;
    for path in finance.pages() {
        for method in [Method::GET, Method::HEAD] {
            let answer = install.stranger(method, APP, &path).await;
            assert_eq!(answer.status, StatusCode::OK, "{path}");
            assert_eq!(answer.header("set-cookie"), None, "{path}");
        }
        // An action has no page at its path.
        let post = install.stranger(Method::POST, APP, &path).await;
        assert_eq!(post.header("location"), Some("/login?next=%2F"), "{path}");
    }
    for path in finance.closed() {
        install.closed(&path).await;
    }

    // Each action.
    let contract = typescript();
    let actions = contract.lines().filter_map(|line| line.trim().strip_prefix("\"/actions/"));
    let actions: Vec<_> = actions.map(|line| line.split_once('"').unwrap().0).collect();
    assert!(actions.contains(&"project/visibility"), "{actions:?}");
    for action in actions {
        let answer = install.stranger(Method::POST, APP, &format!("/actions/{action}")).await;
        assert_eq!(answer.header("location"), Some("/login?next=%2F"), "{action}: {answer:?}");
    }

    // Git, its files, and the MCP server give what they give when the project is not public.
    for (closed, open) in others.iter().zip(&install.others().await) {
        assert_eq!(closed, open);
        assert!(
            closed.status == StatusCode::UNAUTHORIZED
                || closed.body.contains("ERR the aula-cloud token"),
            "{closed:?}"
        );
    }

    // A reader wrote nothing, and started no work.
    assert_eq!(install.rows().await, before);

    // With Public off, all is closed again. So it is for an archived project.
    finance.set_public(false).await;
    finance.requires_closed().await;
    finance.set_public(true).await;
    install.sql("UPDATE projects SET archived_by = 'ana', archived_at = '2026-12-04'").await;
    finance.requires_closed().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_pages_of_a_reader_have_no_comment_no_draft_and_no_person() {
    let finance = Finance::new().await;
    let install = &finance.install;
    finance.set_public(true).await;

    let (project, project_text) = install.page_of_reader("/projects/finance").await;
    let (playlist, playlist_text) =
        install.page_of_reader("/projects/finance/playlists/money").await;
    let (video, video_text) = install.page_of_reader("/r/finance/bonds/?at=one.1").await;
    let missing = install.page_of_reader("/r/finance/none/").await;
    assert_eq!(missing.0["props"]["message"], "no video at this link");
    let private = [
        "ana",
        "example.com",
        "Too fast.",
        "Say who speaks.",
        &finance.main,
        &finance.draft[..8],
        "more-bonds",
        "The interest",
        "grant",
        "/mcp",
        finance.project.as_str(),
    ];
    for text in [&project_text, &playlist_text, &video_text, &missing.1] {
        for word in private {
            assert!(!text.contains(word), "{word}: {text}");
        }
    }

    let home = "/projects/finance";
    for (page, path, up) in [
        (&project, home, json!(null)),
        (
            &playlist,
            "/projects/finance/playlists/money",
            json!({ "project": "finance", "href": home }),
        ),
        (&video, "/r/finance/bonds/?at=one.1", json!({ "project": "finance", "href": home })),
        (&missing.0, "/r/finance/none/", json!(null)),
    ] {
        let bar = &page["props"]["bar"];
        assert_eq!((&bar["user"], &bar["up"]), (&json!(null), &up), "{path}");
        let sign_in = Url::parse(&format!("http://app.test{}", bar["signIn"].as_str().unwrap()));
        assert_eq!(sign_in.unwrap().query_pairs().next().unwrap().1, path);
    }

    let props = &project["props"];
    let head = json!({ "app": "http://app.test", "address": "finance", "name": "finance", "public": true,
        "counts": { "playlists": 1, "videos": 1 }, "openDrafts": null });
    assert_eq!(props["project"], head);
    assert_eq!((&props["connector"], &props["comments"]), (&json!(null), &json!([])));
    assert_eq!(props["series"][0]["videos"][0]["still"], format!("/stills/finance/{STILL}"));

    // The frame has no grant, and starts at the sentence of the link.
    let props = &video["props"];
    let site = &finance.main[..8];
    let frame = format!("http://media.test/s/{site}/bonds/?chapterNumber=1&sentence=1");
    assert_eq!(props["frame"], frame);
    let share = json!({ "link": "http://app.test/r/finance/bonds/", "public": true });
    assert_eq!(props["share"], share);
    for private in ["commit", "draft"] {
        assert_eq!(props[private], json!(null), "{private}");
    }
    for private in ["sentences", "comments", "threads"] {
        assert_eq!(props[private], json!([]), "{private}");
    }
    // A signed-in person has them.
    let (_, props) = install.page("/r/finance/bonds/").await;
    assert_eq!((&props["commit"], &props["share"]), (&json!(finance.main), &share));
    assert_eq!(props["comments"].as_array().unwrap().len(), 1);
    assert!(props["frame"].as_str().unwrap().contains("?grant="));
    let commit = format!("/r/finance/@{}/bonds/", finance.main);
    assert_eq!(install.page(&commit).await.1["share"], json!(null));

    // An old address goes to the address of now.
    install
        .server
        .rename_project(
            &install.id("finance").await,
            "Money",
            &Address::parse("money").unwrap(),
            &ana(),
        )
        .await
        .unwrap();
    for (old, new) in [
        ("/r/finance/bonds/?at=one", "/r/money/bonds/?at=one"),
        ("/projects/finance", "/projects/money"),
        ("/projects/finance/playlists/money", "/projects/money/playlists/money"),
    ] {
        assert_eq!(install.read(old).await.header("location"), Some(new));
        assert_eq!(install.read(new).await.status, StatusCode::OK);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stranger_opens_each_published_site_of_a_public_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    finance.set_public(true).await;
    let before = install.rows().await;

    let [page, code, host, sound] = Finance::files(&finance.main);
    let hashed = "public, max-age=31536000, immutable";
    for (file, kept) in
        [(&page, "no-cache"), (&code, hashed), (&host, "no-store"), (&sound, hashed)]
    {
        let answer = install.media(file).await;
        assert_eq!(answer.status, StatusCode::OK, "{file}: {answer:?}");
        assert_eq!(answer.header("cache-control"), Some(kept), "{file}");
        assert_eq!(answer.header("access-control-allow-origin"), Some("*"), "{file}");
        assert_eq!(answer.header("set-cookie"), None, "{file}");
    }
    let answer = install.media(&host).await;
    let host: Value = serde_json::from_str(&answer.body).unwrap();
    assert_eq!(host["comment"], json!(false));
    // A grant that is not valid changes nothing.
    assert_eq!(install.media(&format!("{page}?grant=none")).await.status, StatusCode::OK);
    assert_eq!(install.rows().await, before);

    for file in Finance::files(&finance.draft) {
        assert_eq!(install.media(&file).await.status, StatusCode::FORBIDDEN, "{file}");
    }
    let none = format!("/s/{}/bonds/", "a".repeat(52));
    assert_eq!(install.media(&none).await.status, StatusCode::FORBIDDEN);

    // The next version leaves the site of the version before open. A build that failed opens nothing.
    let next = "c".repeat(40);
    let chapters = json!([chapter("one", "a")]);
    install.passed("main", &next, "2026-12-04T10:00:00.000Z", chapters).await;
    install.gives_file(&next[..8]);
    for commit in [&finance.main, &next] {
        assert_eq!(install.media(&Finance::files(commit)[0]).await.status, StatusCode::OK);
    }
    install.sql("UPDATE builds SET state = 'failed' WHERE created_at LIKE '2026-12-04%'").await;
    let answer = install.media(&Finance::files(&next)[0]).await;
    assert_eq!(answer.status, StatusCode::FORBIDDEN);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_makes_a_project_public() {
    let install = Install::new().await;
    install.create("finance").await;
    install.sign_in("bruno").await;
    let body = |public: bool| json!({ "address": "finance", "public": public, "back": "/projects/finance" });
    let (status, page) = install.act_of("bruno", "project/visibility", body(true)).await;
    let why = json!("Only an admin can change who watches a project.");
    assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &why));
    assert_eq!(install.page("/projects/finance").await.1["project"]["public"], json!(false));

    // The second request changes nothing: it has no row of the activity.
    for public in [true, true, false] {
        let changed = install.act("project/visibility", body(public)).await;
        assert_eq!(changed, (StatusCode::SEE_OTHER, json!("/projects/finance")));
        assert_eq!(install.page("/projects/finance").await.1["project"]["public"], json!(public));
    }
    let (_, props) = install.page("/activity").await;
    let texts: Vec<_> = props["activity"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["text"].as_str().unwrap())
        .collect();
    assert_eq!(
        texts,
        [
            "made the project finance not public",
            "made the project finance public",
            "created the project finance"
        ]
    );
}
