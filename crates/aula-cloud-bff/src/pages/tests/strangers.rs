//! What a request with no sign-in can read (`src/strangers.rs`), through the router.

use std::collections::HashMap;

use aula_cloud_contract::typescript;
use aula_contract::SiteVideo;
use axum::http::{HeaderMap, Method};

use super::*;

const APP: &str = "app.test";
/// The picture of each video: the hash of its bytes, `png`.
pub const PICTURE: &str = "8f8cbb7dcf46e0bc7d53265749a6c17d116093a6ba95e442764060c76fd4a86c";
/// What an answer for a stranger who has the link id of `bonds` never has: the id and the title of the other video.
const OTHER: [&str; 2] = ["loans", "How loans work"];
/// The files of a video in the times `a1`, by the end of their names.
const PARTS: [&str; 5] = ["sound", "scene", "picture", "words", "thumbnail"];

/// The names of the files of a video whose times are the files `times`. No video has `b2-thumbnail`.
fn files_of(times: &[&str]) -> Vec<String> {
    let parts = times.iter().flat_map(|times| PARTS.map(|part| format!("{times}-{part}")));
    let names = times.iter().map(|&times| times.to_owned()).chain(parts);
    names.filter(|name| name != "b2-thumbnail").collect()
}

/// The one action that a stranger can send. It shows the listed projects.
const SHOW: &str = "projects/show";

/// An answer to a request.
#[derive(Debug, PartialEq)]
pub struct Answer {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: String,
}

impl Answer {
    /// The answer of `server` to `request`.
    pub async fn of(server: &Arc<Server>, request: Request<Body>) -> Self {
        let answer = router(server).oneshot(request).await.unwrap();
        let (parts, body) = answer.into_parts();
        let body = to_bytes(body, usize::MAX).await.unwrap();
        let body = String::from_utf8_lossy(&body).into_owned();
        Self { status: parts.status, headers: parts.headers, body }
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(|value| value.to_str().unwrap())
    }
}

impl Install {
    /// The answer to a request with no sign-in. It never names a person.
    async fn stranger(&self, method: Method, path: &str) -> Answer {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, APP)
            .header(header::ORIGIN, "http://app.test")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}"))
            .unwrap();
        let answer = self.answered(request).await;
        assert!(!answer.body.contains("@example.com"), "{path}: {answer:?}");
        answer
    }

    pub async fn answered(&self, request: Request<Body>) -> Answer {
        Answer::of(&self.server, request).await
    }

    async fn read(&self, path: &str) -> Answer {
        self.stranger(Method::GET, path).await
    }

    /// The answer to a request for the bytes `range` of a file, as the player asks for a sound.
    async fn part(&self, path: &str, range: &str) -> Answer {
        let request = Request::builder()
            .uri(path)
            .header(header::HOST, APP)
            .header(header::RANGE, format!("bytes={range}"));
        self.answered(request.body(Body::empty()).unwrap()).await
    }

    /// Requires that the request signs in and comes back, as for a project that does not exist.
    pub async fn closed(&self, path: &str) {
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
        let ghost = self.read("/acme/projects/ghost").await;
        assert_eq!(
            (&answer.body, answer.headers.len()),
            (&ghost.body, ghost.headers.len()),
            "{path}"
        );
    }

    /// Requires that the action signs in.
    async fn closed_action(&self, action: &str) {
        let answer = self.stranger(Method::POST, &format!("/acme/actions/{action}")).await;
        assert_eq!(answer.header("location"), Some("/login?next=%2F"), "{action}: {answer:?}");
    }

    /// The answers of git and of the MCP server.
    async fn others(&self) -> [Answer; 2] {
        let git = "/acme/git/finance.git/info/refs?service=git-upload-pack";
        [self.read(git).await, self.stranger(Method::POST, "/mcp").await]
    }

    /// The number of the rows of each table.
    pub async fn rows(&self) -> Vec<(String, i64)> {
        let database = &self.server.store.database;
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT tablename::TEXT FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
        )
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

/// A project with two published videos, `bonds` and `loans`, and an open draft. Each version has a site.
pub struct Finance {
    pub install: Install,
    pub project: RepositoryId,
    pub main: String,
    pub draft: String,
    /// The run of the build of `main`.
    pub run: i64,
    /// The picture of the videos of the draft.
    of_draft: String,
    /// The site of `main`, and that of `draft`.
    pub site: String,
    pub draft_site: String,
}

impl Finance {
    pub async fn new() -> Self {
        let install = Install::with(|settings| {
            settings.limits.mcp_tool_calls_per_person_per_hour = NonZeroU32::MAX;
            settings.limits.git_tokens_per_person_per_hour = NonZeroU32::MAX;
        })
        .await;
        Self::of(install).await
    }

    /// The same in `install`, where Ana is an admin of `acme`.
    pub async fn of(install: Install) -> Self {
        let project = install.finance().await;
        let first = install.commit("ana/bonds", "first").await;
        let main = publish(&install, &project, "ana/bonds", &first, None).await;
        let draft = install.commit("ana/more-bonds", "second").await;
        let chapters = json!([chapter("one", "The interest is on 100.")]);
        install.passed("main", &main, "2026-12-02T10:00:00.000Z", chapters.clone()).await;
        install.passed("ana/more-bonds", &draft, "2026-12-03T10:00:00.000Z", chapters).await;
        for commit in [&main, &draft] {
            install.gives_site(&project, commit, true).await;
        }
        install.stores("png").await;
        let of_draft = install.stores("the picture of the draft").await;
        let site = install.site_of(&main).await;
        let edit = |site: &mut SiteFile| {
            site.videos.iter_mut().for_each(|video| video.picture.clone_from(&of_draft));
        };
        let draft_site = install.edits_site(&draft, edit).await;

        let issue = json!({ "address": "finance", "video": "bonds", "commit": main, "back": "/acme/projects/finance",
            "chapter": "one", "number": 1, "text": "Too fast." });
        assert_eq!(install.act("issue/write", issue).await.0, StatusCode::SEE_OTHER);
        let thread = json!({ "address": "finance", "branch": "ana/more-bonds", "text": "Say who speaks.",
            "back": "/acme/projects/finance/drafts/ana/more-bonds" });
        assert_eq!(install.act("thread/start", thread).await.0, StatusCode::SEE_OTHER);
        let run = install.run("finance", &main).await;
        Self { install, project, main, draft, run, of_draft, site, draft_site }
    }

    pub async fn set(&self, visibility: &str) {
        let body = json!({ "address": "finance", "visibility": visibility, "back": "/acme/projects/finance" });
        let changed = self.install.act("project/visibility", body).await;
        assert_eq!(changed, (StatusCode::SEE_OTHER, json!("/acme/projects/finance")));
    }

    /// The link id of `video`.
    pub async fn link_id(&self, video: &str) -> String {
        let address = self
            .install
            .server
            .unarchived_projects(&self.install.server.acme().await)
            .await
            .unwrap()
            .remove(0)
            .address
            .clone();
        let link = self.install.video(address.as_str(), video).await;
        link.strip_prefix("/acme/v/").unwrap().to_owned()
    }

    /// Each path of the app that a stranger cannot open, also when the project is public: each page of the web
    /// app but the home page and the one of a link id, and other links.
    pub fn closed(&self) -> Vec<String> {
        let (main, draft) = (&self.main, &self.draft);
        let contract = typescript();
        let paths =
            contract.lines().filter_map(|line| line.trim().strip_prefix("\"/")?.split_once("\":"));
        let paths: Vec<_> = paths.map(|(path, _)| format!("/{path}")).collect();
        for path in ["/", "/{org}", "/{org}/people", "/{org}/v/{linkId}"] {
            assert!(paths.iter().any(|one| one == path), "{paths:?}");
        }
        let mut closed: Vec<_> = paths
            .iter()
            .filter(|path| {
                !["/", "/{org}", "/{org}/v/{linkId}"].contains(&&***path)
                    && !path.contains("/actions/")
            })
            .map(|path| {
                path.replace("{org}", "acme")
                    .replace("{address}", "finance")
                    .replace("{...branch}", "ana/more-bonds")
                    .replace("{commit}", main)
                    .replace("{version}", "1")
                    .replace("{video}", "bonds")
                    .replace("{playlist}", "money")
                    .replace("{...path}", "videos/index.ts")
                    .replace("{run}", &self.run.to_string())
            })
            .collect();
        assert!(closed.iter().all(|path| !path.contains('{')), "{closed:?}");
        closed.extend([
            "/acme/projects/other".to_owned(),
            format!("/acme/projects/other/commit/{main}/videos/bonds"),
            format!("/acme/projects/finance/commit/{draft}/videos/bonds"),
            "/acme/projects/finance/raw/main/videos/index.ts".to_owned(),
        ]);
        closed
    }
}

/// Each action of an organization.
pub fn actions() -> Vec<String> {
    let contract = typescript();
    let actions = contract.lines().filter_map(|line| line.trim().strip_prefix("\"/{org}/actions/"));
    let actions: Vec<_> = actions.map(|line| line.split_once('"').unwrap().0.to_owned()).collect();
    for action in ["project/visibility", SHOW] {
        assert!(actions.iter().any(|one| one == action), "{actions:?}");
    }
    actions
}

/// Publishes `commit` of `draft`, and gives the commit of `main`.
async fn publish(
    install: &Install,
    project: &RepositoryId,
    draft: &str,
    commit: &str,
    base: Option<&str>,
) -> String {
    let base = base.map(|base| CommitId::parse(base).unwrap());
    let publish = Publish {
        draft,
        commit: &CommitId::parse(commit).unwrap(),
        base: base.as_ref(),
        title: "Bonds",
        published_by: ANA,
        aula: "1.9.0",
    };
    install.publishes(project, &publish).await
}

/// A picture with a script.
const PICTURE_WITH_SCRIPT: &str =
    r#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#;

/// The clips and the pictures of a site: the video of each, its name and its text.
const FILES: [(&str, &str, &str); 3] = [
    ("bonds", "a1-art.svg", PICTURE_WITH_SCRIPT),
    ("bonds", "a1-bell-01234567.wav", "the clip of Bonds"),
    ("loans", "c3-bell-01234567.wav", "the clip of How loans work"),
];

/// Each path of a site that a player or a person can ask for with a link id.
fn paths() -> Vec<String> {
    let times = ["a1", "b2", "c3"];
    let parts = times.iter().flat_map(|times| PARTS.map(|part| format!("{times}-{part}")));
    let more = [
        "a1",
        "b2",
        "c3",
        "none",
        "site.json",
        "bonds",
        "bonds/",
        "bonds/article/",
        "bonds/slides/",
        "bonds/index.html",
        "bonds/none/",
        "bonds/a1-sound",
        "bonds/../c3-bell-01234567.wav",
        "loans/",
        "loans/article/",
        "loans/c3-bell-01234567.wav",
        "none/",
    ];
    let files = FILES.iter().map(|(_, name, _)| (*name).to_owned());
    files.chain(more.map(str::to_owned)).chain(parts).collect()
}

/// Whether the link id of `bonds` opens `path`: the times `a1` and `b2` are of `bonds`, and `c3` is of `loans`.
fn opens(path: &str) -> bool {
    let times = path.get(..2);
    path != "b2-thumbnail" && matches!(times, Some("a1" | "b2")) || PAGES.contains(&path)
}

/// The pages that the link id of `bonds` opens.
const PAGES: [&str; 3] = ["bonds/", "bonds/article/", "bonds/slides/"];

/// The kind of the file `path` of `FILES`.
fn kind_of(path: &str) -> &'static str {
    match path.rsplit_once('.').unwrap().1 {
        "svg" => "image/svg+xml",
        "wav" => "audio/wav",
        other => panic!("{other}"),
    }
}

impl Install {
    /// Puts `text` in the bucket as a file of a site, and gives its hash.
    pub async fn stores(&self, text: &'static str) -> String {
        let hash = format!("{:x}", Sha256::digest(text));
        self.stores_file(&hash, text).await;
        hash
    }

    /// Puts `text` in the bucket as the file `name` of a site.
    pub async fn stores_file(&self, name: &str, text: &str) {
        let body = text.as_bytes().to_vec().into();
        self.server.store.bucket.put(&format!("files/{name}"), body).await.unwrap();
    }

    /// Gives the site of `commit` its files, and with `bonds` the video of `passed` beside `loans`.
    async fn gives_site(&self, project: &RepositoryId, commit: &str, bonds: bool) {
        let mut plays = Vec::new();
        for (video, times) in [("bonds", &["a1", "b2"][..]), ("loans", &["c3"])] {
            let mut files = serde_json::Map::new();
            for (_, name, text) in FILES.iter().filter(|(of, ..)| *of == video) {
                let file = json!({ "size": text.len(), "type": kind_of(name) });
                self.stores_file(name, text).await;
                files.insert((*name).to_owned(), file);
            }
            for name in files_of(times) {
                self.stores_file(&name, "sound").await;
                let file = json!({ "size": 5, "type": "application/octet-stream" });
                files.insert(name, file);
            }
            plays.push(Value::Object(files));
        }
        let site = self.server.site(&self.site_of(commit).await).await.unwrap().unwrap();
        let mut of_bonds = site.videos[0].clone();
        let mut starts =
            serde_json::to_value(self.server.play(&of_bonds).await.unwrap().starts).unwrap();
        of_bonds.play = self.plays_with("bonds", &starts, &plays[0]).await;
        starts.as_object_mut().unwrap().remove("dora");
        let text =
            self.server.store.bucket.text(&format!("{TEXTS}/{}", of_bonds.text)).await.unwrap();
        let mut text: Value = serde_json::from_str(&text).unwrap();
        (text["id"], text["title"]) = (json!("loans"), json!("How loans work"));
        let of_loans = SiteVideo {
            id: "loans".to_owned(),
            link_id: "bG9hbnMtbG9hbnMtbG9hbg".to_owned(),
            title: "How loans work".to_owned(),
            text: self.keeps(TEXTS, &text).await,
            play: self.plays_with("loans", &starts, &plays[1]).await,
            ..of_bonds.clone()
        };
        let videos = if bonds { vec![of_bonds, of_loans] } else { vec![of_loans] };
        let site = self
            .edits_site(commit, |site| {
                site.playlists[0].videos = videos.iter().map(|video| video.id.clone()).collect();
                site.videos = videos;
            })
            .await;
        let site = self.server.site(&site).await.unwrap().unwrap();
        let mut database = self.server.store.database.acquire().await.unwrap();
        let project = ProjectId::of(project.clone());
        take_link_ids(&mut database, &project, &site).await.unwrap().unwrap();
        for (key, text) in [
            ("player/1.9.0/index-01234567.js", "player"),
            (
                "player/1.9.0.json",
                r#"{"full":"full-01234567.html","lite":"lite-01234567.html","files":[]}"#,
            ),
            ("player/1.9.0/lite-01234567.html", "<html><head><title>aula</title></head></html>"),
            ("player/1.9.0/full-01234567.html", "<html><head><title>full</title></head></html>"),
        ] {
            self.server.store.bucket.put(key, text.as_bytes().to_vec().into()).await.unwrap();
        }
    }

    /// Requires that a stranger gets the sign-in for `link_id` and for `none`, the link id of no video, with the same bytes
    /// except for the link id itself.
    async fn requires_same_sign_in(&self, link_id: &str, none: &str) {
        let visit = [("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
        let old_visit = [("x-inertia", "true"), ("x-inertia-version", "0.0.0")];
        // The cookie of a sign-in that ended.
        let ended = [("cookie", "aula-session=ended")];
        let from = [("referer", "http://app.test/acme/projects/finance")];
        for headers in [&[][..], &visit, &old_visit, &ended, &from] {
            for method in [Method::GET, Method::HEAD, Method::POST, Method::OPTIONS] {
                for query in ["", "?at=one.1", "?at=none", "?at=one&at=two", "?none=1"] {
                    let answer = async |link_id: &str| {
                        let path = format!("/acme/v/{link_id}{query}");
                        let mut request = Request::builder().method(method.clone()).uri(path);
                        request = request.header(header::HOST, APP);
                        for (name, value) in headers {
                            request = request.header(*name, *value);
                        }
                        self.answered(request.body(Body::empty()).unwrap()).await
                    };
                    let (closed, missing) = (answer(link_id).await, answer(none).await);
                    let row = format!("{method} {query} {headers:?}: {closed:?}");
                    let status = match (&method, headers.first()) {
                        (&Method::POST | &Method::OPTIONS, _) => StatusCode::METHOD_NOT_ALLOWED,
                        (_, Some(("x-inertia", _))) => StatusCode::CONFLICT,
                        _ => StatusCode::FOUND,
                    };
                    assert_eq!(closed.status, status, "{row}");
                    let same = |answer: &Answer, link_id: &str| {
                        let headers = answer.headers.iter();
                        let headers = headers.map(|(name, value)| {
                            let value = value.to_str().unwrap().replace(link_id, "<link id>");
                            (name.to_string(), value)
                        });
                        (
                            answer.status,
                            headers.collect::<Vec<_>>(),
                            answer.body.replace(link_id, "<link id>"),
                        )
                    };
                    assert_eq!(same(&closed, link_id), same(&missing, none), "{row}");
                    for word in ["bonds", "Bonds", "finance", "Money"] {
                        assert!(!format!("{closed:?}").contains(word), "{row}");
                    }
                }
            }
        }
    }

    /// Requires that the page of `link_id` and each file of the site `site` with it are closed, as for a link id that does not
    /// exist.
    async fn requires_no_video(&self, link_id: &str, site: &str) {
        let none = "A".repeat(22);
        self.requires_same_sign_in(link_id, &none).await;
        let missing = self.read(&format!("/acme/v/{none}/{site}/bonds/")).await;
        assert_eq!((missing.status, &*missing.body), (StatusCode::NOT_FOUND, "not found\n"));
        assert_eq!(missing.header("x-robots-tag"), Some("noindex"));
        for path in paths() {
            assert_eq!(
                self.read(&format!("/acme/v/{link_id}/{site}/{path}")).await,
                missing,
                "{path}"
            );
        }
        assert_eq!(missing.header("access-control-allow-origin"), None);
        let missing = self.read(&format!("/acme/embed/{none}")).await;
        assert_eq!((missing.status, &*missing.body), (StatusCode::NOT_FOUND, "not found\n"));
        assert_eq!(missing.header("x-robots-tag"), Some("noindex"));
        assert_eq!(self.read(&format!("/acme/embed/{link_id}")).await, missing);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stranger_opens_one_video_with_its_key_and_nothing_else() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.create("other").await;
    let closed = install.others().await;
    finance.set("public-unlisted").await;
    let (link_id, other) = (finance.link_id("bonds").await, finance.link_id("loans").await);
    assert_ne!(link_id, other);
    let before = install.rows().await;

    // The page.
    let link = format!("/acme/v/{link_id}");
    let inertia = [("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
    let answer = install.send(&link, &inertia).await;
    assert_eq!(answer.headers()["x-robots-tag"], "noindex");
    assert_eq!(answer.headers().get(header::SET_COOKIE), None);
    let page = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
    let page = String::from_utf8(page.into()).unwrap();
    let props = serde_json::from_str::<Value>(&page).unwrap()["props"].take();
    let main = &*finance.site;
    let frame = format!("http://app.test/acme/v/{link_id}/{main}/bonds/");
    assert_eq!((&props["head"]["title"], &props["frame"]), (&json!("Bonds"), &json!(frame)));
    assert_eq!((&props["bar"]["user"], &props["bar"]["signIn"]), (&json!(null), &json!("/login")));
    assert_eq!((&props["playlist"], &props["next"]), (&json!(null), &json!(null)));
    assert_eq!(install.page_of("none", &link).await, ("Watch".to_owned(), props));
    // The preview of the link reads the HTML.
    let html = install.read(&link).await;
    assert!(html.body.contains("<title data-inertia=\"\">Bonds</title>"), "{html:?}");
    let private = [
        "ana",
        "example.com",
        "Too fast.",
        "Say who speaks.",
        &finance.main,
        &finance.draft[..8],
        "finance",
        "Money",
        "money",
        "The interest",
        "grant",
        "/mcp",
        finance.project.as_str(),
        &other,
    ];
    let says_no_more = |text: &str| {
        for word in private.iter().chain(&OTHER) {
            assert!(!text.contains(word), "{word}: {text}");
        }
    };
    says_no_more(&page);
    says_no_more(&format!("{html:?}"));
    assert_eq!(install.stranger(Method::HEAD, &link).await.status, StatusCode::OK);
    assert_eq!(install.stranger(Method::POST, &link).await.status, StatusCode::METHOD_NOT_ALLOWED);

    // Each file of the site.
    for path in paths() {
        let answer = install.read(&format!("/acme/v/{link_id}/{main}/{path}")).await;
        let status = if opens(&path) { StatusCode::OK } else { StatusCode::NOT_FOUND };
        assert_eq!(answer.status, status, "{path}: {answer:?}");
        assert_eq!(answer.header("x-robots-tag"), Some("noindex"), "{path}");
        assert_eq!(answer.header("set-cookie"), None, "{path}");
        // The player of `/<org>/embed/<link id>` reads them, with no cookie.
        let file = status == StatusCode::OK && !path.ends_with('/');
        let open = file.then_some("*");
        assert_eq!(answer.header("access-control-allow-origin"), open, "{path}");
        assert_eq!(answer.header("access-control-allow-credentials"), None, "{path}");
        if status == StatusCode::OK {
            says_no_more(&answer.body);
        }
    }
    let hashed = "public, max-age=31536000, immutable";
    let page = install.read(&format!("/acme/v/{link_id}/{main}/bonds/")).await;
    assert_eq!(page.header("cache-control"), Some("private, no-store"));
    let script = install.read("/aula-npm/1.9.0/index-01234567.js").await;
    assert_eq!((&*script.body, script.header("cache-control")), ("player", Some(hashed)));

    // The page of the video: the server writes it, with the player of its aula version. Only the app shows it in a frame.
    for view in ["", "article/", "slides/"] {
        let page = install.read(&format!("/acme/v/{link_id}/{main}/bonds/{view}")).await;
        assert_eq!(
            page.body,
            format!(
                "<html><head><base href=\"http://app.test/aula-npm/1.9.0/\">\
                 <script id=\"aula-start\" type=\"application/json\">\
                 {{\"app\":\"http://app.test\",\"files\":\"http://app.test/acme/v/{link_id}/{main}/\",\"player\":{{\"of the player\":\"bonds\"}}}}\
                 </script><title>full</title></head></html>"
            )
        );
        assert_eq!(page.header("content-type"), Some("text/html; charset=utf-8"));
        assert_eq!(page.header("content-security-policy"), Some("frame-ancestors 'self'"));
        assert_eq!(page.header("x-content-type-options"), Some("nosniff"));
    }

    // The player asks for a sound in parts.
    let sound = format!("/acme/v/{link_id}/{main}/a1-sound");
    let part = install.part(&sound, "1-3").await;
    assert_eq!((part.status, &*part.body), (StatusCode::PARTIAL_CONTENT, "oun"));
    assert_eq!(part.header("content-range"), Some("bytes 1-3/5"));
    let past = install.part(&sound, "5-9").await;
    assert_eq!(past.status, StatusCode::RANGE_NOT_SATISFIABLE);
    for answer in [part, past] {
        assert_eq!(answer.header("x-robots-tag"), Some("noindex"));
    }
    for name in ["c3-sound", "none"] {
        let path = format!("/acme/v/{link_id}/{main}/{name}");
        assert_eq!(install.part(&path, "1-3").await, install.read(&path).await, "{name}");
    }

    // The player for a page of another site: the lite player, in an opaque origin.
    let embed = install.read(&format!("/acme/embed/{link_id}")).await;
    assert_eq!(
        embed.body,
        format!(
            "<html><head><base href=\"http://app.test/aula-npm/1.9.0/\">\
             <script id=\"aula-start\" type=\"application/json\">\
             {{\"app\":\"http://app.test\",\"files\":\"http://app.test/acme/v/{link_id}/{main}/\",\"player\":{{\"of the player\":\"bonds\"}},\"fills\":true}}\
             </script><title>aula</title></head></html>"
        )
    );
    let headers: HashMap<_, _> = embed
        .headers
        .iter()
        .map(|(name, value)| (name.as_str(), value.to_str().unwrap()))
        .collect();
    let size = embed.body.len().to_string();
    assert_eq!(
        headers,
        HashMap::from([
            ("content-type", "text/html; charset=utf-8"),
            ("content-length", &*size),
            (
                "content-security-policy",
                "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; frame-ancestors *"
            ),
            ("cross-origin-resource-policy", "cross-origin"),
            ("cache-control", "private, no-store"),
            ("x-robots-tag", "noindex"),
        ])
    );
    // Some browsers ask before a range. The answer is the same for each link id.
    let none = format!("/acme/v/{}/{main}/a1-sound", "A".repeat(22));
    let asked = install.stranger(Method::OPTIONS, &sound).await;
    assert_eq!(asked.header("access-control-allow-headers"), Some("range"));
    assert_eq!(asked, install.stranger(Method::OPTIONS, &none).await);

    // The site of a draft or of no build, and a site with no sign-in.
    for site in [&*finance.draft_site, "none"] {
        assert_eq!(
            install.read(&format!("/acme/v/{link_id}/{site}/bonds/")).await.status,
            StatusCode::NOT_FOUND
        );
    }
    for path in ["bonds/", "bonds/a1-sound"] {
        let answer = install.read(&format!("/acme/s/{main}/{path}")).await;
        assert_eq!(answer.status, StatusCode::FORBIDDEN, "{path}");
    }

    // The links with an address, each other page and each action.
    for path in finance.closed() {
        install.closed(&path).await;
    }
    for action in actions().iter().filter(|action| *action != SHOW) {
        install.closed_action(action).await;
    }
    // Git and the MCP server give what they give when the project is private.
    assert_eq!(closed, install.others().await);
    for answer in closed {
        assert!(
            answer.status == StatusCode::UNAUTHORIZED
                || answer.body.contains("ERR the aula-cloud token"),
            "{answer:?}"
        );
    }

    // The stranger wrote nothing, and started no work.
    assert_eq!(install.rows().await, before);
}

/// The files of a build are on the origin of the app: a browser runs none of them.
#[tokio::test(flavor = "multi_thread")]
async fn each_answer_at_a_path_of_a_build_runs_nothing() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    finance.set("public-unlisted").await;
    let (link_id, main) = (finance.link_id("bonds").await, &*finance.site);
    let card = install.card("ana").await;
    let card = card.strip_prefix("http://app.test").unwrap();
    let safe = async |method: Method, path: &str, asked: (&str, &str), status: StatusCode| {
        let request = Request::builder().method(method).uri(path).header(header::HOST, APP);
        let answer =
            install.answered(request.header(asked.0, asked.1).body(Body::empty()).unwrap());
        let answer = answer.await;
        assert_eq!(answer.status, status, "{path}: {answer:?}");
        let policy = answer.header("content-security-policy");
        assert_eq!(policy, Some("sandbox; default-src 'none'"), "{path}: {answer:?}");
        assert_eq!(answer.header("x-content-type-options"), Some("nosniff"), "{path}");
        answer
    };
    let cookie = ("cookie", "aula-session=ana");
    let roots =
        [format!("/acme/v/{link_id}/{main}/"), format!("/acme/s/{main}/bonds/"), card.to_owned()];
    for root in &roots {
        let svg = format!("{root}a1-art.svg");
        let answer = safe(Method::GET, &svg, cookie, StatusCode::OK).await;
        assert_eq!(answer.header("content-type"), Some("image/svg+xml"));
        assert_eq!(answer.body, PICTURE_WITH_SCRIPT);
        let mix = format!("{root}a1-sound");
        let mix = safe(Method::GET, &mix, cookie, StatusCode::OK).await;
        assert_eq!(mix.header("content-type"), Some("application/octet-stream"));
        safe(Method::HEAD, &svg, cookie, StatusCode::OK).await;
        safe(Method::GET, &format!("{root}none"), cookie, StatusCode::NOT_FOUND).await;
        safe(Method::POST, &svg, cookie, StatusCode::METHOD_NOT_ALLOWED).await;
    }
    // Each root but `/s/` opens with no cookie.
    let [with_key, signed, with_token] = &roots;
    for root in [with_key, with_token] {
        let svg = format!("{root}a1-art.svg");
        safe(Method::GET, &svg, ("range", "bytes=1-3"), StatusCode::PARTIAL_CONTENT).await;
        safe(Method::GET, &svg, ("range", "bytes=999-"), StatusCode::RANGE_NOT_SATISFIABLE).await;
        safe(Method::GET, &svg, ("if-none-match", "*"), StatusCode::NOT_MODIFIED).await;
        safe(Method::OPTIONS, &svg, ("origin", "null"), StatusCode::NO_CONTENT).await;
    }
    let none = ("cookie", "none=none");
    safe(Method::GET, signed, none, StatusCode::FORBIDDEN).await;
    let wrong = format!("/acme/card/wrong/s/{main}/bonds/");
    safe(Method::GET, &wrong, none, StatusCode::FORBIDDEN).await;
    for root in &roots {
        let picture = safe(Method::GET, &format!("{root}{PICTURE}"), cookie, StatusCode::OK).await;
        assert_eq!((picture.header("content-type"), &*picture.body), (Some("image/png"), "png"));
    }

    // The server fails.
    install.sql("DROP TABLE builds, sign_ins CASCADE").await;
    for root in &roots {
        let svg = format!("{root}a1-art.svg");
        safe(Method::GET, &svg, cookie, StatusCode::INTERNAL_SERVER_ERROR).await;
    }
}

/// A URL of a file names its video, for each of the three keys. `bonds` has `a1-bell-01234567.wav`, and `loans` of the same site has
/// `c3-bell-01234567.wav`.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_opens_only_at_the_url_of_its_video() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    finance.set("public-unlisted").await;
    let (link_id, main) = (finance.link_id("bonds").await, &*finance.site);
    let status = async |path: &str, cookie: &str| {
        let request = Request::builder().uri(path).header(header::HOST, APP);
        let request = request.header(header::COOKIE, cookie).body(Body::empty()).unwrap();
        install.answered(request).await.status.as_u16()
    };
    let card = install.card("ana").await;
    let card = card.strip_prefix("http://app.test").unwrap().strip_suffix("bonds/").unwrap();
    let signed = "aula-session=ana";
    // The site of a signed-in person and of a card: each video at its own URL.
    for (root, cookie) in [(&*format!("/acme/s/{main}/"), signed), (card, "")] {
        for (path, expected) in [
            ("bonds/a1-bell-01234567.wav", 200),
            ("loans/c3-bell-01234567.wav", 200),
            ("bonds/c3-bell-01234567.wav", 404),
            ("loans/a1-bell-01234567.wav", 404),
            ("none/a1-bell-01234567.wav", 404),
            ("a1-bell-01234567.wav", 404),
        ] {
            assert_eq!(status(&format!("{root}{path}"), cookie).await, expected, "{root}{path}");
        }
    }
    // The key of one site, and no key.
    let draft = &finance.draft_site;
    let other = format!("{}bonds/a1-bell-01234567.wav", card.replace(main, draft));
    assert_eq!(status(&other, "").await, 403);
    assert_eq!(status(&format!("/acme/s/{main}/bonds/a1-bell-01234567.wav"), "").await, 403);
    // A link id is of one video of a published version, also for a person who can read the project.
    for (path, expected) in [
        (format!("{main}/a1-bell-01234567.wav"), 200),
        (format!("{main}/c3-bell-01234567.wav"), 404),
        (format!("{main}/bonds/a1-bell-01234567.wav"), 404),
        (format!("{main}/loans/c3-bell-01234567.wav"), 404),
        (format!("{draft}/a1-bell-01234567.wav"), 404),
    ] {
        for cookie in ["", signed] {
            assert_eq!(
                status(&format!("/acme/v/{link_id}/{path}"), cookie).await,
                expected,
                "{path}"
            );
        }
    }
    finance.set("private").await;
    assert_eq!(status(&format!("/acme/v/{link_id}/{main}/a1-bell-01234567.wav"), "").await, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_home_page_of_a_stranger_is_the_same_for_each_install() {
    let (empty, finance) = (Install::new().await, Finance::new().await);
    let install = &finance.install;
    let expected = empty.read("/acme").await;
    assert_eq!(expected.status, StatusCode::OK);
    assert_eq!(expected.header("x-robots-tag"), Some("noindex"));
    assert_eq!(expected.header("set-cookie"), None);
    assert!(expected.body.contains(r#""component":"Welcome""#), "{expected:?}");
    let before = install.rows().await;
    assert_eq!(install.read("/acme").await, expected, "a private project");
    assert_eq!(install.rows().await, before);
    finance.set("public-unlisted").await;
    assert_eq!(install.read("/acme").await, expected, "a public, unlisted project");

    // A signed-in person has the projects at the same path.
    let visit = [("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
    let page = install.send("/acme", &visit).await.into_body();
    let page: Value = serde_json::from_slice(&to_bytes(page, usize::MAX).await.unwrap()).unwrap();
    assert_eq!(page["props"]["signIn"], "/login?next=%2Facme");
    assert_eq!(install.page("/acme").await.0, "Videos");
}

/// The table "Who can open what" of `docs/contracts/public-urls.md`, one row for each kind of link.
#[tokio::test(flavor = "multi_thread")]
async fn each_link_opens_for_who_the_contract_says() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    let (link_id, main) = (finance.link_id("bonds").await, &finance.main);
    let video = format!("/acme/v/{link_id}");
    let (embed, file) =
        (format!("/acme/embed/{link_id}"), format!("/acme/v/{link_id}/{}/bonds/", finance.site));
    let (project, playlist) = ("/acme/projects/finance", "/acme/projects/finance/playlists/money");
    let others = finance.closed();
    let others = others.iter().filter(|path| ![project, playlist].contains(&&***path));
    let others: Vec<_> = others.filter(|path| path.starts_with(project)).collect();
    assert!(others.len() > 15, "{others:?}");
    for visibility in ["private", "public-unlisted", "public-listed"] {
        finance.set(visibility).await;
        let (public, listed) = (visibility != "private", visibility == "public-listed");

        // The published video: a person gets the page of the app, with the issues.
        for person in ["ana", "bruno"] {
            let (component, props) = install.page_of(person, &video).await;
            assert_eq!(component, "Video", "{visibility}");
            assert_eq!(props["issues"][0]["text"], "Too fast.", "{visibility}");
            assert_eq!(props["bar"]["up"]["project"], "finance", "{visibility}");
            assert_eq!(props["playlist"]["title"], "Money", "{visibility}");
            assert_eq!(props["share"]["link"], format!("http://app.test{video}"), "{visibility}");
        }
        if public {
            let (component, props) = install.page_of("none", &video).await;
            assert_eq!((&*component, &props["head"]["title"]), ("Watch", &json!("Bonds")));
            assert_eq!(props["playlist"].is_null(), !listed, "{visibility}");
            assert_eq!(props["next"].is_null(), !listed, "{visibility}");
            let robots = install.read(&video).await;
            assert_eq!(robots.header("x-robots-tag").is_none(), listed, "{visibility}");
        } else {
            install.closed(&video).await;
        }

        // The player for another site and the files: the same with a sign-in.
        for path in [&embed, &file] {
            let status = if public { StatusCode::OK } else { StatusCode::NOT_FOUND };
            assert_eq!(install.read(path).await.status, status, "{visibility} {path}");
            assert_eq!(install.get(path).await.0, status, "{visibility} {path}");
        }

        // The project and its playlist.
        for (path, app, of_stranger) in
            [(project, "Project", "ListedProject"), (playlist, "Playlist", "ListedPlaylist")]
        {
            assert_eq!(install.page(path).await.0, app, "{visibility}");
            if listed {
                assert_eq!(install.page_of("none", path).await.0, of_stranger);
            } else {
                install.closed(path).await;
            }
        }

        // Each other page of the project, with the video of a commit.
        for path in &others {
            install.closed(path).await;
        }
        let commit = format!("{project}/commit/{main}/videos/bonds");
        assert!(others.contains(&&commit));
        assert_eq!(install.page(&commit).await.0, "Video", "{visibility}");

        // A thing that does not exist: the sign-in, and 404 after it.
        let none = "A".repeat(22);
        for path in [format!("/acme/v/{none}"), "/acme/projects/ghost".to_owned()] {
            install.closed(&path).await;
            assert_eq!(install.get(&path).await.0, StatusCode::NOT_FOUND, "{path}");
        }
        assert_eq!(install.get(&format!("/acme/embed/{none}")).await.0, StatusCode::NOT_FOUND);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_stays_and_opens_only_a_published_video_of_a_public_project() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let first = &*finance.site;
    let link_id = finance.link_id("bonds").await;
    let link = format!("/acme/v/{link_id}");
    let (_, props) = install.page(&link).await;
    let url = format!("http://app.test{link}");
    assert_eq!(props["link"], link);
    assert_eq!(props["share"], json!({ "link": url, "embed": null, "visibility": "private" }));
    let commit = format!("/acme/projects/finance/commit/{}/videos/bonds", finance.main);
    assert_eq!(install.page(&commit).await.1["share"], json!(null));

    finance.set("public-unlisted").await;
    assert_eq!(finance.link_id("bonds").await, link_id);
    let page = format!("/acme/v/{link_id}/{first}/bonds/");
    let code = format!(
        "<iframe src=\"http://app.test/acme/embed/{link_id}\" style=\"width:100%;aspect-ratio:16/9;border:0\" \
         allow=\"autoplay *; fullscreen *\" allowfullscreen title=\"Bonds\"></iframe>"
    );
    let share = json!({ "link": url, "embed": code, "visibility": "public-unlisted" });
    assert_eq!(install.page(&link).await.1["share"], share);
    assert_eq!(install.read(&link).await.status, StatusCode::OK);
    finance.set("private").await;
    install.requires_no_video(&link_id, first).await;
    finance.set("public-unlisted").await;
    assert_eq!(install.read(&link).await.status, StatusCode::OK);

    // Another address.
    let (renamed, money) = (install.project("finance").await, Address::parse("money").unwrap());
    install.server.rename_project(&renamed, "Money", &money, &ana()).await.unwrap();
    assert_eq!(finance.link_id("bonds").await, link_id);
    assert_eq!(install.read(&link).await.status, StatusCode::OK);
    let finance_again = Address::parse("finance").unwrap();
    install.server.rename_project(&renamed, "finance", &finance_again, &ana()).await.unwrap();

    // The next version: the link plays it, and a person who watches the first one continues.
    let chapters = json!([chapter("one", "a")]);
    let second =
        publish(install, &finance.project, "ana/more-bonds", &finance.draft, Some(&finance.main))
            .await;
    install.passed("main", &second, "2026-12-04T10:00:00.000Z", chapters.clone()).await;
    install.gives_site(&finance.project, &second, true).await;
    assert_eq!(finance.link_id("bonds").await, link_id);
    let answer = install.read(&link).await;
    let site = format!("/acme/v/{link_id}/{}/", install.site_of(&second).await);
    assert!(answer.body.contains(&format!("{site}bonds/")), "{answer:?}");
    assert!(install.read(&format!("/acme/embed/{link_id}")).await.body.contains(&site));
    for path in ["bonds/", "a1-sound"] {
        assert_eq!(
            install.read(&format!("/acme/v/{link_id}/{first}/{path}")).await.status,
            StatusCode::OK
        );
    }

    // A version with no such video closes its link and its files. The other video stays open.
    let loans = finance.link_id("loans").await;
    let draft = install.commit("ana/no-bonds", "third").await;
    let third = publish(install, &finance.project, "ana/no-bonds", &draft, Some(&second)).await;
    install.passed("main", &third, "2026-12-05T10:00:00.000Z", chapters).await;
    install.gives_site(&finance.project, &third, false).await;
    install.requires_no_video(&link_id, first).await;
    assert_eq!(install.read(&page).await.status, StatusCode::NOT_FOUND);
    assert_eq!(install.read(&format!("/acme/v/{loans}")).await.status, StatusCode::OK);

    install.sql("UPDATE projects SET archived_by = 'ana', archived_at = '2026-12-04'").await;
    install.requires_no_video(&loans, &install.site_of(&third).await).await;
    install.requires_no_video(&link_id, first).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn anyone_sees_the_published_videos_of_a_listed_project_and_nothing_else() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let (project, playlist) = ("/acme/projects/finance", "/acme/projects/finance/playlists/money");
    let listed = [project, playlist];
    assert_eq!(install.page(project).await.1["project"]["share"], json!(null));
    finance.set("public-listed").await;
    let (link_id, other) = (finance.link_id("bonds").await, finance.link_id("loans").await);
    let before = install.rows().await;

    // The pages: the data of each one, whole.
    let bar = install.page_of("none", &format!("/acme/v/{link_id}")).await.1["bar"].clone();
    let video = |site: &str, id: &str, title: &str, link_id: &str| {
        json!({
            "video": id, "title": title, "description": null, "chapters": 1, "seconds": 7.0,
            "link": format!("/acme/v/{link_id}"), "still": format!("/acme/v/{link_id}/{site}/{PICTURE}"),
        })
    };
    let videos = json!([
        video(&finance.site, "bonds", "Bonds", &link_id),
        video(&finance.site, "loans", "How loans work", &other)
    ]);
    let (component, props) = install.page_of("none", project).await;
    assert_eq!(component, "ListedProject");
    let playlists = json!([{ "title": "Money", "description": "On money.", "link": playlist, "videos": videos }]);
    let head = json!({ "title": "finance", "description": "On finance." });
    let data =
        json!({ "org": "acme", "address": "finance", "name": "finance", "playlists": playlists });
    assert_eq!(props, json!({ "errors": {}, "bar": bar, "head": head, "project": data }));
    let (component, props) = install.page_of("none", playlist).await;
    assert_eq!(component, "ListedPlaylist");
    let mut below = bar.clone();
    below["up"] = json!({ "project": "finance", "href": project, "level": null });
    let head = json!({ "title": "Money", "description": "On money." });
    assert_eq!(props, json!({ "errors": {}, "bar": below, "head": head, "videos": videos }));
    let (_, props) = install.page_of("none", &format!("/acme/v/{link_id}")).await;
    let place = json!({ "title": "Money", "href": playlist, "position": 1, "count": 2 });
    assert_eq!(props["playlist"], place);
    assert_eq!(
        props["next"],
        json!({ "title": "How loans work", "link": format!("/acme/v/{other}") })
    );
    assert_eq!(install.page_of("none", &format!("/acme/v/{other}")).await.1["next"], json!(null));

    // A search engine finds the pages. It does not find the player alone.
    for path in [project, playlist, &format!("/acme/v/{link_id}")] {
        let answer = install.read(path).await;
        assert_eq!((answer.status, answer.header("x-robots-tag")), (StatusCode::OK, None));
        assert_eq!(answer.header("set-cookie"), None);
        assert!(answer.body.starts_with("<html><title data-inertia=\"\">"), "{}", answer.body);
    }
    let html = install.read(playlist).await.body;
    assert!(html.contains("<title data-inertia=\"\">Money</title>"), "{html}");
    assert!(html.contains("<meta name=\"description\" content=\"On money.\""), "{html}");
    let frame = format!("/acme/v/{link_id}/{}/bonds/", &*finance.site);
    assert_eq!(install.read(&frame).await.header("x-robots-tag"), Some("noindex"));

    // The picture of the published version opens, and that of the draft does not. All else is closed.
    let picture = |name: &str| format!("/acme/v/{link_id}/{}/{name}", finance.site);
    assert_eq!(install.read(&picture(PICTURE)).await.body, "png");
    let missing = install.read(&picture("none")).await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    assert_eq!(install.read(&picture(&finance.of_draft)).await, missing);
    let missing = install.read("/acme/projects/finance/playlists/none").await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    for path in finance.closed() {
        if !listed.contains(&&*path) {
            install.closed(&path).await;
        }
    }
    assert_eq!(install.rows().await, before);

    // A person who is signed in sees the pages of today, with the link to share.
    let (component, props) = install.page(project).await;
    let share = json!({ "link": "http://app.test/acme/projects/finance", "embed": null, "visibility": "public-listed" });
    assert_eq!((&*component, &props["project"]["share"]), ("Project", &share));
    let (component, props) = install.page(playlist).await;
    let share = json!({ "link": format!("http://app.test{playlist}"), "embed": null, "visibility": "public-listed" });
    assert_eq!((&*component, &props["share"]), ("Playlist", &share));

    // An old address goes to the main one.
    let (renamed, money) = (install.project("finance").await, Address::parse("money").unwrap());
    install.server.rename_project(&renamed, "finance", &money, &ana()).await.unwrap();
    let answer = install.read(playlist).await;
    let main = Some("/acme/projects/money/playlists/money");
    assert_eq!((answer.status, answer.header("location")), (StatusCode::SEE_OTHER, main));
    finance.set("public-unlisted").await;
    install.closed(playlist).await;
    finance.set("public-listed").await;
    let address = Address::parse("finance").unwrap();
    install.server.rename_project(&renamed, "finance", &address, &ana()).await.unwrap();

    // The next version has no `bonds`.
    let draft = install.commit("ana/no-bonds", "third").await;
    let next =
        publish(install, &finance.project, "ana/no-bonds", &draft, Some(&finance.main)).await;
    install.passed("main", &next, "2026-12-05T10:00:00.000Z", json!([chapter("one", "a")])).await;
    install.gives_site(&finance.project, &next, false).await;
    let (_, props) = install.page_of("none", playlist).await;
    assert_eq!(
        props["videos"],
        json!([video(&install.site_of(&next).await, "loans", "How loans work", &other)])
    );

    // The pages close at the next request.
    for visibility in ["public-unlisted", "private"] {
        finance.set(visibility).await;
        for path in listed {
            install.closed(path).await;
        }
    }
    finance.set("public-listed").await;
    install.sql("UPDATE projects SET archived_by = 'ana', archived_at = '2026-12-04'").await;
    for path in listed {
        install.closed(path).await;
    }
}

impl Finance {
    /// Makes the listed project `address`, with the published version of `finance`. Each video has a link id of its own.
    async fn copy(&self, address: &str) {
        self.copies("acme", address, |id| {
            let link_id = format!("{:x}", Sha256::digest(format!("{address}{id}")));
            Some(link_id[..22].to_owned())
        })
        .await;
    }

    /// Makes the listed project `address` in `org`, with the published version of `finance`. `link_id` gives the new link
    /// id of a video, or `None` for the one of `finance`. The answer is the id of the site.
    pub async fn copies(
        &self,
        org: &str,
        address: &str,
        link_id: impl Fn(&str) -> Option<String>,
    ) -> String {
        let install = &self.install;
        let org = install.server.org(org).await.id;
        let new = Address::parse(address).unwrap();
        assert!(
            install.server.create_project(&org, &new, address, Actor::web(&ana())).await.unwrap()
        );
        let project = install.server.store.owner(&org, address).await.unwrap();
        let id = project.and_then(Owner::open).unwrap().id.clone();
        let repositories = install.git_build.settings.repositories();
        let bare = |key: &str| repositories.join(format!("{key}.git"));
        let to = bare(id.key());
        git(&bare(self.project.as_str()), &["push", "-q", to.to_str().unwrap(), "main:main"]);
        let mut site = install.server.site(&self.site).await.unwrap().unwrap();
        site.project = id.key().to_owned();
        for video in &mut site.videos {
            if let Some(new) = link_id(&video.id) {
                video.link_id = new;
            }
        }
        let of_build = install.keeps(SITES, &site).await;
        sqlx::query(
            r#"WITH old AS (
                 SELECT branch, builds."commit", subject, runs.*
                 FROM builds JOIN tasks ON tasks.id = builds.task JOIN runs ON runs.task = tasks.id
                   JOIN versions ON versions.project = tasks.project AND source = builds."commit"
                 WHERE tasks.project = $2 AND versions."commit" = $3
               ), new AS (
                 INSERT INTO tasks (project, kind, key) SELECT $1, 'build', $1 || '@' || "commit" FROM old RETURNING id
               ), build AS (
                 INSERT INTO builds (task, branch, "commit", subject, site)
                 SELECT new.id, branch, "commit", subject, $4 FROM old, new
               )
               INSERT INTO runs (task, asked_by, platform, state, report, created_at, ended_at)
               SELECT new.id, asked_by, platform, state, report, created_at, ended_at FROM old, new"#,
        )
        .bind(id.key())
        .bind(self.project.as_str())
        .bind(&self.main)
        .bind(&of_build)
        .execute(&install.server.store.database)
        .await
        .unwrap();
        for copy in [
            r#"INSERT INTO drafts (project, branch, name, closed_at, closed_by)
               SELECT $1, branch, name, closed_at, closed_by
               FROM drafts JOIN versions ON versions.project = drafts.project AND draft = branch
               WHERE drafts.project = $2 AND "commit" = $3"#,
            r#"INSERT INTO revisions (project, branch, number, "commit", subject, pushed_by, pushed_at)
               SELECT $1, branch, revisions.number, revisions."commit", subject, pushed_by, pushed_at
               FROM revisions JOIN versions ON versions.project = revisions.project AND draft = branch
               WHERE revisions.project = $2 AND versions."commit" = $3"#,
            r#"INSERT INTO versions (project, number, "commit", draft, source, title, published_by, published_at, summary)
               SELECT $1, number, "commit", draft, source, title, published_by, published_at, summary
               FROM versions WHERE project = $2 AND "commit" = $3"#,
        ] {
            sqlx::query(copy)
                .bind(id.key())
                .bind(self.project.as_str())
                .bind(&self.main)
                .execute(&install.server.store.database)
                .await
                .unwrap();
        }
        let mut database = install.server.store.database.acquire().await.unwrap();
        take_link_ids(&mut database, &id, &site).await.unwrap().unwrap();
        of_build
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_home_page_of_a_stranger_has_the_listed_projects_with_a_published_video() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let show =
        async |cursor: Value| install.act_of("none", SHOW, json!({ "cursor": cursor })).await;
    let welcome = install.read("/acme").await;

    // With no project to show: nothing is published in `nothing`, and `finance` is private or unlisted.
    install.create("nothing").await;
    install.sql("UPDATE projects SET visibility = 'public-listed' WHERE name = 'nothing'").await;
    for visibility in ["private", "public-unlisted"] {
        finance.set(visibility).await;
        assert_eq!(install.read("/acme").await, welcome, "{visibility}");
        assert_eq!(show(json!(null)).await.1["component"], "Welcome");
    }

    // One project: the data of the page, whole.
    finance.set("public-listed").await;
    let link = format!("/acme/v/{}", finance.link_id("bonds").await);
    let bar = install.page_of("none", &link).await.1["bar"].clone();
    let before = install.rows().await;
    let (_, props) = install.page_of("none", "/acme/projects/finance").await;
    let project = props["project"].clone();
    assert_eq!(project["playlists"][0]["videos"].as_array().unwrap().len(), 2);
    let description = "Narrated videos that anyone can watch.";
    let home = |projects: Value| {
        json!({
            "errors": {}, "bar": bar, "org": "acme", "projects": projects,
            "head": { "title": "aula-cloud", "description": description },
        })
    };
    let one = home(json!({
        "items": [project], "total": 1, "start": 0, "size": 10, "previousCursor": null, "nextCursor": null,
    }));
    assert_eq!(install.page_of("none", "/acme").await, ("ListedHome".to_owned(), one.clone()));
    let answer = install.read("/acme").await;
    assert_eq!((answer.status, answer.header("x-robots-tag")), (StatusCode::OK, None));
    assert_eq!(answer.header("set-cookie"), None);
    assert!(answer.body.contains("<title data-inertia=\"\">aula-cloud</title>"), "{answer:?}");
    let meta = format!("<meta name=\"description\" content=\"{description}\"");
    assert!(answer.body.contains(&meta), "{answer:?}");

    // The action shows the same page, at the URL of the home page. The other actions are closed.
    let (status, page) = show(json!(null)).await;
    assert_eq!((status, &page["url"], &page["props"]), (StatusCode::OK, &json!("/acme"), &one));
    for cursor in ["1", "10", "none", ""] {
        let (status, page) = show(json!(cursor)).await;
        assert_eq!((status, &page["component"]), (StatusCode::BAD_REQUEST, &json!("Error")));
        let message = page["props"]["message"].as_str().unwrap();
        assert!(message.contains("is not of this list"), "{message}");
    }
    for action in actions().iter().filter(|action| *action != SHOW) {
        install.closed_action(action).await;
    }
    assert_eq!(install.rows().await, before);
    assert_eq!(install.page("/acme").await.0, "Videos");

    // Two pages: 11 projects to show, and 3 more that are not.
    for n in 10..23 {
        finance.copy(&format!("p{n}")).await;
    }
    install
        .sql(
            "UPDATE projects SET visibility = 'public-listed' WHERE name LIKE 'p%';
             UPDATE projects SET visibility = 'private' WHERE name = 'p10';
             UPDATE projects SET visibility = 'public-unlisted' WHERE name = 'p11';
             UPDATE projects SET archived_by = 'ana', archived_at = '2026-12-04' WHERE name = 'p12'",
        )
        .await;
    let names = |page: &Value| -> Vec<String> {
        let items = page["items"].as_array().unwrap().iter();
        items.map(|item| item["name"].as_str().unwrap().to_owned()).collect()
    };
    let (_, props) = install.page_of("none", "/acme").await;
    let mut first = vec!["finance".to_owned()];
    first.extend((13..22).map(|n| format!("p{n}")));
    assert_eq!(names(&props["projects"]), first);
    assert_eq!(props["projects"]["nextCursor"], "10");
    let (_, last) = install.page_of("none", "/acme/projects/p22").await;
    let second = home(json!({
        "items": [last["project"]], "total": 11, "start": 10, "size": 10, "previousCursor": "0", "nextCursor": null,
    }));
    assert_eq!(show(json!("10")).await.1["props"], second);
    assert_eq!(show(json!("0")).await.1["props"], props);

    // With no project again, the first page is back.
    install.sql("UPDATE projects SET visibility = 'private'").await;
    assert_eq!(install.read("/acme").await, welcome);
    assert_eq!(show(json!(null)).await.1["component"], "Welcome");
}

/// Each signed-in person opens the settings and changes the name and the address. The rest is for an admin.
#[tokio::test(flavor = "multi_thread")]
async fn the_settings_of_a_project() {
    const PAGE: &str = "/acme/projects/finance/settings";
    let install = Install::new().await;
    install.create("finance").await;
    install.sign_in("bruno").await;
    for (person, level) in [("ana", "admin"), ("bruno", "write")] {
        let (component, props) = install.page_of(person, PAGE).await;
        assert_eq!((&*component, &props["bar"]["level"]), ("ProjectSettings", &json!(level)));
        assert_eq!(props["app"], "http://app.test/acme");
        assert_eq!(props["project"]["visibility"], "private");
    }

    // With no sign-in, the answer is that of a project that does not exist, also when the project is listed.
    let set =
        |visibility: &str| json!({ "address": "finance", "visibility": visibility, "back": PAGE });
    let archive = |address: &str| json!({ "address": address });
    install.closed(PAGE).await;
    let listed = install.act("project/visibility", set("public-listed")).await;
    assert_eq!(listed, (StatusCode::SEE_OTHER, json!(PAGE)));
    install.closed(PAGE).await;
    install.closed("/acme/projects/ghost/settings").await;

    for (action, body) in
        [("project/visibility", set("private")), ("project/archive", archive("finance"))]
    {
        let (status, _) = install.act_of("bruno", action, body).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{action}");
    }
    let (_, props) = install.page_of("bruno", PAGE).await;
    assert_eq!(props["project"]["visibility"], "public-listed");
    let rename =
        json!({ "address": "finance", "name": "Money", "newAddress": "money", "back": PAGE });
    let renamed = install.act_of("bruno", "project/rename", rename).await;
    assert_eq!(renamed, (StatusCode::SEE_OTHER, json!(PAGE)));

    // The page of the old address goes to that of the new one.
    let moved = install.send(PAGE, &[("cookie", "aula-session=bruno")]).await;
    assert_eq!(moved.headers().get(header::LOCATION).unwrap(), "/acme/projects/money/settings");
    let (_, props) = install.page_of("bruno", "/acme/projects/money/settings").await;
    assert_eq!(
        (&props["project"]["name"], &props["project"]["address"]),
        (&json!("Money"), &json!("money"))
    );
    let archived = install.act("project/archive", archive("money")).await;
    assert_eq!(archived, (StatusCode::SEE_OTHER, json!("/acme")));
    assert_eq!(install.get("/acme/projects/money/settings").await.0, StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_makes_a_project_public() {
    let install = Install::new().await;
    install.create("finance").await;
    install.sign_in("bruno").await;
    let body = |visibility: &str| json!({ "address": "finance", "visibility": visibility, "back": "/acme/projects/finance" });
    let (status, page) =
        install.act_of("bruno", "project/visibility", body("public-unlisted")).await;
    let why = json!("Only an admin can change who watches a project.");
    assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &why));
    assert_eq!(
        install.page("/acme/projects/finance").await.1["project"]["visibilitySet"],
        json!(null)
    );

    // The second request changes nothing: it has no row of the activity.
    for visibility in ["public-unlisted", "public-unlisted", "public-listed", "private"] {
        let before = install.page("/acme/projects/finance").await.1["project"].take();
        let changed = install.act("project/visibility", body(visibility)).await;
        assert_eq!(changed, (StatusCode::SEE_OTHER, json!("/acme/projects/finance")));
        let after = install.page("/acme/projects/finance").await.1["project"].take();
        assert_eq!(after["visibility"], visibility);
        if before["visibility"] == visibility {
            assert_eq!(before, after);
        } else {
            assert_eq!(after["visibilitySet"]["person"], ANA);
        }
    }
    let (_, props) = install.page("/acme/activity").await;
    let rows = props["activity"]["items"].as_array().unwrap();
    let texts: Vec<_> = rows.iter().map(|row| row["text"].as_str().unwrap()).collect();
    assert_eq!(
        texts,
        [
            "made the project finance private",
            "made the project finance public, listed",
            "made the project finance public, unlisted",
            "created the project finance"
        ]
    );
}
