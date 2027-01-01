//! The pages and the actions of an install, with no build.

use aula_cloud_rules::Right;
use std::fs;
use std::future::ready;
use std::iter;
use std::num::NonZeroU32;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};

use aula_cloud_git::NewVersion;
use aula_cloud_git_build::{By, GitBuild, take_link_ids};
use aula_cloud_rules::git::{CommitId, RepositoryId};
use aula_cloud_rules::s2s::OneCommit;
use aula_cloud_rules::sites::SiteFile;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::iso;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Address, Project, ProjectId, lock};
use aula_cloud_store::settings::Settings;
use aula_cloud_store::stored::{REPORTS, SITES};
use aula_contract::{NarrationLanguage, PLAYS, TEXTS};
use axum::body::{Body, to_bytes};
use axum::extract;
use axum::http::{Request, Response, StatusCode, header};
use axum::middleware::map_request;
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use tower::ServiceExt as _;
use url::Url;

use crate::builds::tests::{ended, git_config, git_limits, limits, origin, run_of, secrets};
use crate::config::Config;
use crate::orgs::tests::{CARL, MARIA};
use crate::server::{Server, router};
use crate::web_app::WebApp;
use aula_cloud_git_build::test_support::{self as support, SOON, until};
use aula_cloud_store::test_support::bucket::{TestBucket, place};
use aula_cloud_store::test_support::database::Databases;

/// The URL `page` with `cursor`, or with none for null.
fn at(page: &str, cursor: &Value) -> String {
    let mut url = Url::parse("http://app.test").unwrap().join(page).unwrap();
    if let Some(cursor) = cursor.as_str() {
        url.query_pairs_mut().append_pair("cursor", cursor);
    }
    url[url::Position::BeforePath..].to_owned()
}

mod archived;
mod changes;
mod code;
mod downloads;
mod faults;
mod git;
mod home_lists;
mod install_admin_panel;
mod link_ids;
mod narration;
mod narration_urls;
mod newest_version;
mod orgs;
mod parents;
mod person_settings;
mod rollout;
mod root_page;
mod routes;
mod search;
mod strangers;
mod tools;

use strangers::PICTURE;

pub struct Install {
    pub server: Arc<Server>,
    git_build: Arc<GitBuild>,
    /// The path of each request to the git + build server.
    calls: Arc<Mutex<Vec<String>>>,
    git_listens: JoinHandle<std::io::Result<()>>,
    folder: TempDir,
    _databases: Databases,
    _bucket: TestBucket,
}

const ANA: &str = "ana@example.com";
const BRUNO: &str = "bruno@example.com";

/// The id of Ana. A test names a person by a word.
pub fn ana() -> PersonId {
    PersonId::of("ana".to_owned())
}

const OF_AULA: &str = "1.10.0";
/// A file of the web app.
const OF_APP: &str = "app-01234567.js";

/// More than each test uses.
const MANY: NonZeroU32 = NonZeroU32::new(1_000_000).unwrap();

fn config(database_url: Url, bucket: &TestBucket, git_build_url: Url) -> Config {
    Config {
        app_url: origin("http://app.test"),
        oidc_issuer_url: "http://issuer.test".to_owned(),
        oidc_client_id: "aula".to_owned(),
        client_secret: "secret".to_owned(),
        install_admins: vec![MARIA.to_owned(), CARL.to_owned()],
        token_signing_secret: "the signing secret of the tests!".to_owned(),
        video_language: NarrationLanguage::En,
        database_url,
        s3: place(&bucket.0),
        secrets: secrets(),
        git_build_url,
        cdn_url: Url::parse(aula_cdn::HOSTED_ORIGIN).unwrap(),
    }
}

/// The web app in `folder`, with one file, `OF_APP`.
fn web_app(folder: &Path, version: &str) -> WebApp {
    fs::create_dir_all(folder.join("app")).unwrap();
    fs::write(folder.join("app").join(OF_APP), "the web app").unwrap();
    WebApp {
        folder: folder.to_owned(),
        version: version.to_owned(),
        commit: "f".repeat(40),
        document: "<html><!--head--><!--page--></html>".to_owned(),
        message: "<!--message-->\n".to_owned(),
        card: String::new(),
    }
}

/// Puts the page of the draft in `back` of an action on a draft that has no `back`.
pub fn from_its_page(path: &str, body: &mut Value) {
    if path.starts_with("draft/") && body["back"].is_null() {
        let [address, branch] = ["address", "branch"].map(|name| body[name].as_str().unwrap());
        body["back"] = json!(format!("/acme/projects/{address}/drafts/{branch}"));
    }
}

/// The text of a row of an activity.
fn text_of_action(row: &Value) -> String {
    let text = &row["text"];
    [&text["before"], &text["link"]["name"], &text["after"]]
        .map(|part| part.as_str().unwrap_or_default())
        .concat()
}

impl Install {
    async fn new() -> Self {
        Self::with(|_| ()).await
    }

    /// An install whose settings `change` changed.
    pub async fn with(change: impl FnOnce(&mut Settings)) -> Self {
        Self::with_config(|_| (), change).await
    }

    /// A new install: it has no organization. Ana signed in.
    async fn with_no_org(change: impl FnOnce(&mut Settings)) -> Self {
        let install = Self::start(|_| (), change).await;
        install.sign_in("ana").await;
        install
    }

    /// An install whose config `of_file` changed, and whose settings `change` changed.
    pub async fn with_config(
        of_file: impl FnOnce(&mut Config),
        change: impl FnOnce(&mut Settings),
    ) -> Self {
        let install = Self::start(of_file, change).await;
        install.server.add_acme(ANA).await;
        install.sign_in("ana").await;
        install
    }

    async fn start(of_file: impl FnOnce(&mut Config), change: impl FnOnce(&mut Settings)) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
        fs::create_dir(folder.path().join("work")).unwrap();
        // Nothing asks it for a build that needs the network.
        let fakes = Url::parse("http://fakes.test").unwrap();
        let database = databases.url("054");
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let url = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let mut config = config(database.clone(), &bucket, url);
        of_file(&mut config);
        let server = Server::open(config, web_app(folder.path(), OF_AULA)).await.unwrap();
        server
            .sets(|settings| {
                limits(10)(settings);
                settings.mcp_tool_calls_per_person_per_hour = NonZeroU32::MIN;
                change(settings);
            })
            .await;
        let of_git = git_config(folder.path(), &fakes, git_limits(), "054", database);
        let git_build = GitBuild::open(of_git, 0).await.unwrap();
        let calls = Arc::<Mutex<Vec<String>>>::default();
        let log = calls.clone();
        let writes = map_request(move |request: extract::Request| {
            log.lock().unwrap().push(request.uri().path().to_owned());
            ready(request)
        });
        let app = aula_cloud_git_build::router(&git_build).unwrap().layer(writes);
        let git_listens = tokio::spawn(async move { axum::serve(listener, app).await });
        let install = Self {
            server,
            git_build,
            git_listens,
            calls,
            folder,
            _databases: databases,
            _bucket: bucket,
        };
        // The number of a run or of a task is a number that no other text has.
        install
            .sql(
                "ALTER TABLE runs ALTER COLUMN id RESTART WITH 700000001;
                  ALTER TABLE tasks ALTER COLUMN id RESTART WITH 800000001",
            )
            .await;
        install
    }

    /// The config of the tests, for another start of the server of this install.
    fn config(&self) -> Config {
        let git_build_url = self.server.config.git_build_url.clone();
        config(self._databases.url("054"), &self._bucket, git_build_url)
    }

    async fn sql(&self, text: &'static str) {
        sqlx::raw_sql(text).execute(&self.server.store.database).await.unwrap();
    }

    /// Signs in a browser of a new person, with the cookie `name`.
    async fn sign_in(&self, name: &str) {
        self.server.add_person(name, &format!("{name}@example.com")).await;
        self.server.add_sign_in(name, Some(name)).await;
    }

    /// Signs in the MCP clients of Ana and Bruno, with the tokens `ana` and `bruno`.
    async fn agent(&self) {
        for name in ["ana", "bruno"] {
            self.server.add_person(name, &format!("{name}@example.com")).await;
            self.server.add_agent(name, name).await;
        }
    }

    fn work(&self) -> std::path::PathBuf {
        self.folder.path().join("work")
    }

    fn git(&self, arguments: &[&str]) -> String {
        git(&self.work(), arguments)
    }

    /// The id of the project that `address` opens.
    /// The number of the run of the first build of a commit of the project at `address`.
    pub async fn run(&self, address: &str, commit: &str) -> i64 {
        run_of(&self.server, &self.id(address).await, commit, 1).await.key()
    }

    async fn id(&self, address: &str) -> ProjectId {
        self.project(address).await.id.clone()
    }

    async fn project(&self, address: &str) -> Project {
        self.server.store.project_at(&self.server.acme().await, address).await.unwrap().unwrap()
    }

    /// Makes the project `finance`, with a clone: its repository.
    async fn finance(&self) -> RepositoryId {
        assert!(self.create("finance").await);
        self.clone_of("finance").await;
        self.id("finance").await.repository().clone()
    }

    async fn create(&self, address: &str) -> bool {
        self.server
            .create_project(
                &self.server.acme().await,
                &Address::parse(address).unwrap(),
                address,
                Actor::web(&ana()),
            )
            .await
            .unwrap()
    }

    /// The path of the page of the published video `video` of the project at `address`.
    pub async fn video(&self, address: &str, video: &str) -> String {
        let sites = r#"SELECT site FROM builds JOIN tasks ON tasks.id = task JOIN versions ON versions.project = tasks.project AND source = builds."commit"
                         JOIN project_addresses ON project_addresses.project = tasks.project WHERE address = $1 ORDER BY number DESC"#;
        let sites: Vec<String> = sqlx::query_scalar(sites)
            .bind(address)
            .fetch_all(&self.server.store.database)
            .await
            .unwrap();
        for site in sites {
            let site = self.server.site(&site).await.unwrap().unwrap();
            if let Some(video) = site.video(video) {
                return format!("/acme/v/{}", video.link_id);
            }
        }
        panic!("no version of {address} has the video {video}")
    }

    /// Makes the folder of work a repository that pushes to the project at `address`.
    async fn clone_of(&self, address: &str) {
        self.git(&["init", "-q", "-b", "work"]);
        let bare = format!("{}.git", self.id(address).await.key());
        let bare = self.git_build.config.repositories().join(bare);
        self.git(&["remote", "add", "origin", bare.to_str().unwrap()]);
    }

    /// A commit of the draft with `text` in a file, pushed, and the row of the draft.
    async fn commit(&self, draft: &str, text: &str) -> String {
        let commit = self.push(draft, text);
        self.sets_draft(draft).await;
        commit
    }

    /// Writes the row of a draft, as the server does after a push. A close starts no build.
    async fn sets_draft(&self, draft: &str) {
        let project = self.server.unarchived_projects(&self.server.acme().await).await.unwrap();
        for project in project {
            self.git_build.follow(&project.id, draft, By::Close(&ana())).await.unwrap();
        }
    }

    /// Publishes a draft in git, and writes the row of the version, with no build: the commit of `main`.
    async fn publishes(&self, project: &RepositoryId, publish: &NewVersion<'_>) -> String {
        let project = ProjectId::of(project.clone());
        support::publish(&self.git_build, &project, publish).await;
        let bare = self.git_build.config.repositories().join(format!("{}.git", project.key()));
        let main = self.git(&["--git-dir", bare.to_str().unwrap(), "rev-parse", "main"]);
        sqlx::query(
            r#"INSERT INTO versions (project, number, "commit", draft, source, title, published_by, published_at, summary)
               SELECT $1, (SELECT COUNT(*) + 1 FROM versions WHERE project = $1), $2, $3, $4, $5, id, now(), 'The first version.'
               FROM people WHERE email = $6"#,
        )
        .bind(project.key())
        .bind(&main)
        .bind(publish.draft)
        .bind(publish.commit.as_str())
        .bind(publish.title)
        .bind(publish.published_by)
        .execute(&self.server.store.database)
        .await
        .unwrap();
        main
    }

    /// A commit of the draft with `text` in a file, pushed.
    fn push(&self, draft: &str, text: &str) -> String {
        fs::create_dir_all(self.work().join("videos")).unwrap();
        fs::write(self.work().join("videos/index.ts"), text).unwrap();
        self.git(&["add", "."]);
        self.git(&["commit", "-q", "-m", text]);
        self.git(&["push", "-q", "origin", &format!("HEAD:{draft}")]);
        self.git(&["rev-parse", "HEAD"])
    }

    /// The newest commit of `main`, which the folder of work gets.
    fn main(&self) -> String {
        self.git(&["fetch", "-q", "origin", "main"]);
        self.git(&["rev-parse", "FETCH_HEAD"])
    }

    /// Writes `file` in the folder `folder` of the bucket, and gives its hash.
    async fn keeps(&self, folder: &str, file: &impl Serialize) -> String {
        self.server.store.bucket.keep(folder, serde_json::to_vec(file).unwrap()).await.unwrap()
    }

    /// The hash of the site of the build of `commit`.
    pub async fn site_of(&self, commit: &str) -> String {
        let site = r#"SELECT site FROM builds
                       WHERE "commit" = COALESCE((SELECT source FROM versions WHERE "commit" = $1), $1)"#;
        let site = sqlx::query_scalar(site).bind(commit);
        site.fetch_one(&self.server.store.database).await.unwrap()
    }

    /// Changes the site of the build of `commit` with `edit`, and gives the hash of the new site.
    pub async fn edits_site(&self, commit: &str, edit: impl FnOnce(&mut SiteFile)) -> String {
        let old = self.site_of(commit).await;
        let mut site = self.server.site(&old).await.unwrap().unwrap();
        edit(&mut site);
        let new = self.keeps(SITES, &site).await;
        let row = r#"UPDATE builds SET site = $1
                      WHERE site = $2 AND "commit" = COALESCE((SELECT source FROM versions WHERE "commit" = $3), $3)"#;
        let row = sqlx::query(row).bind(&new).bind(old).bind(commit);
        row.execute(&self.server.store.database).await.unwrap();
        new
    }

    /// The play file of a video with the times `starts` and the files `files`: the name, the size and the type of each.
    pub async fn plays_with(&self, video: &str, starts: &Value, files: &Value) -> String {
        let play =
            json!({ "starts": starts, "player": { "of the player": video }, "files": files });
        self.keeps(PLAYS, &play).await
    }

    /// A build of a commit that passed, with one video that has the chapters `chapters`.
    pub async fn passed(&self, branch: &str, commit: &str, at: &str, chapters: Value) {
        let project = self.id("finance").await;
        let chapters = with_intro("Bonds", chapters);
        // The voice dora says each thing in half of the time of nova.
        let starts = |speed: f64| {
            let each = chapters.as_array().unwrap();
            let ends = each.iter().scan(0.0, |end, one| {
                *end += one["seconds"].as_f64().unwrap();
                Some(*end)
            });
            let mut chapters: Vec<_> = iter::once(0.0).chain(ends).collect();
            let end = chapters.pop().unwrap();
            let paragraphs = chapters.iter().zip(each).map(|(start, one)| {
                let says = one["items"].as_array().unwrap();
                says.iter().map(|_| (start + 0.5) * speed).collect::<Vec<_>>()
            });
            json!({
                "chapters": chapters.iter().map(|start| start * speed).collect::<Vec<_>>(),
                "paragraphs": paragraphs.collect::<Vec<_>>(),
                "end": end * speed,
            })
        };
        let starts = json!({ "nova": starts(1.0), "dora": starts(0.5) });
        let of_site = chapters.as_array().unwrap().iter().enumerate().map(|(at, chapter)| {
            let start = &starts["nova"]["chapters"][at];
            json!({ "id": chapter["id"], "heading": chapter["heading"], "start": start })
        });
        let of_site: Vec<_> = of_site.collect();
        let text = json!({ "id": "bonds", "title": "Bonds", "head": "h", "chapters": chapters });
        let site = json!({
            "project": project.key(), "aula": "1.9.0", "description": "On finance.", "playlists": [
                { "id": "money", "title": "Money", "description": "On money.", "videos": ["bonds"] },
            ],
            "videos": [{
                "id": "bonds", "linkId": "Ym9uZHMtYm9uZHMtYm9uZA", "title": "Bonds",
                "seconds": starts["nova"]["end"], "narrator": "nova", "voices": ["nova", "dora"],
                "picture": PICTURE, "chapters": of_site, "text": self.keeps(TEXTS, &text).await,
                "play": self.plays_with("bonds", &starts, &json!({})).await,
            }],
        });
        let site: SiteFile = serde_json::from_value(site).unwrap();
        self.built("finance", branch, commit, at, &site).await;
    }

    /// A build of a commit of the project at `address` that passed, with the site `site`.
    async fn built(&self, address: &str, branch: &str, commit: &str, at: &str, site: &SiteFile) {
        let project = self.id(address).await;
        let of_git = CommitId::parse(commit).unwrap();
        // The commit of the sign-in tests is not in git.
        let repository = project.repository().clone();
        let of_git = OneCommit { repository, branch: branch.to_owned(), commit: of_git };
        let of_git = self.server.git.call(of_git).await.unwrap();
        let subject = of_git
            .map_or(String::new(), |of_git| of_git.message.lines().next().unwrap().to_owned());
        let result = json!({
            "errors": [],
            "warnings": [],
            "steps": [{ "step": "check", "ms": 12 }],
        });
        let of_build = self.keeps(SITES, site).await;
        let database = &self.server.store.database;
        // A commit of `main` has the build of the draft: this gives that build other videos.
        let of_draft = r#"SELECT source FROM versions WHERE project = $1 AND "commit" = $2"#;
        let of_draft: Option<String> = sqlx::query_scalar(of_draft)
            .bind(project.key())
            .bind(commit)
            .fetch_optional(database)
            .await
            .unwrap();
        let commit = of_draft.as_deref().unwrap_or(commit);
        let old = "DELETE FROM tasks WHERE key = $1 || '@' || $2";
        sqlx::query(old).bind(project.key()).bind(commit).execute(database).await.unwrap();
        sqlx::query(
            r#"WITH task AS (
                 INSERT INTO tasks (project, kind, key) VALUES ($1, 'build', $1 || '@' || $2) RETURNING id
               ), build AS (
                 INSERT INTO builds (task, "commit", subject, site) SELECT id, $2, $5, $6 FROM task
               )
               INSERT INTO runs (task, asked_by, platform, state, report, created_at, ended_at)
               SELECT id, 'ana', 'mcp', 'passed', $3, $4::TIMESTAMPTZ, $4::TIMESTAMPTZ FROM task"#,
        )
        .bind(project.key())
        .bind(commit)
        .bind(self.keeps(REPORTS, &result).await)
        .bind(at)
        .bind(subject)
        .bind(of_build)
        .execute(&self.server.store.database)
        .await
        .unwrap();
        // As the end of a build does.
        let mut database = self.server.store.database.acquire().await.unwrap();
        take_link_ids(&mut database, &project, site).await.unwrap().unwrap();
    }

    async fn send(&self, path: &str, headers: &[(&str, &str)]) -> Response<Body> {
        let mut request = Request::builder().uri(path).header(header::HOST, "app.test");
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let request = request.body(Body::empty()).unwrap();
        router(&self.server).oneshot(request).await.unwrap()
    }

    /// The answer to a person with a session.
    async fn get(&self, path: &str) -> (StatusCode, Vec<u8>) {
        let answer = self.send(path, &[("cookie", "aula-session=ana")]).await;
        let status = answer.status();
        (status, to_bytes(answer.into_body(), usize::MAX).await.unwrap().into())
    }

    /// The component and the props of the page at `path`.
    async fn page(&self, path: &str) -> (String, Value) {
        self.page_of("ana", path).await
    }

    /// The component and the props of the page at `path`, for the person with the cookie `session`.
    async fn page_of(&self, session: &str, path: &str) -> (String, Value) {
        let cookie = format!("aula-session={session}");
        let headers =
            [("cookie", cookie.as_str()), ("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
        let answer = self.send(path, &headers).await;
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        let mut page: Value = serde_json::from_slice(&body)
            .unwrap_or_else(|_| panic!("{path}: {}", String::from_utf8_lossy(&body)));
        (page["component"].as_str().unwrap().to_owned(), page["props"].take())
    }

    /// The URL and the props of the page that a visit of `path` shows to the person with the cookie `session`, after a redirect too.
    async fn visit(&self, session: &str, path: &str) -> (String, Value) {
        let cookie = format!("aula-session={session}");
        let headers =
            [("cookie", cookie.as_str()), ("x-inertia", "true"), ("x-inertia-version", "1.10.0")];
        let mut answer = self.send(path, &headers).await;
        if let Some(link) = answer.headers().get(header::LOCATION) {
            assert_eq!(answer.status(), StatusCode::SEE_OTHER, "{path}");
            let link = link.to_str().unwrap().to_owned();
            answer = self.send(&link, &headers).await;
        }
        assert_eq!(answer.status(), StatusCode::OK, "{path}");
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        let mut page: Value = serde_json::from_slice(&body).unwrap();
        (page["url"].as_str().unwrap().to_owned(), page["props"].take())
    }

    /// The answer to the action at `path`: its status, and the link to go to, or the page.
    async fn act(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.act_of("ana", path, body).await
    }

    /// The props of the page Activity of the person with the cookie `session`, with the choice `view`.
    async fn activity_of(&self, session: &str, view: &str) -> Value {
        self.page_of(session, &format!("/acme/activity?view={view}")).await.1
    }

    /// The answer to the action at `path` of the person with the cookie `session`.
    async fn act_of(&self, session: &str, path: &str, mut body: Value) -> (StatusCode, Value) {
        from_its_page(path, &mut body);
        let request = Request::post(format!("/acme/actions/{path}"))
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .body(Body::from(body.to_string()))
            .unwrap();
        let answer = router(&self.server).oneshot(request).await.unwrap();
        let status = answer.status();
        if let Some(link) = answer.headers().get(header::LOCATION) {
            return (status, json!(link.to_str().unwrap()));
        }
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }

    /// The answer of the tool `name` to the agent of Ana.
    async fn tool(&self, name: &str, arguments: Value) -> Value {
        self.tool_of("ana", name, arguments).await
    }

    /// The answer of the tool `name` to the agent with the token `token`.
    async fn tool_of(&self, token: &str, name: &str, arguments: Value) -> Value {
        self.answer_of(token, name, arguments).await["result"].take()
    }

    /// The JSON-RPC answer of the tool `name`: a result or an error.
    async fn answer_of(&self, token: &str, name: &str, arguments: Value) -> Value {
        self.mcp(token, "tools/call", json!({ "name": name, "arguments": arguments })).await
    }

    /// The JSON-RPC answer of the MCP server to the agent with the token `token`.
    async fn mcp(&self, token: &str, method: &str, params: Value) -> Value {
        let call = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let request = Request::post("/mcp")
            .header(header::HOST, "app.test")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(call.to_string()))
            .unwrap();
        let answer = router(&self.server).oneshot(request).await.unwrap();
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        let text = String::from_utf8(body.into()).unwrap();
        let lines = text.lines().map(|line| line.strip_prefix("data: ").unwrap_or(line));
        let mut lines = lines.filter_map(|line| serde_json::from_str::<Value>(line).ok());
        lines.next_back().unwrap_or_else(|| panic!("{text}"))
    }
}

fn git(folder: &Path, arguments: &[&str]) -> String {
    let output = Command::new("git")
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .args(["-c", "user.name=Ana", "-c"])
        .arg(format!("user.email={ANA}"))
        .args(arguments)
        .output()
        .unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    String::from_utf8(output.stdout).unwrap().trim().to_owned()
}

fn chapter(id: &str, text: &str) -> Value {
    json!({
        "id": id, "heading": id.to_uppercase(), "fingerprint": text, "picture": "p", "seconds": 4.5,
        "items": [{ "kind": "say", "text": text }],
    })
}

/// The chapters `chapters` after the intro of a video with the title `title`: 2.5 s with no hook. They stay as they are when
/// they have an intro.
fn with_intro(title: &str, mut chapters: Value) -> Value {
    if chapters[0]["id"] != "intro" {
        let intro = json!({
            "id": "intro", "heading": title, "fingerprint": "i", "picture": "p", "seconds": 2.5, "items": [],
        });
        chapters.as_array_mut().unwrap().insert(0, intro);
    }
    chapters
}

#[tokio::test(flavor = "multi_thread")]
async fn a_project_with_a_version_and_a_draft() {
    let install = Install::new().await;
    let finance = install.finance().await;
    install.sql("UPDATE projects SET name = 'Finance course'").await;

    // Before the first publish.
    let first = install.commit("ana/bonds", "first").await;
    install.sql("UPDATE drafts SET name = 'Two bonds'").await;
    install
        .passed("ana/bonds", &first, "2026-12-01T10:00:00.000Z", json!([chapter("one", "a")]))
        .await;
    let (component, props) = install.page("/acme").await;
    assert_eq!(component, "Videos");
    assert_eq!(props["projects"][0]["playlists"], json!([]));
    let (_, props) = install.page("/acme/projects/finance/drafts/ana/bonds").await;
    assert_eq!((&props["state"], &props["base"]), (&json!("open"), &json!({ "kind": "first" })));
    assert_eq!(props["changes"]["videos"][0]["state"], "added");
    let (_, props) = install.page("/acme/projects/finance/tree").await;
    assert_eq!(props["project"]["counts"], json!({ "playlists": 0, "videos": 0 }));
    assert_eq!(props["location"], json!(null));

    let publish = NewVersion {
        draft: "ana/bonds",
        commit: &CommitId::parse(&first).unwrap(),
        title: "Bonds",
        published_by: ANA,
        aula: "1.9.0",
    };
    let main = install.publishes(&finance, &publish).await;
    let main = main.as_str();
    let chapters = json!([chapter("one", "a")]);
    install.passed("main", main, "2026-12-02T10:00:00.000Z", chapters).await;
    let video_link = install.video("finance", "bonds").await;
    let second = install.commit("ana/more-bonds", "second").await;
    install.sql("UPDATE drafts SET name = 'More bonds' WHERE branch = 'ana/more-bonds'").await;
    let chapters = json!([chapter("one", "a b"), chapter("two", "c")]);
    install.passed("ana/more-bonds", &second, "2026-12-03T10:00:00.000Z", chapters).await;

    // The published videos, and the top bar.
    let (_, props) = install.page("/acme").await;
    assert_eq!(props["bar"]["user"], ANA);
    assert_eq!(props["bar"]["up"], json!(null));
    let video = json!({
        "localId": "bonds", "title": "Bonds", "chapters": 1, "seconds": 7.0,
        "link": format!("http://app.test{video_link}"),
        "still": format!("/acme/s/{}/bonds/{PICTURE}", install.site_of(main).await), "lostIssues": 0,
    });
    let playlists = json!([
        { "title": "Money", "videos": [video] },
    ]);
    assert_eq!(props["projects"][0]["playlists"], playlists);
    let (_, props) = install.page("/acme/projects/finance").await;
    assert_eq!(props["playlists"], playlists);
    assert_eq!(props["connector"], "http://app.test/mcp");
    assert_eq!(props["agentSetups"], json!(["claude", "claudeTeam"]));
    assert_eq!(props["bar"]["up"], json!({ "project": null, "href": "/acme", "level": null }));
    let head = json!({
        "org": "acme", "address": "finance", "name": "Finance course", "visibility": "private", "visibilitySet": null, "archived": null, "share": null,
        "counts": { "playlists": 1, "videos": 1 }, "openDrafts": 1, "openIssues": 0,
    });
    assert_eq!(props["project"], head);

    // The published draft, and the new draft that starts from its commit.
    let (_, props) = install.page("/acme/projects/finance/drafts").await;
    assert_eq!(props["project"], head);
    let branches = props["branches"].as_array().unwrap();
    assert_eq!(branches.len(), 2);
    for (branch, name, state) in
        [("ana/bonds", "Two bonds", "published"), ("ana/more-bonds", "More bonds", "open")]
    {
        let row = branches.iter().find(|row| row["branch"] == branch).unwrap();
        assert_eq!((&row["name"], &row["state"]), (&json!(name), &json!(state)));
        assert_eq!(row["check"]["state"], "passed");
    }
    let (_, props) = install.page("/acme/projects/finance/drafts/ana/bonds").await;
    assert_eq!((&props["state"], &props["version"]), (&json!("published"), &json!(1)));
    let (component, props) = install.page("/acme/projects/finance/drafts/ana/more-bonds").await;
    assert_eq!(component, "Branch");
    let base = json!({ "kind": "version", "number": 1, "commit": main });
    assert_eq!((&props["base"], &props["newest"]["author"]), (&base, &json!(ANA)));
    // With code mode off, the page has nothing of code mode.
    let code = json!([props["commits"], props["commitCount"], props["runs"], props["buildErrors"]]);
    assert_eq!(code, json!([[], 0, [], []]));
    assert_eq!(props["newest"]["check"], json!({ "state": "passed", "detail": null }));
    assert_eq!((&props["newest"]["number"], &props["newest"]["commit"]), (&json!(1), &json!(null)));
    let no_hash = json!({ "before": null, "after": null });
    let hashes = |video: &Value| video["chapters"][1]["fingerprint"].clone();
    assert_eq!(hashes(&props["changes"]["videos"][0]), no_hash);
    // The intro is in the times.
    assert_eq!(props["current"]["videos"][0]["seconds"], 11.5);
    assert_eq!(props["current"]["videos"][0]["chapters"][1]["start"], 2.5);
    assert_eq!(props["current"]["videos"][0]["chapters"][2]["start"], 7.0);
    assert_eq!(props["changes"]["videos"][0]["seconds"], 11.5);
    let link =
        "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds".to_owned();
    assert_eq!(props["current"]["videos"][0]["chapters"][2]["link"], format!("{link}?at=two"));
    let info = json!({
        "aula": "1.9.0", "voices": [{ "videos": ["Bonds"], "narrator": "nova", "others": ["dora"] }],
    });
    assert_eq!((&props["info"], &props["bar"]["about"]["version"]), (&info, &json!("1.10.0")));
    assert_eq!(props["changes"]["line"], "1 video changed.");
    let changed = &props["changes"]["videos"][0];
    assert_eq!((&changed["state"], &changed["link"]), (&json!("changed"), &json!(link)));
    let states = [0, 1, 2].map(|at| &changed["chapters"][at]["state"]);
    assert_eq!(states, ["same", "changed", "added"]);
    // Each time is of the video, not of the chapter.
    for (at, id, said) in [(1, "one", 3.0), (2, "two", 7.5)] {
        let chapter = &changed["chapters"][at];
        assert_eq!(chapter["link"], format!("{link}?at={id}"));
        let paragraph = &chapter["paragraphs"][0];
        assert_eq!(paragraph["after"]["seconds"], said);
        assert_eq!(paragraph["link"], format!("{link}?at={id}.1"));
    }
    let (component, props) = install.page(changed["href"].as_str().unwrap()).await;
    assert_eq!((component.as_str(), &props["base"]), ("VideoDiff", &base));
    assert_eq!(hashes(&props["video"]), no_hash);
    let level = |title: &str, href: &str| {
        let level = json!({ "title": title, "href": href });
        json!({ "project": "Finance course", "href": "/acme/projects/finance", "level": level })
    };
    let of_draft = level("More bonds", "/acme/projects/finance/drafts/ana/more-bonds");
    assert_eq!((&props["bar"]["up"], &props["bar"]["draft"]), (&of_draft, &json!(null)));

    // The versions.
    let (_, props) = install.page("/acme/projects/finance/history").await;
    assert_eq!(props["versions"][0]["summary"], "The first version.");
    assert_eq!(props["versions"][0]["draftName"], "Two bonds");
    let (_, props) = install.page("/acme/projects/finance/history/1").await;
    let version = props["version"].as_object().unwrap();
    assert_eq!((&version["publishedBy"], &version["draft"]), (&json!(ANA), &json!("ana/bonds")));
    assert!(!version.contains_key("base") && !version.contains_key("squashed"));
    assert_eq!(props["base"], json!({ "kind": "first" }));
    let code = json!([props["commits"], props["commitCount"], props["runs"], props["codeChanges"]]);
    assert_eq!(code, json!([[], 0, [], null]));
    assert_eq!(props["check"], json!({ "state": "passed", "detail": null }));
    assert_eq!(hashes(&props["changes"]["videos"][0]), no_hash);
    assert_eq!((&props["draftName"], &props["info"]), (&json!("Two bonds"), &info));
    let (_, props) =
        install.page("/acme/projects/finance/history/1/changes/Ym9uZHMtYm9uZHMtYm9uZA").await;
    let first_version = json!({ "kind": "first" });
    assert_eq!((&props["base"], &props["video"]["state"]), (&first_version, &json!("added")));
    let of_version = level("Version 1", "/acme/projects/finance/history/1");
    assert_eq!(props["bar"]["up"], of_version);
    let link_of_version = "/acme/projects/finance/history/1/videos/bonds";
    assert_eq!(props["video"]["link"], format!("http://app.test{link_of_version}"));
    let (component, props) = install.page("/acme/projects/finance/history/7").await;
    assert_eq!((component.as_str(), &props["status"]), ("Error", &json!(404)));

    // The commits and the runs.
    let (_, props) = install.page("/acme/projects/finance/commits/ana/more-bonds").await;
    let commits = &props["commits"];
    assert_eq!((&commits["items"][1]["hash"], &commits["total"]), (&json!(first), &json!(2)));
    let (_, props) =
        install.page(&format!("/acme/projects/finance/commits/ana/more-bonds/{second}")).await;
    let retryable = &props["commit"]["build"]["retryable"];
    assert_eq!((&props["name"], retryable), (&json!("More bonds"), &json!(false)));
    assert_eq!(props["info"], info);
    // A page of code mode is the same with code mode off.
    assert!(props["commit"]["check"]["detail"]["run"].is_i64());
    assert!(props["changes"]["videos"][0]["chapters"][1]["fingerprint"]["after"].is_string());
    assert!(props["codeChanges"]["files"].is_array());
    let shown = (&props["commit"]["parent"], &props["newest"]);
    assert_eq!(shown, (&json!(first), &json!(null)));
    assert_eq!(props["commit"]["video"], link);
    for path in ["/acme/runs", "/acme/projects/finance/runs"] {
        let (_, props) = install.page(path).await;
        assert_eq!(props["runs"]["items"].as_array().unwrap().len(), 2);
        assert_eq!(props["runs"]["items"][1]["branch"], "ana/bonds");
    }
    let run = format!("/acme/projects/finance/runs/{}", install.run("finance", &second).await);
    let (_, props) = install.page(&run).await;
    let links = json!([format!("{run}/log"), format!("{run}/log.txt")]);
    assert_eq!(json!([props["run"]["log"], props["run"]["rawLog"]]), links);

    // The video links.
    let (_, props) = install.page(&video_link).await;
    assert_eq!(props["title"], "Bonds");
    assert_eq!(video_link, format!("/acme/v/{}", props["linkId"].as_str().unwrap()));
    let frame = props["frame"].as_str().unwrap();
    assert_eq!(frame, format!("http://app.test/acme/s/{}/bonds/", install.site_of(main).await));
    let one = install
        .page("/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds")
        .await
        .1["frame"]
        .take();
    let texts = [
        ("intro", "?chapterNumber=0"),
        ("one", "?chapterNumber=1"),
        ("two", "?chapterNumber=2"),
        ("two.1", "?chapterNumber=2&paragraph=1"),
        ("two.2", ""),
        ("two.0", ""),
        ("two.x", ""),
        ("two.", ""),
        ("three.1", ""),
        ("2", ""),
        ("", ""),
    ];
    for (text, at) in texts {
        let (_, props) = install
            .page(&format!(
                "/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds?at={text}"
            ))
            .await;
        let started = props["frame"].as_str().unwrap().strip_prefix(one.as_str().unwrap());
        assert_eq!(started, Some(at), "{text}");
    }
    let project =
        json!({ "project": "Finance course", "href": "/acme/projects/finance", "level": null });
    let (_, props) = install.page(&video_link).await;
    assert_eq!((&props["bar"]["up"], &props["bar"]["draft"]), (&project, &json!(null)));
    let (_, props) = install.page(link_of_version).await;
    assert_eq!((&props["bar"]["up"], &props["bar"]["draft"]), (&of_version, &json!(null)));
    let (_, props) =
        install.page("/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds").await;
    let revision = json!({ "number": 1, "newest": 1, "state": "passed", "ready": null });
    let draft = json!({
        "state": "open", "href": "/acme/projects/finance/drafts/ana/more-bonds", "revision": revision,
    });
    assert_eq!((&props["bar"]["up"], &props["bar"]["draft"]), (&of_draft, &draft));
    assert_eq!(install.get("/acme/v/none").await.0, StatusCode::NOT_FOUND);
    for path in ["revisions/1/videos/none/ana/more-bonds", "history/1/videos/none"] {
        let (status, _) = install.get(&format!("/acme/projects/finance/{path}")).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
    }

    // A person writes on the published video and on the video of an open draft, and not on that of a published draft.
    for (link, takes) in [
        (video_link.clone(), json!("issue")),
        (
            "/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds".to_owned(),
            json!("comment"),
        ),
        ("/acme/projects/finance/revisions/1/videos/bonds/ana/bonds".to_owned(), json!(null)),
    ] {
        assert_eq!(install.page(&link).await.1["takes"], takes, "{link}");
    }

    // The Code tab.
    let (_, props) =
        install.page("/acme/projects/finance/blob/ana/more-bonds/videos/index.ts").await;
    let location = json!({
        "repo": "finance", "ref": "ana/more-bonds", "path": "videos",
        "file": "videos/index.ts",
    });
    assert_eq!(props["location"], location);

    // The pictures.
    assert_eq!(install.stores("png").await, PICTURE);
    let still = format!("/acme/s/{}/bonds/{PICTURE}", install.site_of(main).await);
    assert_eq!(install.get(&still).await, (StatusCode::OK, b"png".to_vec()));
    assert_eq!(install.get("/acme/s/none/bonds/none").await.0, StatusCode::NOT_FOUND);

    // With no session, the browser signs in and comes back.
    let answer = install.send("/acme/projects/finance?a=b", &[]).await;
    assert_eq!(answer.status(), StatusCode::FOUND);
    assert_eq!(
        answer.headers()[header::LOCATION],
        "/login?next=%2Facme%2Fprojects%2Ffinance%3Fa%3Db"
    );

    // The way up of a commit and of a run. `third` has no build here.
    let third = install.commit("ana/more-bonds", "third").await;
    let of_published = level("Two bonds", "/acme/projects/finance/drafts/ana/bonds");
    let history = level("History", "/acme/projects/finance/history");
    let runs = level("Runs", "/acme/projects/finance/runs");
    let commit = |branch: &str, id: &str| format!("/acme/projects/finance/commits/{branch}/{id}");
    let run = async |id: &str| {
        format!("/acme/projects/finance/runs/{}", install.run("finance", id).await)
    };
    let (of_second, of_main) = (run(&second).await, run(main).await);
    for code_mode in [false, true] {
        if code_mode {
            install.sql("UPDATE person_settings SET code_mode = TRUE").await;
        }
        for (path, up) in [
            ("/acme/projects/finance/commits/ana/more-bonds".to_owned(), &of_draft),
            (commit("ana/more-bonds", &second), &of_draft),
            (commit("ana/more-bonds", &third), &of_draft),
            // The two drafts have this commit.
            (commit("ana/more-bonds", &first), &of_draft),
            (commit("ana/bonds", &first), &of_published),
            (commit("main", main), &history),
            (of_second.clone(), &runs),
            (of_main.clone(), &runs),
        ] {
            assert_eq!(&install.page(&path).await.1["bar"]["up"], up, "{path}");
        }
    }

    install.passed("ana/more-bonds", &third, "2026-12-04T10:00:00.000Z", json!([])).await;
    // The commits and the runs of a draft and of a version.
    let shown = |props: &Value| {
        let of = |rows: &str, field: &str| -> Vec<_> {
            props[rows].as_array().unwrap().iter().map(|row| row[field].clone()).collect()
        };
        json!([of("commits", "hash"), of("runs", "run")])
    };
    // A second run of the build of `second`, which failed: it is newer than the run of `third`.
    install
        .sql(
            r#"INSERT INTO runs (task, asked_by, platform, state, report, created_at, ended_at)
               SELECT task, 'ana', 'web', 'failed', report, '2026-12-04T11:00:00.000Z', '2026-12-04T11:00:00.000Z'
               FROM build_names JOIN runs ON task = build
               WHERE branch = 'ana/more-bonds' AND created_at < '2026-12-04T10:00:00.000Z'"#,
        )
        .await;
    let again = run_of(&install.server, &install.id("finance").await, &second, 2).await.key();
    let of_first = install.run("finance", &first).await;
    let runs = [again, install.run("finance", &third).await, install.run("finance", &second).await];
    let props = install.page("/acme/projects/finance/drafts/ana/more-bonds").await.1;
    assert_eq!(shown(&props), json!([[third, second], runs]));
    assert_eq!(props["commitCount"], 2);
    assert!(props["newest"]["check"]["detail"]["run"].is_i64());
    assert!(props["changes"]["videos"][0]["chapters"][1]["fingerprint"]["before"].is_string());
    let props = install.page("/acme/projects/finance/drafts/ana/bonds").await.1;
    assert_eq!(shown(&props), json!([[first], [of_first]]));
    let props = install.page("/acme/projects/finance/history/1").await.1;
    assert_eq!(shown(&props), json!([[first], [of_first]]));

    // A draft with more commits than the page shows: the newest 30, newest first, and the number of all of them.
    for number in 0..29 {
        let text = format!("commit {number}\n\nMore text.");
        install.git(&["commit", "--quiet", "--allow-empty", "--message", &text]);
    }
    let last = install.commit("ana/more-bonds", "the last one").await;
    let all = install.git(&["rev-list", &last, "--max-count=30"]);
    let props = install.page("/acme/projects/finance/drafts/ana/more-bonds").await.1;
    let commits = props["commits"].as_array().unwrap();
    assert_eq!(json!(all.lines().collect::<Vec<_>>()), shown(&props)[0]);
    assert_eq!((commits.len(), &props["commitCount"]), (30, &json!(32)));
    let of = |at: usize| json!([commits[at]["subject"], commits[at]["author"]]);
    assert_eq!((of(0), of(1)), (json!(["the last one", ANA]), json!(["commit 28", ANA])));
}

/// A sentence whose words after `same` changed.
fn spans(same: &str, changed: &str) -> Value {
    json!([{ "text": same, "changed": false }, { "text": changed, "changed": true }])
}

/// The page of a draft says what the draft has in the place of the paragraph of each issue.
#[tokio::test(flavor = "multi_thread")]
async fn the_page_of_a_draft_compares_the_paragraph_of_each_issue() {
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let day = "2026-12-01T10:00:00.000Z";
    let first = install.commit("ana/first", "first").await;
    let chapters = json!([
        chapter("one", "Hello."),
        chapter("two", "It is 100."),
        chapter("three", "Goodbye.")
    ]);
    install.passed("ana/first", &first, day, chapters).await;
    let publish = json!({ "address": "finance", "branch": "ana/first", "commit": first });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    install.git(&["fetch", "-q", "origin", "main"]);
    let main = install.git(&["rev-parse", "FETCH_HEAD"]);
    for (chapter, text) in [("one", "Same"), ("two", "Changed"), ("three", "Gone")] {
        let body = json!({ "address": "finance", "localId": "bonds", "commit": main, "back": "/",
            "chapter": chapter, "number": 1, "text": text });
        assert_eq!(install.act("issue/write", body).await.0, StatusCode::SEE_OTHER);
    }
    let fix = install.commit("ana/fix", "fix").await;
    let issues = async || {
        let (_, page) = install.page("/acme/projects/finance/drafts/ana/fix").await;
        let issues = page["issues"].as_array().unwrap().iter();
        let facts = issues.map(|one| json!([one["text"], one["title"], one["says"]]));
        facts.collect::<Vec<_>>()
    };
    let open = install.tool("issues", json!({ "address": "acme/finance" })).await;
    let open = open["structuredContent"]["issues"]["items"].as_array().unwrap().iter();
    let ids: Vec<_> = open.map(|one| one["id"].clone()).collect();
    let fixes = async |ids: &[Value]| {
        let list = json!({ "address": "acme/finance", "branch": "ana/fix", "issues": ids });
        install.tool("fixes", list).await["content"][0]["text"].as_str().unwrap().to_owned()
    };
    fixes(&ids).await;
    // No build of the draft passed: nobody knows what it says.
    assert_eq!(
        issues().await,
        ["Same", "Changed", "Gone"].map(|text| json!([text, "Bonds", null]))
    );
    let chapters = json!([chapter("one", "Hello."), chapter("two", "It is 110.")]);
    install.passed("ana/fix", &fix, day, chapters).await;
    let link = |at: &str| {
        format!("http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/fix?at={at}")
    };
    // The time is that of the first narrator.
    let mut all = issues().await;
    all.sort_by_key(|one| one[0].as_str().unwrap().to_owned());
    assert_eq!(
        all,
        [
            json!(["Changed", "Bonds", { "kind": "changed",
                "before": spans("It is ", "100."), "after": spans("It is ", "110."),
                "chapter": "two", "number": 1, "seconds": 7.5, "link": link("two.1") }]),
            json!(["Gone", "Bonds", { "kind": "gone" }]),
            json!(["Same", "Bonds", { "kind": "same", "chapter": "one", "number": 1, "seconds": 3.0, "link": link("one.1") }]),
        ]
    );

    // The draft closes one of the three. The pages of the draft have only this one, and the tools warn about the two whose
    // sentence the draft removes.
    let said = fixes(&ids[..1]).await;
    assert_eq!(said.matches("\n  fixes ").count(), 1, "{said}");
    assert_eq!(said.matches("\n  warning: ").count(), 2, "{said}");
    let of = json!({ "address": "acme/finance", "branch": "ana/fix" });
    let draft = install.tool("draft", of).await;
    let draft = draft["content"][0]["text"].as_str().unwrap();
    for text in [&*said, draft] {
        assert!(text.contains(&format!("the sentence was: {:?}", "It is 100.")), "{text}");
        assert!(text.contains(&format!("the sentence was: {:?}", "Goodbye.")), "{text}");
    }
    assert_eq!(issues().await.len(), 1);
    let (_, page) = install.page("/acme/projects/finance/revisions/1/videos/bonds/ana/fix").await;
    let of_video = page["draftIssues"].as_array().unwrap().iter();
    let of_video: Vec<_> = of_video.map(|one| json!([one["text"], one["says"]["kind"]])).collect();
    assert_eq!(of_video, [json!(["Same", "same"])]);
    assert_eq!(json!([page["issues"], page["closed"]["count"]]), json!([[], 0]));

    // The publish closes it. The pages of the published draft keep it.
    let publish = json!({ "address": "finance", "branch": "ana/fix", "commit": fix });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    assert_eq!(issues().await.len(), 1);
    let (_, page) = install.page("/acme/projects/finance/revisions/1/videos/bonds/ana/fix").await;
    assert_eq!(page["draftIssues"][0]["text"], "Same");
}

/// A person writes issues on two paragraphs. A draft fixes the first issue and removes the paragraph of the
/// second: the publish closes the first, and the second stays with a warning until a person closes it.
#[tokio::test(flavor = "multi_thread")]
async fn a_draft_fixes_an_issue_and_removes_the_paragraph_of_another() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    const DRAFT: &str = "/acme/projects/finance/drafts/ana/fix";
    const WRONG: &str = "The bank pays interest on 100 again.";
    const FAST: &str = "Now the same thing happens each year.";
    const NEW: &str = "The bank pays interest on 110.";
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let day = "2026-12-01T10:00:00.000Z";
    let publish = async |branch: &str, commit: &str| {
        let body = json!({ "address": "finance", "branch": branch, "commit": commit });
        let done = install.act("draft/publish", body).await;
        assert_eq!(done, (SEE, json!(format!("/acme/projects/finance/drafts/{branch}"))));
        install.git(&["fetch", "-q", "origin", "main"]);
        install.git(&["rev-parse", "FETCH_HEAD"])
    };
    // How many rows of the activity have an issue, and the text of the newest row.
    let activity = async || {
        let sql = "SELECT COUNT(*) FROM activity WHERE action ->> 'kind' LIKE 'issue%'";
        let count: i64 =
            sqlx::query_scalar(sql).fetch_one(&install.server.store.database).await.unwrap();
        let props = install.activity_of("ana", "all").await;
        (count, text_of_action(&props["activity"]["items"][0]))
    };
    let first = install.commit("ana/first", "first").await;
    let chapters = json!([chapter("one", "Hello."), chapter("two", WRONG), chapter("three", FAST)]);
    install.passed("ana/first", &first, day, chapters).await;
    let main = publish("ana/first", &first).await;
    let published = install.video("finance", "bonds").await;
    // The page keeps the place of its link after each action.
    let video = &*format!("{published}?at=two.1");

    // Two issues on the published video. The server reads the paragraph.
    let write = async |commit: &str, chapter: &str, number: u32, text: &str| {
        let body = json!({ "address": "finance", "localId": "bonds", "commit": commit, "back": video,
            "chapter": chapter, "number": number, "text": text });
        install.act("issue/write", body).await
    };
    assert_eq!(write(&main, "two", 1, " The interest is on 110.\n").await, (SEE, json!(video)));
    assert_eq!(write(&main, "three", 1, "Too fast.").await, (SEE, json!(video)));
    assert_eq!(write(&main, "two", 2, "None").await.0, StatusCode::NOT_FOUND);
    let long = "é".repeat(10_001);
    let too_long = "the text has more than 10,000 characters";
    for (text, why) in [(" \n", "Write what must change."), (&*long, too_long)] {
        let (status, page) = write(&main, "two", 1, text).await;
        assert_eq!((status, &page["props"]["errors"]), (StatusCode::OK, &json!({ "text": why })));
        assert_eq!(page["url"], video);
    }
    assert_eq!(activity().await, (2, "wrote an issue on the video Bonds in finance".to_owned()));
    let issues = async |path: &str| install.page(path).await.1["issues"].take();
    let shown = issues(video).await;
    let (ana, bruno) = (shown[0]["id"].clone(), shown[1]["id"].clone());
    assert_eq!(
        (&shown[0]["paragraph"], &shown[0]["text"], &shown[0]["person"]),
        (&json!(WRONG), &json!("The interest is on 110."), &json!(ANA))
    );
    // The intro is 2.5 s, and the chapter before is 4.5 s.
    assert_eq!(shown[0]["place"], json!({ "chapter": "two", "number": 1, "seconds": 7.5 }));
    // The changes have the same time for the paragraph, and a link to it.
    let (_, page) = install.page("/acme/projects/finance/history/1").await;
    let changed = &page["changes"]["videos"][0]["chapters"][2]["paragraphs"][0];
    assert_eq!(changed["after"]["seconds"], shown[0]["place"]["seconds"]);
    let link = changed["link"].as_str().unwrap();
    assert!(link.ends_with("/bonds?at=two.1"), "{link}");
    // The page has the paragraphs of the video, for the dialog of a new issue.
    let (_, page) = install.page(video).await;
    assert_eq!((&page["commit"], &page["localId"]), (&json!(main), &json!("bonds")));
    let paragraph = json!({ "chapter": "two", "chapterNumber": 2, "title": "TWO", "number": 1,
        "starts": { "dora": 3.75, "nova": 7.5 }, "text": WRONG });
    assert_eq!(
        (page["paragraphs"].as_array().unwrap().len(), &page["paragraphs"][1]),
        (3, &paragraph)
    );

    // The draft of the agent: chapter one is gone, one paragraph is right, and the other one is new.
    let fix = install.commit("ana/fix", "fix").await;
    let list = async |ids: &[&Value]| {
        let body = json!({ "address": "acme/finance", "branch": "ana/fix", "issues": ids });
        install.tool("fixes", body).await
    };
    let text = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let chapters = json!([chapter("two", NEW), chapter("three", "Year three shows it.")]);
    install.passed("ana/fix", &fix, day, chapters).await;
    assert_eq!(write(&fix, "two", 1, "Draft").await.0, StatusCode::BAD_REQUEST);
    let open = install.tool("issues", json!({ "address": "acme/finance" })).await;
    let open = &open["structuredContent"]["issues"];
    assert_eq!((&open["total"], &open["items"][0]), (&json!(2), &shown[0]));
    let answer = text(&list(&[&ana]).await);
    let warning = format!(
        "\n  warning: this draft removes a sentence that has an open issue\n    {} {ANA}: \"Too fast.\"\n    the sentence was: \"{FAST}\"",
        bruno.as_str().unwrap()
    );
    let fixes = format!("\n  fixes {} {ANA}: \"The interest is on 110.\"", ana.as_str().unwrap());
    assert_eq!(answer, format!("The draft ana/fix fixes 1 issue.{fixes}{warning}"));
    let now = text(
        &install.tool("draft", json!({ "address": "acme/finance", "branch": "ana/fix" })).await,
    );
    assert!(now.contains(&format!("{fixes}{warning}\n  draft page: ")), "{now}");
    // A wrong id does not change the list.
    let wrong = list(&[&bruno, &json!("3f2a91c4")]).await;
    assert_eq!(wrong["isError"], true);
    assert!(text(&wrong).contains("the project has no issue 3f2a91c4"), "{wrong}");

    let ids = |list: &Value| -> Vec<Value> {
        list.as_array().unwrap().iter().map(|one| one["id"].clone()).collect()
    };
    let lists = async || {
        let (_, page) = install.page(DRAFT).await;
        ids(&page["issues"])
    };
    assert_eq!(&lists().await, std::slice::from_ref(&ana));
    // The video of the draft has no chapter one: its time is of the base, and it has no link.
    let (_, page) = install.page(DRAFT).await;
    let gone = &page["changes"]["videos"][0]["chapters"][3];
    assert_eq!(json!([gone["id"], gone["state"], gone["link"]]), json!(["one", "removed", null]));
    let gone = &gone["paragraphs"][0];
    assert_eq!((&gone["before"]["seconds"], &gone["after"]), (&json!(3.0), &Value::Null));
    assert_eq!(gone["link"], Value::Null);
    // The video of the draft looks for the paragraphs in its own text.
    let of_video = async || {
        let (_, page) =
            install.page("/acme/projects/finance/revisions/1/videos/bonds/ana/fix").await;
        assert_eq!(page["issues"], json!([]));
        let issues = page["draftIssues"].as_array().unwrap().iter();
        let facts = issues.map(|one| json!([one["id"], one["says"]["kind"]]));
        facts.collect::<Vec<_>>()
    };
    assert_eq!(of_video().await, [json!([ana, "changed"])]);
    let lost = async || {
        let (_, page) = install.page("/acme/projects/finance").await;
        page["playlists"][0]["videos"][0]["lostIssues"].clone()
    };
    assert_eq!(lost().await, 0);
    // The tab Issues has the issues of all the videos, the newest first. The first one has the draft that closes it.
    let tab = async |view: &str| {
        install.page(&format!("/acme/projects/finance/issues?view={view}")).await.1
    };
    // The numbers of the open and of the closed issues, and where each issue is, with its state.
    let listed = async |view: &str| {
        let tab = tab(view).await;
        let items = tab["issues"]["items"].as_array().unwrap().iter();
        let items: Vec<_> =
            items.map(|one| json!([one["id"], one["at"]["kind"], one["state"]])).collect();
        (json!([tab["project"]["openIssues"], tab["closed"]]), items)
    };
    let open = |drafts: Value| json!({ "kind": "open", "drafts": drafts });
    let by_fix = open(json!([{ "branch": "ana/fix", "name": "fix" }]));
    let both_open = [json!([bruno, "sentence", open(json!([]))]), json!([ana, "sentence", by_fix])];
    assert_eq!(listed("open").await, (json!([2, 0]), both_open.to_vec()));
    assert_eq!(listed("closed").await, (json!([2, 0]), vec![]));
    let (_, first) = install.page("/acme/projects/finance/issues").await;
    assert_eq!(first["issues"], tab("open").await["issues"]);
    let row = &first["issues"]["items"][0];
    assert_eq!(json!([row["title"], row["text"]]), json!(["Bonds", "Too fast."]));
    // The link of a row opens the video at the sentence.
    let link = row["at"]["link"].as_str().unwrap();
    assert!(link.starts_with(&format!("{published}?at=")), "{link}");
    assert_eq!(install.get(link).await.0, StatusCode::OK);

    // The list of a closed draft does not change.
    let closed = install.commit("ana/closed", "closed").await;
    install.passed("ana/closed", &closed, day, json!([chapter("two", NEW)])).await;
    let body = json!({ "address": "finance", "branch": "ana/closed", "commit": closed });
    assert_eq!(install.act("draft/close", body).await.0, SEE);
    let body = json!({ "address": "acme/finance", "branch": "ana/closed", "issues": [ana] });
    let refused = install.tool("fixes", body).await;
    assert!(text(&refused).contains("the draft is closed"), "{refused}");

    // The publish closes the issue of the list. Nobody did anything for the other one: it stays. A new list that waits
    // while the draft is published is refused.
    let database = &install.server.store.database;
    let mut held = database.begin().await.unwrap();
    lock(&mut held, &install.id("finance").await).await.unwrap();
    let waiting = async |count: i64| {
        let sql = "SELECT COUNT(*) FROM pg_stat_activity
                   WHERE datname = current_database() AND wait_event_type = 'Lock'";
        until(SOON, "a request that waits for the lock", async || {
            sqlx::query_scalar::<_, i64>(sql).fetch_one(database).await.unwrap() >= count
        })
        .await;
    };
    let (main, late, ()) = tokio::join!(
        publish("ana/fix", &fix),
        async {
            waiting(1).await;
            list(&[&bruno]).await
        },
        async {
            waiting(2).await;
            held.commit().await.unwrap();
        },
    );
    assert_eq!(late["isError"], true);
    assert!(text(&late).contains("the draft is published"), "{late}");
    assert_eq!(activity().await, (2, "published the draft fix in finance".to_owned()));
    let shown = issues(video).await;
    assert_eq!((ids(&shown), &shown[0]["place"]), (vec![bruno.clone()], &Value::Null));
    assert_eq!(shown[0]["paragraph"], FAST);
    assert_eq!(lost().await, 1);
    // The pages of the published draft keep the issue that it closed.
    assert_eq!(&lists().await, std::slice::from_ref(&ana));
    assert_eq!(of_video().await, [json!([ana, "changed"])]);
    assert!(text(&list(&[]).await).contains("the draft is published"));

    // A server that stops after git moved main: the next start gives main its version, and closes
    // the issue. The person who published it is no longer a member then.
    install.sql("DELETE FROM members WHERE person = 'ana'").await;
    install.sql("UPDATE issues SET closed_at = NULL, closed_in = NULL").await;
    install.sql("DELETE FROM versions WHERE number = (SELECT max(number) FROM versions)").await;
    install.git_build.follow_git(None).await.unwrap();
    install
        .sql("INSERT INTO members (org, person, role) SELECT id, 'ana', 'owner' FROM orgs")
        .await;
    let closed: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT id, closed_by FROM issues WHERE closed_in = $1")
            .bind(&main)
            .fetch_all(&install.server.store.database)
            .await
            .unwrap();
    assert_eq!(closed, [(ana.as_str().unwrap().to_owned(), None)]);

    // The tab Issues has an issue whose sentence is gone, and one of a video that the project does not have any more.
    let gone = |kind: &str| vec![json!([bruno, kind, open(json!([]))])];
    assert_eq!(listed("open").await, (json!([1, 1]), gone("noSentence")));
    install.sql("UPDATE issues SET link_id = 'loans' WHERE closed_at IS NULL").await;
    assert_eq!(listed("open").await, (json!([1, 1]), gone("noVideo")));
    install
        .sql("UPDATE issues SET link_id = 'Ym9uZHMtYm9uZHMtYm9uZA' WHERE closed_at IS NULL")
        .await;

    // A person closes an issue only with a text.
    let close = async |text: &str| {
        let body = json!({ "address": "finance", "issue": bruno, "text": text, "back": video });
        install.act("issue/close", body).await
    };
    for (text, why) in [(" \n", "Write why you close the issue."), (&*long, too_long)] {
        let (status, page) = close(text).await;
        assert_eq!((status, &page["props"]["errors"]), (StatusCode::OK, &json!({ "text": why })));
    }
    assert_eq!(issues(video).await[0]["id"], bruno);
    // The second time, the issue is closed: no row.
    for _ in 0..2 {
        assert_eq!(close(" The new part\nis slow enough. ").await, (SEE, json!(video)));
        let closed =
            "closed an issue on the video Bonds in finance: \"The new part\nis slow enough.\"";
        assert_eq!(activity().await, (3, closed.to_owned()));
    }
    assert_eq!((issues(video).await, lost().await), (json!([]), json!(0)));
    let answers: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT id, closed_text FROM issues ORDER BY created_at")
            .fetch_all(&install.server.store.database)
            .await
            .unwrap();
    let id = |issue: &Value| issue.as_str().unwrap().to_owned();
    let why = "The new part\nis slow enough.".to_owned();
    assert_eq!(answers, [(id(&ana), None), (id(&bruno), Some(why.clone()))]);

    // The page has only the number of the closed issues. With `view=closed` it has the issues with their
    // answers, the newest close first.
    let facts = |closed: &Value| -> Vec<Value> {
        let items = closed["page"]["items"].as_array().unwrap().iter();
        items.map(|one| json!([one["id"], one["place"].is_null(), one["answer"]])).collect()
    };
    let of_person = json!({ "kind": "person", "person": ANA, "text": why });
    let of_draft = json!({ "kind": "draft", "branch": "ana/fix", "name": "fix", "version": 2 });
    // The page at `cursor` of the closed issues of the video of `link`.
    let show = async |link: &str, cursor: &Value| {
        let page = at(&format!("{link}?view=closed"), cursor);
        install.page(&page).await.1["closed"].take()
    };
    let (_, page) = install.page(&published).await;
    assert_eq!(page["closed"], json!({ "count": 2, "page": null }));
    let closed = show(&published, &Value::Null).await;
    assert_eq!(closed["count"], 2);
    // The video does not say the old paragraphs any more.
    let both = [json!([bruno, true, of_person]), json!([ana, true, of_draft])];
    assert_eq!(facts(&closed), both);
    assert!(closed["page"]["items"][0]["closed"].as_str().unwrap().ends_with('Z'));

    // The tab Issues has them too, with that of a deleted video.
    let state = |answer: &Value, one: &Value| json!({ "kind": "closed", "answer": answer, "time": one["state"]["time"] });
    let closed_rows = async |kinds: [&str; 2]| {
        let tab = tab("closed").await;
        assert_eq!(json!([tab["project"]["openIssues"], tab["closed"]]), json!([0, 2]));
        let items = &tab["issues"]["items"];
        for (at, id, answer) in [(0, &bruno, &of_person), (1, &ana, &of_draft)] {
            let one = &items[at];
            let expected = json!([id, kinds[at], state(answer, one)]);
            assert_eq!(json!([one["id"], one["at"]["kind"], one["state"]]), expected);
        }
    };
    closed_rows(["noSentence", "noSentence"]).await;
    install.sql("UPDATE issues SET link_id = 'loans' WHERE closed_by IS NOT NULL").await;
    install
        .sql("UPDATE issues SET paragraph = 'The bank pays interest on 110.' WHERE closed_in IS NOT NULL")
        .await;
    closed_rows(["noVideo", "sentence"]).await;
    // The video says the paragraph of the other one: it has its place.
    let closed = show(&published, &Value::Null).await;
    assert_eq!(facts(&closed), [json!([ana, false, of_draft])]);
    // No list has an issue that its agent took back.
    install.sql("UPDATE issues SET archived_at = '2026-12-05T10:00:00.000Z'").await;
    assert_eq!(listed("closed").await, (json!([0, 0]), vec![]));
    assert_eq!(show(&published, &Value::Null).await["count"], 0);

    // 51 closed issues are two pages.
    install
        .sql(
            "WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 51)
             INSERT INTO issues SELECT 'c' || i, project, 'Ym9uZHMtYm9uZHMtYm9uZA', chapter, number, paragraph, \"commit\", text,
               created_by, platform, created_at, closed_by, closed_text, closed_in, closed_at, NULL
             FROM issues, n WHERE closed_by IS NOT NULL",
        )
        .await;
    let closed = show(&published, &Value::Null).await;
    assert_eq!((facts(&closed).len(), &closed["count"]), (50, &json!(51)));
    assert_eq!(facts(&show(&published, &closed["page"]["nextCursor"]).await).len(), 1);
    let first = tab("closed").await;
    let page = at("/acme/projects/finance/issues?view=closed", &first["issues"]["nextCursor"]);
    let (_, second) = install.page(&page).await;
    let rows = |page: &Value| page["issues"]["items"].as_array().unwrap().len();
    assert_eq!((rows(&first), &first["closed"], rows(&second)), (50, &json!(51), 1));
}

/// Persons and an agent answer two comments on a draft, and an open comment stops the publish. Then a comment and
/// the publish come at the same time: one of the two is refused.
#[tokio::test(flavor = "multi_thread")]
async fn an_open_comment_on_a_draft_stops_the_publish() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.finance().await;
    let day = "2026-12-01T10:00:00.000Z";
    let draft_page = |branch: &str| format!("/acme/projects/finance/drafts/{branch}");
    let start = async |branch: &str, commit: &str, text: &str| {
        let body = json!({ "address": "finance", "branch": branch, "commit": commit, "place": null,
            "text": text, "back": draft_page(branch) });
        install.act("comment/write", body).await
    };
    let write = async |comment: &Value, text: &str, does: Value| {
        let body = json!({ "address": "finance", "branch": "ana/homework", "comment": comment,
            "text": text, "does": does, "back": draft_page("ana/homework") });
        let action = if does.is_null() { "comment/answer" } else { "comment/change" };
        install.act(action, body).await
    };
    let publish = async |branch: &str, commit: &str| {
        let body = json!({ "address": "finance", "branch": branch, "commit": commit });
        install.act("draft/publish", body).await
    };
    let comments = async || install.page(&draft_page("ana/homework")).await.1["comments"].take();
    let refused = |answer: &(StatusCode, Value)| answer.1["props"]["refused"].clone();
    let not_written = |answer: &(StatusCode, Value)| answer.1["props"]["errors"]["text"].clone();
    let done = (SEE, json!(draft_page("ana/homework")));

    let head = install.commit("ana/homework", "homework").await;
    install.passed("ana/homework", &head, day, json!([chapter("one", "Hello.")])).await;
    assert_eq!(comments().await, json!([]));

    // Two comments: the publish says so.
    assert_eq!(start("ana/homework", &head, " Too fast.\nSlower. ").await, done);
    assert_eq!(start("ana/homework", &head, "Is the music too loud?").await, done);
    let shown = comments().await;
    let (fast, music) = (&shown[0]["id"], &shown[1]["id"]);
    let time = &shown[0]["time"];
    let expected = json!({ "id": fast, "open": true, "text": "Too fast.\nSlower.", "person": ANA, "platform": "web",
        "time": time, "revision": 1, "place": null, "answers": [] });
    assert_eq!(shown[0], expected);
    let answer = publish("ana/homework", &head).await;
    let why = "Publish refused: the draft has 2 open comments: close each one, then publish";
    assert_eq!(refused(&answer), why);
    assert_eq!(answer.1["props"]["state"], "open");
    let reason =
        async |branch: &str| install.page(&draft_page(branch)).await.1["notPublishable"].clone();
    let why = "the draft has 2 open comments: close each one, then publish";
    assert_eq!(reason("ana/homework").await, why);

    // The texts.
    let long = "é".repeat(10_001);
    for (text, why) in
        [(" \n", "write a text"), (long.as_str(), "the text has more than 10,000 characters")]
    {
        for (status, page) in
            [start("ana/homework", &head, text).await, write(fast, text, json!("close")).await]
        {
            assert_eq!((status, &page["props"]["errors"]["text"]), (StatusCode::OK, &json!(why)));
        }
    }
    // The commit is that of a revision of the draft.
    let other = "a".repeat(40);
    let unknown = start("ana/homework", &other, "Hello").await;
    assert_eq!(not_written(&unknown), format!("the draft has no revision @{other}"));
    let unknown = write(&json!("3f2a91c4"), "Hello", json!(null)).await;
    let why = "the draft has no comment 3f2a91c4: give an id that comments gives";
    assert_eq!(not_written(&unknown), why);
    assert_eq!(not_written(&start("ana/none", &head, "Hello").await), Value::Null);

    // An answer, a close, and what a closed comment refuses.
    assert_eq!(write(fast, "At 0:40.", json!(null)).await, done);
    assert_eq!(write(fast, "It is slower now.", json!("close")).await, done);
    let id = fast.as_str().unwrap();
    for does in [json!(null), json!("close")] {
        let why = "it is closed: a person opens it again on the page of the draft".to_owned();
        assert_eq!(not_written(&write(fast, "Again", does).await), why);
    }
    // A person opens it again.
    assert_eq!(write(fast, "Still too fast.", json!("open")).await, done);
    let why = "it is open".to_owned();
    assert_eq!(not_written(&write(fast, "Again", json!("open")).await), why);

    // The agent reads the two comments.
    install.agent().await;
    let text = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let draft = json!({ "address": "acme/finance", "branch": "ana/homework" });
    let read = install.tool("comments", draft.clone()).await;
    let read = &read["structuredContent"]["comments"];
    assert_eq!((&read["total"], &read["items"]), (&json!(2), &comments().await));
    // The page and the tool give the same reason.
    let stops = async |open: &str| {
        let (_, page) = install.page(&draft_page("ana/homework")).await;
        let why = format!("the draft has {open}: close each one, then publish");
        assert_eq!(page["notPublishable"], why);
        let now = text(&install.tool("draft", draft.clone()).await);
        let why = format!(
            "\n  cannot be published: the draft has {open}: call comments with this address and branch\n  draft page: "
        );
        assert!(now.contains(&why), "{now}");
    };
    stops("2 open comments").await;
    let none =
        install.tool("comments", json!({ "address": "acme/finance", "branch": "main" })).await;
    assert_eq!(text(&none), "comments refused:\nthe project has no such draft");

    // It asks a question: the comment stays open. Then what a commit cannot do.
    let answer = async |comment: &str, text: &str, commit: Option<&str>| {
        let mut call = draft.clone();
        call["comment"] = json!(comment);
        call["text"] = json!(text);
        if let Some(commit) = commit {
            call["commit"] = json!(commit);
        }
        let answer = install.tool("answer", call).await;
        (answer["isError"] == true, answer["content"][0]["text"].as_str().unwrap().to_owned())
    };
    let on_draft = "The draft ana/homework has";
    let said = format!("Answered the comment {id}. It is open. {on_draft} 2 open comments.");
    assert_eq!(answer(id, "How slow?", None).await, (false, said));
    let push = "push your commit, then call answer again";
    let (other, main) = ("a".repeat(40), "the project has no such draft");
    for (comment, text, commit, why) in [
        (id, " ", None, "write a text".to_owned()),
        (id, long.as_str(), None, "the text has more than 10,000 characters".to_owned()),
        (
            "3f2a91c4",
            "Done",
            None,
            "the draft has no comment 3f2a91c4: give an id that comments gives".to_owned(),
        ),
        (id, "Done", Some(&head[..7]), "commit is the whole id of a commit".to_owned()),
        (
            id,
            "Done",
            Some(&*other),
            format!("the commit {other} is not the newest commit of the draft ({head}): {push}"),
        ),
        (
            id,
            "Done",
            Some(&*head),
            format!(
                "the draft had the commit {head} when the comment was opened: push a commit that does what the comment asks, then call answer with it"
            ),
        ),
    ] {
        assert_eq!(answer(comment, text, commit).await, (true, format!("answer refused: {why}")));
    }
    let call =
        json!({ "address": "acme/finance", "branch": "main", "comment": id, "text": "Done" });
    assert_eq!(text(&install.tool("answer", call).await), format!("answer refused: {main}"));

    // It pushes a commit: the old head is not the newest one now. The new head closes the comment.
    let old = head;
    let head = install.commit("ana/homework", "slower").await;
    install.passed("ana/homework", &head, day, json!([chapter("one", "Hello.")])).await;
    let why = format!(
        "answer refused: the commit {old} is not the newest commit of the draft ({head}): {push}"
    );
    assert_eq!(answer(id, "Done", Some(&old)).await, (true, why));
    let said =
        format!("Closed the comment {id} with the commit {head}. {on_draft} 1 open comment.");
    assert_eq!(answer(id, "I split the chapter.", Some(&head)).await, (false, said));
    let why =
        "answer refused: it is closed: a person opens it again on the page of the draft".to_owned();
    assert_eq!(answer(id, "Done", Some(&head)).await, (true, why));
    stops("1 open comment").await;
    let closed = comments().await[0]["answers"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(
        (&closed["person"], &closed["platform"], &closed["revision"], &closed["did"]),
        (&json!(ANA), &json!("mcp"), &json!(2), &json!("close"))
    );
    // A person closes the other comment.
    assert_eq!(write(music, "No.", json!("close")).await, done);
    let shown = comments().await;
    // Only the close of the agent has a revision.
    let answers = shown[0]["answers"].as_array().unwrap().iter();
    let did: Vec<_> = answers.map(|one| json!([one["did"], one["revision"]])).collect();
    assert_eq!(
        json!(did),
        json!([[null, null], ["close", null], ["open", null], [null, null], ["close", 2]])
    );
    assert_eq!((&shown[0]["open"], &shown[1]["open"]), (&json!(false), &json!(false)));
    let props = install.activity_of("ana", "all").await;
    let items = &props["activity"]["items"].as_array().unwrap()[..6];
    let texts: Vec<_> = items.iter().map(text_of_action).collect();
    let platforms = items.iter().map(|item| item["platform"].as_str().unwrap());
    let rows: Vec<_> = platforms.zip(texts.iter().map(String::as_str)).collect();
    let on = |did: &str| format!("{did} on the draft homework in finance");
    let (started, closed) = (on("commented"), on("closed a comment"));
    let again = on("opened a comment again");
    assert_eq!(
        rows,
        [
            ("web", &*closed),
            ("mcp", &*closed),
            ("web", &*again),
            ("web", &*closed),
            ("web", &*started),
            ("web", &*started),
        ]
    );

    // From the video of the draft, the answer and each refusal go to the page of the video.
    let video = "/acme/projects/finance/revisions/1/videos/bonds/ana/homework?at=one.1".to_owned();
    assert_eq!(install.page(&video).await.1["draft"], "ana/homework");
    let from_video = async |text: &str| {
        let place = json!({ "localId": "bonds", "chapter": "one", "number": 1 });
        let body = json!({ "address": "finance", "branch": "ana/homework", "commit": old, "place": place,
            "text": text, "back": video });
        install.act("comment/write", body).await
    };
    let (_, page) = from_video(" \n").await;
    assert_eq!(
        (&page["component"], &page["props"]["errors"]["text"]),
        (&json!("Video"), &json!("write a text"))
    );
    assert_eq!(from_video("Say who speaks.").await, (SEE, json!(video)));
    let third = comments().await[2]["id"].clone();
    // Below the video there is only the comment on it: the two others are on the whole draft, and closed.
    let below = install.page(&video).await.1;
    let ids: Vec<_> = below["comments"].as_array().unwrap().iter().map(|one| &one["id"]).collect();
    assert_eq!(ids, [&third]);
    assert_eq!(below["otherOpenComments"], 0);
    assert_eq!(write(&third, "Done.", json!("close")).await, done);
    let shown = comments().await;

    // No comment is open: the publish works, and the comments stay as they are.
    assert_eq!(reason("ana/homework").await, json!(null));
    assert_eq!(publish("ana/homework", &head).await, done);
    assert_eq!(reason("ana/homework").await, "the draft is published as version 1");
    for answer in
        [start("ana/homework", &head, "Late").await, write(music, "Late", json!("open")).await]
    {
        let why = "the draft is published: nobody writes on it";
        assert_eq!(not_written(&answer), why);
    }
    let why = "the draft is published: nobody writes on it";
    assert_eq!(from_video("Late").await.1["props"]["errors"]["text"], why);
    let why = "answer refused: the draft is published: nobody writes on it";
    assert_eq!(answer(id, "Late", None).await, (true, why.to_owned()));
    assert_eq!(comments().await, shown);

    // A closed draft takes no text, and nobody publishes it. A push opens it again.
    install.git(&["fetch", "-q", "origin", "main"]);
    let main = install.git(&["rev-parse", "FETCH_HEAD"]);
    install.git(&["reset", "-q", "--hard", &main]);
    let old = install.commit("ana/old", "old").await;
    install.passed("ana/old", &old, day, json!([chapter("one", "Hello.")])).await;
    let close = json!({ "address": "finance", "branch": "ana/old", "commit": old });
    assert_eq!(install.act("draft/close", close).await.0, SEE);
    let why = "the draft is closed: nobody writes on it. A change opens the draft again";
    assert_eq!(not_written(&start("ana/old", &old, "Late").await), why);
    let why = "the draft is closed: it opens again when your agent changes it";
    assert_eq!(reason("ana/old").await, why);
    let answer = publish("ana/old", &old).await;
    assert_eq!(refused(&answer), format!("Publish refused: {why}"));
    let new = install.commit("ana/old", "new").await;
    let why = "the videos of the draft are not ready yet: publish the draft when they are";
    assert_eq!(reason("ana/old").await, why);
    install.passed("ana/old", &new, day, json!([chapter("one", "Hello.")])).await;
    assert_eq!(reason("ana/old").await, json!(null));
    assert_eq!(publish("ana/old", &new).await, (SEE, json!(draft_page("ana/old"))));

    // A comment and the publish at the same time.
    for round in 0..5 {
        install.git(&["fetch", "-q", "origin", "main"]);
        let base = install.git(&["rev-parse", "FETCH_HEAD"]);
        install.git(&["reset", "-q", "--hard", &base]);
        let branch = format!("ana/race-{round}");
        let head = install.commit(&branch, &branch).await;
        install.passed(&branch, &head, day, json!([chapter("one", "Hello.")])).await;
        let (published, started) =
            tokio::join!(publish(&branch, &head), start(&branch, &head, "Wait."));
        let page = install.page(&draft_page(&branch)).await.1;
        let count = page["comments"].as_array().unwrap().len();
        let state = (page["state"].as_str().unwrap(), count);
        match (published.0 == SEE, started.0 == SEE) {
            (true, false) => assert_eq!(state, ("published", 0)),
            (false, true) => {
                assert_eq!(state, ("open", 1));
            }
            both => panic!("round {round}: published and started: {both:?}"),
        }
    }
}

/// A comment can be on a sentence of the hook: its link and the address of the player have chapter 0.
#[tokio::test(flavor = "multi_thread")]
async fn a_comment_on_the_hook_opens_at_its_sentence() {
    const PAGE: &str = "/acme/projects/finance/drafts/ana/hook";
    let install = Install::new().await;
    install.finance().await;
    let mut intro = chapter("intro", "A bank can close in one day.");
    (intro["heading"], intro["seconds"]) = (json!("Bonds"), json!(6.5));
    let first = install.commit("ana/hook", "first").await;
    let chapters = json!([intro, chapter("one", "Hello.")]);
    install.passed("ana/hook", &first, "2026-12-01T10:00:00.000Z", chapters).await;
    let video = "/acme/projects/finance/revisions/1/videos/bonds/ana/hook";
    let place = json!({ "localId": "bonds", "chapter": "intro", "number": 1 });
    let body = json!({ "address": "finance", "branch": "ana/hook", "commit": first, "place": place,
        "text": "One day?", "back": video });
    let written = install.act("comment/write", body).await;
    assert_eq!(written, (StatusCode::SEE_OTHER, json!(video)));
    let comment = install.page(PAGE).await.1["comments"][0].take();
    assert_eq!(comment["place"]["paragraph"], "A bank can close in one day.");
    let says = &comment["place"]["says"];
    assert_eq!((&says["chapter"], &says["seconds"]), (&json!("intro"), &json!(0.5)));
    let link = says["link"].as_str().unwrap().strip_prefix("http://app.test").unwrap();
    assert_eq!(link, format!("{video}?at=intro.1"));
    let frame = install.page(link).await.1["frame"].take();
    assert!(frame.as_str().unwrap().ends_with("?chapterNumber=0&paragraph=1"), "{frame}");
}

/// A comment on a sentence has the sentence and the revision that the person watched, and only the words of the person as its
/// text. A later revision changes the sentence and then removes it: the pages and the tools say so, and the comment stays open.
#[tokio::test(flavor = "multi_thread")]
async fn a_comment_keeps_its_sentence_and_the_revision_that_the_person_watched() {
    const PAGE: &str = "/acme/projects/finance/drafts/ana/edit";
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let day = "2026-12-01T10:00:00.000Z";
    let video = |revision: i64| {
        format!("/acme/projects/finance/revisions/{revision}/videos/bonds/ana/edit")
    };
    let link = |revision: i64| format!("http://app.test{}", video(revision));
    let chapters = |second: &str| json!([chapter("one", "Hello."), chapter("two", second)]);
    let first = install.commit("ana/edit", "first").await;
    install.passed("ana/edit", &first, day, chapters("It is 100.")).await;
    let second = install.commit("ana/edit", "second").await;

    // Ana watches revision 1 while the videos of revision 2 are not ready.
    let write = async |commit: &str, place: Value| {
        let body = json!({ "address": "finance", "branch": "ana/edit", "commit": commit, "place": place,
            "text": "Is it 110?", "back": video(1) });
        install.act("comment/write", body).await
    };
    let sentence =
        |number: usize| json!({ "localId": "bonds", "chapter": "two", "number": number });
    assert_eq!(write(&first, sentence(1)).await, (StatusCode::SEE_OTHER, json!(video(1))));
    // A sentence that is not there, and a revision with no videos.
    assert_eq!(write(&first, sentence(2)).await.0, StatusCode::NOT_FOUND);
    assert_eq!(write(&second, sentence(1)).await.0, StatusCode::NOT_FOUND);

    // The agent names the same sentence for Ana: by its words, and by its time with a voice.
    let input = |more: Value| {
        let mut input = json!({ "address": "acme/finance", "branch": "ana/edit" });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        input
    };
    let said = async |more: Value| {
        let mut call = input(more);
        call["text"] = json!("Too fast.");
        let answer = install.tool("write_comment", call).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    let by_words = said(json!({ "link": link(1), "sentence": "it is 100" })).await;
    let at = |voice: &str, seconds: f64| {
        format!("With the voice {voice}, the sentence is at {seconds:.1} s: \"It is 100.\". ")
    };
    assert!(by_words.contains(&at("nova", 7.5)), "{by_words}");
    let by_time = said(json!({ "link": link(1), "seconds": 4, "narrator": "dora" })).await;
    assert!(by_time.contains(&at("dora", 3.8)), "{by_time}");
    let whole = said(json!({})).await;
    assert!(whole.ends_with("The draft ana/edit has 4 open comments."), "{whole}");
    let other = install.commit("ana/other", "other").await;
    install.passed("ana/other", &other, day, chapters("It is 100.")).await;
    let of_other = "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/other";
    for (more, why) in [
        (json!({ "sentence": "Hello" }), "sentence, seconds and narrator need link".to_owned()),
        (json!({ "link": link(1) }), "give sentence or seconds, one of the two".to_owned()),
        (
            json!({ "link": link(2), "seconds": 3 }),
            format!("{} has no video that is ready", link(2)),
        ),
        (
            json!({ "link": of_other, "seconds": 3 }),
            format!(
                "{of_other} is not the link of a video of the draft ana/edit: give a link that draft gives"
            ),
        ),
    ] {
        assert_eq!(said(more).await, format!("write_comment refused: {why}"));
    }

    // What the pages and the tool say of the first comment.
    let place = |says: Value| {
        json!({ "linkId": "Ym9uZHMtYm9uZHMtYm9uZA", "title": "Bonds", "chapter": "two", "number": 1,
            "paragraph": "It is 100.", "says": says })
    };
    let on_page = async |path: &str| install.page(path).await.1["comments"][0].take();
    let of_agent = async |narrator: Value| {
        let read = install.tool("comments", input(json!({ "narrator": narrator }))).await;
        read["structuredContent"]["comments"]["items"][0].clone()
    };
    let comment = on_page(PAGE).await;
    assert_eq!((&comment["text"], &comment["revision"]), (&json!("Is it 110?"), &json!(1)));
    let says = |seconds: f64, revision: i64| {
        let link = format!("{}?at=two.1", link(revision));
        json!({ "revision": revision, "kind": "same", "chapter": "two", "number": 1, "seconds": seconds,
            "link": link })
    };
    // A new comment on the page is about revision 1: it is the one that the page shows.
    let page = install.page(PAGE).await.1;
    assert_eq!(json!([page["commit"], page["commentCommit"]]), json!([second, first]));
    // Revision 2 is not ready: the page and the tool compare with revision 1.
    assert_eq!(comment["place"], place(says(7.5, 1)));
    assert_eq!(on_page(&video(1)).await, comment);
    let below = async |revision: i64| {
        let page = install.page(&video(revision)).await.1;
        (page["comments"].as_array().unwrap().len(), page["otherOpenComments"].clone())
    };
    // The fourth comment is on the whole draft.
    assert_eq!(below(1).await, (3, json!(1)));
    assert_eq!(of_agent(json!(null)).await, comment);
    assert_eq!(of_agent(json!("dora")).await["place"], place(says(3.75, 1)));
    // By the agent, each comment has the same data.
    let all = install.page(PAGE).await.1["comments"].take();
    let facts = all.as_array().unwrap().iter();
    let facts: Vec<_> =
        facts.map(|one| json!([one["platform"], one["revision"], one["place"]])).collect();
    assert_eq!(
        facts[1..3],
        [json!(["mcp", 1, place(says(7.5, 1))]), json!(["mcp", 1, place(says(7.5, 1))])]
    );
    assert_eq!(facts[3], json!(["mcp", 2, null]));

    // Revision 2 says another sentence, in a video with another `localId`.
    install.passed("ana/edit", &second, day, chapters("It is 110.")).await;
    install.edits_site(&second, |site| "loans".clone_into(&mut site.videos[0].id)).await;
    let (kind, says) = (on_page(PAGE).await["place"]["says"].take(), of_agent(json!(null)).await);
    assert_eq!(kind, says["place"]["says"]);
    assert_eq!(
        json!([kind["revision"], kind["kind"], kind["before"], kind["after"], kind["seconds"]]),
        json!([2, "changed", spans("It is ", "100."), spans("It is ", "110."), 7.5])
    );
    // The page of revision 1 says what that revision says.
    assert_eq!(on_page(&video(1)).await, comment);

    // Revision 3 does not say it, and the comment still stops the publish.
    let third = install.commit("ana/edit", "third").await;
    install.passed("ana/edit", &third, day, json!([chapter("one", "Hello.")])).await;
    assert_eq!(on_page(PAGE).await["place"], place(json!({ "revision": 3, "kind": "gone" })));
    assert_eq!(
        of_agent(json!(null)).await["place"],
        place(json!({ "revision": 3, "kind": "gone" }))
    );
    let (_, page) = install.page(PAGE).await;
    let why = "the draft has 4 open comments: close each one, then publish";
    assert_eq!(page["notPublishable"], why);

    // The agent closes it with revision 3.
    let done = json!({ "comment": comment["id"], "text": "I removed it.", "commit": third });
    let closed = install.tool("answer", input(done)).await;
    assert_ne!(closed["isError"], true, "{closed}");
    let answers = on_page(PAGE).await["answers"].take();
    assert_eq!(json!([answers[0]["did"], answers[0]["revision"]]), json!(["close", 3]));

    // A sentence that is in the video two times: the next revision changes the one of the comment.
    let says_in = async |subject: &str, texts: [&str; 3]| {
        let commit = install.commit("ana/edit", subject).await;
        let chapters = [("one", texts[0]), ("two", texts[1]), ("three", texts[2])];
        let chapters = chapters.map(|(id, text)| chapter(id, text));
        install.passed("ana/edit", &commit, day, json!(chapters)).await;
        commit
    };
    let fourth = says_in("fourth", ["Hello.", "It is 100.", "Hello."]).await;
    let last = json!({ "localId": "bonds", "chapter": "three", "number": 1 });
    assert_eq!(write(&fourth, last).await.0, StatusCode::SEE_OTHER);
    let says = async || {
        let comments = install.page(PAGE).await.1["comments"].take();
        let says = &comments.as_array().unwrap().last().unwrap()["place"]["says"];
        json!([says["revision"], says["kind"], says["chapter"], says["after"]])
    };
    assert_eq!(says().await, json!([4, "same", "three", null]));
    let fifth = says_in("fifth", ["Hello.", "It is 100.", "Goodbye."]).await;
    assert_eq!(
        says().await,
        json!([5, "changed", "three", [{ "text": "Goodbye.", "changed": true }]])
    );

    // A sentence that is there one time goes to another chapter, and a new one is in its old place.
    let second = json!({ "localId": "bonds", "chapter": "two", "number": 1 });
    assert_eq!(write(&fifth, second).await.0, StatusCode::SEE_OTHER);
    says_in("sixth", ["Hello.", "It is 110.", "It is 100."]).await;
    assert_eq!(says().await, json!([6, "same", "three", null]));

    // The page of another video has none of them. Five are open.
    assert_eq!(below(3).await, (5, json!(1)));
    install
        .edits_site(&third, |site| "bG9hbnMtbG9hbnMtbG9hbg".clone_into(&mut site.videos[0].link_id))
        .await;
    assert_eq!(below(3).await, (0, json!(5)));
}

/// The agent of Ana writes comments for her, and archives one that was a mistake. It cannot archive a comment
/// that has a text of a person or of the agent of another person.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_archives_only_the_comments_that_it_wrote() {
    const PAGE: &str = "/acme/projects/finance/drafts/ana/homework";
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let head = install.commit("ana/homework", "homework").await;
    let day = "2026-12-01T10:00:00.000Z";
    install.passed("ana/homework", &head, day, json!([chapter("one", "Hello.")])).await;
    let call = async |token: &str, tool: &str, more: Value| {
        let mut input = json!({ "address": "acme/finance" });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let answer = install.tool_of(token, tool, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    let start = async |text: &str| {
        let more = json!({ "branch": "ana/homework", "text": text });
        call("ana", "write_comment", more).await
    };
    let archive = async |token: &str, id: &str| call(token, "archive", json!({ "id": id })).await;
    let comments = async || install.page(PAGE).await.1["comments"].take();
    let publish = async || {
        let body = json!({ "address": "finance", "branch": "ana/homework", "commit": head });
        install.act("draft/publish", body).await
    };
    let write = async |action: &str, more: Value| {
        let mut body = json!({ "address": "finance", "branch": "ana/homework", "text": "Hello",
            "back": PAGE });
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        install.act(action, body).await
    };
    let not_own = |id: &str| {
        format!(
            "archive refused: the comment {id} has a text that you did not write: you can archive only what you wrote for the same person"
        )
    };

    // The agent writes a comment: the page says who wrote it, and it stops the publish.
    assert_eq!(start(" ").await, "write_comment refused: write a text");
    let text = "Too slow.";
    let said = start(text).await;
    let shown = comments().await;
    let id = |comment: &Value| comment["id"].as_str().unwrap().to_owned();
    let mistake = id(&shown[0]);
    assert_eq!(
        said,
        format!("Wrote the comment {mistake}. The draft ana/homework has 1 open comment.")
    );
    let comment = &shown[0];
    assert_eq!((&comment["person"], &comment["platform"]), (&json!(ANA), &json!("mcp")));
    assert_eq!(comment["text"], text);
    let why = "Publish refused: the draft has 1 open comment: close each one, then publish";
    assert_eq!(publish().await.1["props"]["refused"], why);

    // What it cannot archive: a comment of the agent of Ana for the agent of Bruno, a comment that Ana wrote on the page,
    // and a comment of the agent with an answer of Ana.
    assert_eq!(archive("bruno", &mistake).await, not_own(&mistake));
    write("comment/write", json!({ "commit": head, "place": null })).await;
    start("Too fast.").await;
    let shown = comments().await;
    let (of_ana, answered) = (id(&shown[1]), id(&shown[2]));
    write("comment/answer", json!({ "comment": answered })).await;
    for one in [&of_ana, &answered] {
        assert_eq!(archive("ana", one).await, not_own(one));
        write("comment/change", json!({ "comment": one, "does": "close" })).await;
    }
    let why = "archive refused: the project has no issue and no comment 3f2a91c4: give an id that issues or comments gives";
    assert_eq!(archive("ana", "3f2a91c4").await, why);

    // It archives the comment of its mistake. No list has it, and nothing is deleted.
    assert_eq!(archive("ana", &mistake).await, format!("Archived the comment {mistake}."));
    let shown = comments().await;
    let left: Vec<_> = shown.as_array().unwrap().iter().map(id).collect();
    assert_eq!(left, [of_ana, answered]);
    let there = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM draft_comment_messages WHERE comment = $1",
    );
    let there = there.bind(&mistake).fetch_one(&install.server.store.database);
    assert_eq!(there.await.unwrap(), 1);
    let props = install.activity_of("ana", "all").await;
    let row = &props["activity"]["items"][0];
    assert_eq!(
        (&row["person"], &row["platform"], &*text_of_action(row)),
        (&json!(ANA), &json!("mcp"), "archived a comment on the draft homework in finance")
    );

    // Nobody answers an archived comment, and no comment is open.
    let why = format!("archive refused: the comment {mistake} is archived already");
    assert_eq!(archive("ana", &mistake).await, why);
    let why = "its agent took it back: nobody writes in it".to_owned();
    for (action, does) in [("answer", None), ("change", Some("close")), ("change", Some("open"))] {
        let body = json!({ "comment": mistake, "does": does });
        let (_, page) = write(&format!("comment/{action}"), body).await;
        assert_eq!(page["props"]["errors"]["text"], why);
    }
    let more = json!({ "branch": "ana/homework", "comment": mistake, "text": "Hello" });
    assert_eq!(call("ana", "answer", more).await, format!("answer refused: {why}"));
    let open = install
        .tool("comments", json!({ "address": "acme/finance", "branch": "ana/homework" }))
        .await;
    assert_eq!(open["structuredContent"]["comments"]["total"], 0);
    assert_eq!(publish().await, (StatusCode::SEE_OTHER, json!(PAGE)));
}

/// The agent of Ana writes an issue on a published video for her, by the words of the paragraph or by its time
/// with the voice that she hears, and archives it. It cannot archive an issue of a person.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_writes_an_issue_and_archives_only_its_own() {
    const PAYS: &str = "The bank pays interest on 100.";
    const AGAIN: &str = "The bank pays interest on 110.";
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let call = async |token: &str, tool: &str, more: Value| {
        let mut input = json!({ "address": "acme/finance" });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let answer = install.tool_of(token, tool, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    let no = |why: &str| format!("write_issue refused: {why}");
    let first = install.commit("ana/first", "first").await;
    let day = "2026-12-01T10:00:00.000Z";
    let chapters = json!([chapter("one", PAYS), chapter("two", AGAIN)]);
    install.passed("ana/first", &first, day, chapters).await;
    let publish = json!({ "address": "finance", "branch": "ana/first", "commit": first });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    let video = &*install.video("finance", "bonds").await;
    let link = format!("http://app.test{video}");
    let issues = async || install.page(video).await.1["issues"].take();
    let write = async |more: Value| {
        let mut input = json!({ "link": link, "text": " Too fast. " });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let answer = install.tool("write_issue", input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    // `project` says which video each link is of.
    let given = install.tool("project", json!({ "address": "acme/finance" })).await;
    let given = given["content"][0]["text"].as_str().unwrap();
    assert!(given.contains(&format!("\n    bonds \"Bonds\": {link}\n")), "{given}");
    let of_draft =
        "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/first".to_owned();

    // What names no paragraph. The intro is 2.5 s, a chapter is 4.5 s, and a paragraph starts after 0.5 s.
    let choose = "give words of only one of these sentences, or its time";
    let both = format!("{choose}\n  3.0 s: {PAYS:?}\n  7.5 s: {AGAIN:?}");
    let one = no("give sentence or seconds, one of the two");
    let at = no(&format!("the narrator says no sentence at this time: {both}"));
    for (more, why) in [
        (json!({}), one.clone()),
        (json!({ "sentence": "110", "seconds": 8 }), one),
        (json!({ "sentence": "110", "text": " " }), no("an issue needs a text")),
        (
            json!({ "sentence": "110", "text": "é".repeat(10_001) }),
            no("the text has more than 10,000 characters"),
        ),
        (
            json!({ "sentence": "110", "link": "http://app.test/acme/v/none" }),
            no("http://app.test/acme/v/none is not a link of a video of this app"),
        ),
        (
            json!({ "sentence": "110", "link": of_draft }),
            no(&format!(
                "{of_draft} is the link of a video of a draft or of a version. Give the link of the published video, as project gives it. For a draft, call write_comment"
            )),
        ),
        (
            json!({ "sentence": "120" }),
            no(&format!("no sentence of the video has these words: {both}")),
        ),
        (
            json!({ "sentence": "the bank  pays" }),
            no(&format!("more than one sentence of the video has these words: {both}")),
        ),
        (json!({ "seconds": 1 }), at.clone()),
        (json!({ "seconds": 12 }), at),
        (
            json!({ "seconds": 3, "narrator": "lena" }),
            no(
                "this build has no times for lena, only for dora, nova: give words of the sentence, and no narrator",
            ),
        ),
    ] {
        assert_eq!(write(more).await, why);
    }
    assert_eq!(issues().await, json!([]));

    // By the time, and by the words. A card shows 7.5 s as 0:07.
    let said = write(json!({ "seconds": 7 })).await;
    let by_time = issues().await[0].clone();
    let mistake = by_time["id"].as_str().unwrap().to_owned();
    assert_eq!(
        said,
        format!(
            "Wrote the issue {mistake}. With the voice nova, the sentence is at 7.5 s: {AGAIN:?}"
        )
    );
    assert_eq!(
        (&by_time["person"], &by_time["platform"], &by_time["text"], &by_time["paragraph"]),
        (&json!(ANA), &json!("mcp"), &json!("Too fast."), &json!(AGAIN))
    );
    write(json!({ "sentence": PAYS })).await;
    assert_eq!(issues().await[0]["paragraph"], PAYS);

    // It archives its issue. The agent of Bruno cannot.
    let archive = async |token: &str, id: &str| call(token, "archive", json!({ "id": id })).await;
    let not_own = |id: &str| {
        format!(
            "archive refused: the issue {id} has a text that you did not write: you can archive only what you wrote for the same person"
        )
    };
    let fixes = json!({ "branch": "ana/fix", "issues": [mistake] });
    let fix = install.commit("ana/fix", "fix").await;
    install.passed("ana/fix", &fix, day, json!([chapter("one", PAYS)])).await;
    call("ana", "fixes", fixes.clone()).await;
    assert_eq!(archive("bruno", &mistake).await, not_own(&mistake));
    assert_eq!(archive("ana", &mistake).await, format!("Archived the issue {mistake}."));
    let why = format!("archive refused: the issue {mistake} is archived already");
    assert_eq!(archive("ana", &mistake).await, why);

    // No list has it, and the draft gives no warning for it.
    let left = issues().await;
    assert_eq!((left.as_array().unwrap().len(), &left[0]["paragraph"]), (1, &json!(PAYS)));
    let open = install.tool("issues", json!({ "address": "acme/finance" })).await;
    assert_eq!(open["structuredContent"]["issues"]["total"], 1);
    let (_, draft) = install.page("/acme/projects/finance/drafts/ana/fix").await;
    assert_eq!(draft["issues"], json!([]));
    assert!(call("ana", "fixes", fixes).await.contains("the project has no issue"));

    // Ana writes one on the page: her agent cannot archive it.
    let main = install
        .server
        .latest(&install.id("finance").await)
        .await
        .unwrap()
        .unwrap()
        .commit
        .to_string();
    let body = json!({ "address": "finance", "localId": "bonds", "commit": main, "back": video,
        "chapter": "two", "number": 1, "text": "Wrong." });
    assert_eq!(install.act("issue/write", body).await.0, StatusCode::SEE_OTHER);
    let of_ana = issues().await[1].clone();
    assert_eq!(of_ana["platform"], "web");
    let of_ana = of_ana["id"].as_str().unwrap();
    assert_eq!(archive("ana", of_ana).await, not_own(of_ana));

    let props = install.activity_of("ana", "all").await;
    let items = &props["activity"]["items"].as_array().unwrap()[..4];
    let texts: Vec<_> = items.iter().map(text_of_action).collect();
    let platforms = items.iter().map(|item| item["platform"].as_str().unwrap());
    let rows: Vec<_> = platforms.zip(texts.iter().map(String::as_str)).collect();
    let wrote = "wrote an issue on the video Bonds in finance";
    assert_eq!(
        rows,
        [
            ("web", wrote),
            ("mcp", "archived an issue on the video Bonds in finance"),
            ("mcp", wrote),
            ("mcp", wrote),
        ]
    );
    let href = props["activity"]["items"][0]["text"]["link"]["href"].as_str().unwrap();
    assert!(href.ends_with(video), "{href}");

    // The same time is another paragraph with another voice, and the same paragraph has another time.
    for (narrator, words, at) in [("nova", PAYS, "3.0"), ("dora", AGAIN, "3.8")] {
        let said = write(json!({ "seconds": 3, "narrator": narrator })).await;
        assert!(
            said.ends_with(&format!(
                "With the voice {narrator}, the sentence is at {at} s: {words:?}"
            )),
            "{said}"
        );
        let id = said.split(['.', ' ']).nth(3).unwrap();
        assert!(call("ana", "archive", json!({ "id": id })).await.starts_with("Archived"));
    }
    let times = async |narrator: Value| {
        let input = json!({ "address": "acme/finance", "narrator": narrator });
        let open = install.tool("issues", input).await;
        let open = open["structuredContent"]["issues"]["items"].as_array().unwrap().clone();
        open.iter().map(|one| one["place"]["seconds"].clone()).collect::<Vec<_>>()
    };
    assert_eq!(times(json!(null)).await, [3.0, 7.5]);
    assert_eq!(times(json!("dora")).await, [1.5, 3.75]);
    assert_eq!(times(json!("lena")).await, [json!(null), json!(null)]);

    // The home page and the tab have the same number of open issues.
    let open_issues = async || {
        let (_, home) = install.page("/acme?q=interest").await;
        let (_, tab) = install.page("/acme/projects/finance/issues").await;
        [home["projects"][0]["openIssues"].clone(), tab["project"]["openIssues"].clone()]
    };
    assert_eq!(open_issues().await, [2, 2]);

    // Ana closes the issue of her agent with an answer: the agent cannot hide it.
    let closed = issues().await[0]["id"].as_str().unwrap().to_owned();
    let body =
        json!({ "address": "finance", "issue": closed, "text": "It is right.", "back": video });
    assert_eq!(install.act("issue/close", body).await.0, StatusCode::SEE_OTHER);
    assert_eq!(open_issues().await, [1, 1]);
    let why = format!(
        "archive refused: a person closed the issue {closed} with an answer: the issue stays, with its answer"
    );
    assert_eq!(archive("ana", &closed).await, why);
}

/// Only an open draft counts, the same on the home page and on each tab of the project.
#[tokio::test(flavor = "multi_thread")]
async fn the_number_of_open_drafts() {
    let install = Install::new().await;
    let finance = install.finance().await;
    let publish = NewVersion {
        draft: "ana/published",
        commit: &CommitId::parse(&install.commit("ana/published", "published").await).unwrap(),
        title: "Published",
        published_by: ANA,
        aula: "1.9.0",
    };
    install.publishes(&finance, &publish).await;
    let commit = install.commit("ana/closed", "closed").await;
    let close = json!({ "address": "finance", "branch": "ana/closed", "commit": commit });
    assert_eq!(install.act("draft/close", close).await.0, StatusCode::SEE_OTHER);
    install.commit("ana/open", "open").await;

    let (_, home) = install.page("/acme").await;
    assert_eq!(home["projects"][0]["openDrafts"], 1);
    assert_eq!(home["connector"], "http://app.test/mcp");
    assert_eq!(home["agentSetups"], json!(["claude", "claudeTeam"]));
    for tab in ["", "/drafts", "/history", "/settings", "/tree", "/runs"] {
        let (_, props) = install.page(&format!("/acme/projects/finance{tab}")).await;
        assert_eq!(props["project"]["openDrafts"], 1, "{tab}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_actions_of_a_project() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    let install = Install::new().await;

    // A new project.
    let create = "project/create";
    let (status, page) = install.act(create, json!({ "address": "a b", "name": " \n" })).await;
    let errors = json!({
        "name": "Type a name.",
        "address": "The address is not correct: an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit.",
    });
    assert_eq!(
        (status, &page["url"], &page["props"]["errors"]),
        (StatusCode::OK, &json!("/acme"), &errors)
    );
    let (_, page) = install.act(create, json!({ "address": "Finance", "name": "Finance" })).await;
    let refused = page["props"]["errors"]["address"].as_str().unwrap();
    assert!(refused.starts_with("Use the address finance: "), "{refused}");
    let finance = json!({ "address": "finance", "name": " Finance\r\n  course " });
    let project = json!("/acme/projects/finance");
    assert_eq!(install.act(create, finance.clone()).await, (SEE, project));
    assert_eq!(install.page("/acme").await.1["projects"][0]["name"], "Finance course");
    let (_, page) = install.act(create, finance.clone()).await;
    let errors = json!({ "address": "Another project has this address. Change it." });
    assert_eq!(page["props"]["errors"], errors);

    // The names.
    let back = "/acme/projects/finance?a=b";
    let named =
        json!({ "address": "finance", "name": "Money", "newAddress": "finance", "back": back });
    assert_eq!(install.act("project/rename", named).await, (SEE, json!(back)));
    assert_eq!(install.page("/acme").await.1["projects"][0]["name"], "Money");
    let message = json!("back is a path of the web app");
    for back in ["http://app.test//other.host/", "//other.host/", "/\\other.host", "/none/none"] {
        let rename =
            json!({ "address": "finance", "name": "Money", "newAddress": "finance", "back": back });
        let stop = json!({ "run": 1, "back": back });
        for (action, body) in [("project/rename", rename), ("run/stop", stop)] {
            let (status, page) = install.act(action, body).await;
            let refused = (status, &page["props"]["message"]);
            assert_eq!(refused, (StatusCode::BAD_REQUEST, &message), "{action} {back}");
        }
    }
    install.clone_of("finance").await;
    let first = install.commit("ana/bonds", "first").await;
    let draft = |more: Value| {
        let mut body = json!({ "address": "finance", "branch": "ana/bonds" });
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        body
    };
    let link = "/acme/projects/finance/drafts/ana/bonds";
    let answer = install.act("draft/rename", draft(json!({ "name": "Two bonds" }))).await;
    assert_eq!(answer, (SEE, json!(link)));
    assert_eq!(install.page(link).await.1["name"], "Two bonds");
    let (_, page) = install.act("draft/rename", draft(json!({ "name": "  ", "back": link }))).await;
    assert_eq!((&page["url"], &page["props"]["name"]), (&json!(link), &json!("Two bonds")));
    assert_eq!(page["props"]["errors"], json!({ "name": "Type a name." }));
    let none = json!({ "address": "finance", "branch": "none", "name": "None" });
    assert_eq!(install.act("draft/rename", none).await.0, StatusCode::NOT_FOUND);
    let main = json!({ "address": "finance", "branch": "main", "name": "Main" });
    assert_eq!(install.act("draft/rename", main).await.0, StatusCode::BAD_REQUEST);

    // The next page of the commits.
    for number in 0..11 {
        install.commit("ana/bonds", &format!("commit {number}")).await;
    }
    let history = "/acme/projects/finance/commits/ana/bonds";
    let (_, props) = install.page(history).await;
    let commits = |page: &Value| -> Vec<_> {
        let items = page["items"].as_array().unwrap();
        items.iter().map(|commit| commit["subject"].as_str().unwrap().to_owned()).collect()
    };
    let names: Vec<_> = (1..11).rev().map(|number| format!("commit {number}")).collect();
    assert_eq!((commits(&props["commits"]), &props["commits"]["total"]), (names, &json!(12)));
    let (_, page) = install.page(&at(history, &props["commits"]["nextCursor"])).await;
    let rest = &page["commits"];
    assert_eq!(
        (commits(rest), &rest["nextCursor"]),
        (vec!["commit 0".into(), "first".into()], &json!(null))
    );
    // The page of an older commit has the newest one.
    let newest = props["commits"]["items"][0]["hash"].clone();
    let (_, props) = install.page(&format!("{history}/{first}")).await;
    let newest = json!({ "commit": newest, "subject": "commit 10" });
    assert_eq!((&props["newest"], &props["commit"]["parent"]), (&newest, &json!(null)));

    // Close wants the head that the person saw.
    let second = install.commit("ana/bonds", "second").await;
    let (status, page) = install.act("draft/close", draft(json!({ "commit": first }))).await;
    assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(link)));
    assert_eq!(
        page["props"]["refused"],
        "Close refused: the draft has a new revision: load its page again"
    );
    let short = draft(json!({ "commit": &second[..7] }));
    assert_eq!(install.act("draft/close", short).await.0, StatusCode::BAD_REQUEST);
    let answer = install.act("draft/close", draft(json!({ "commit": second }))).await;
    assert_eq!(answer, (SEE, json!("/acme/projects/finance/drafts")));
    let (_, props) = install.page(link).await;
    assert_eq!(props["state"], "closed");

    // The code mode of the person.
    let on = json!({ "codeMode": true, "back": "/" });
    assert_eq!(install.act("code-mode", on).await, (SEE, json!("/")));
    assert_eq!(install.page("/acme").await.1["bar"]["codeMode"], true);

    // An archived project keeps its address. `archived.rs` has who reads it, and what it refuses.
    let answer = install.act("project/archive", json!({ "address": "finance" })).await;
    assert_eq!(answer, (SEE, json!("/acme")));
    let archived = &install.page("/acme").await.1["projects"][0]["archived"];
    assert_eq!(archived["person"], "ana@example.com");
    let (_, page) = install.act(create, finance).await;
    let errors = json!({ "address": "An archived project has this address. Change it." });
    assert_eq!(page["props"]["errors"], errors);
    let renamed = install.act("draft/rename", draft(json!({ "name": "Bonds" }))).await;
    assert_eq!(renamed.0, SEE);
}

/// Each address of a project opens it, and the app writes only the main one. The id is nowhere.
#[tokio::test(flavor = "multi_thread")]
async fn the_addresses_of_a_project() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    let install = Install::new().await;
    let finance = install.finance().await;
    let draft = install.commit("ana/bonds", "first").await;
    let publish = NewVersion {
        draft: "ana/bonds",
        commit: &CommitId::parse(&draft).unwrap(),
        title: "Bonds",
        published_by: ANA,
        aula: "1.9.0",
    };
    let main = install.publishes(&finance, &publish).await;
    let main = main.as_str();
    for (branch, commit) in [("ana/bonds", &*draft), ("main", main)] {
        let chapters = json!([chapter("one", "a")]);
        install.passed(branch, commit, "2026-12-01T10:00:00.000Z", chapters).await;
    }
    install.create("other").await;
    install.create("gone").await;
    assert_eq!(install.act("project/archive", json!({ "address": "gone" })).await.0, SEE);

    let rename = async |address: &str, new: &str, back: &str| {
        let body = json!({ "address": address, "name": "Money", "newAddress": new, "back": back });
        install.act("project/rename", body).await
    };
    // An address of another project, and a text that is no address: the page shows it again.
    let used = "Another project has this address. Change it.";
    let archived = "An archived project has this address. Change it.";
    let rule = "The address is not correct: an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit.";
    let page = "/acme/projects/finance/drafts?a=b";
    let capitals = "Use the address money: an address has 1 to 63 lowercase letters, digits, - and _, and starts with a letter or a digit.";
    for (new, error) in
        [("other", used), ("gone", archived), ("a b", rule), ("", rule), ("Money", capitals)]
    {
        let (status, shown) = rename("finance", new, page).await;
        assert_eq!((status, &shown["url"]), (StatusCode::OK, &json!(page)), "{new}");
        assert_eq!(shown["component"], "Branches");
        assert_eq!(shown["props"]["errors"], json!({ "address": error }), "{new}");
        // Nothing changed.
        assert_eq!(shown["props"]["project"]["name"], "finance");
    }

    assert_eq!(rename("finance", "money-course", page).await, (SEE, json!(page)));

    // Each page and each video link moves, with the rest of the path and the query.
    let link = async |path: &str| {
        let answer = install.send(path, &[("cookie", "aula-session=ana")]).await;
        let to = answer.headers().get(header::LOCATION).map(|to| to.to_str().unwrap().to_owned());
        (answer.status(), to)
    };
    let run = install.run("money-course", &draft).await;
    let mut paths: Vec<_> = ["", "/drafts", "/history", "/history/1", "/tree", "/tree/main/videos"]
        .into_iter()
        .chain(["/blob/main/videos/index.ts", "/runs", "/drafts/ana/bonds"])
        .chain([
            "/settings",
            "/changes/Ym9uZHMtYm9uZHMtYm9uZA/ana/bonds",
            "/commits/ana/bonds",
            "/history/1/changes/Ym9uZHMtYm9uZHMtYm9uZA",
        ])
        .map(|rest| ("/acme/projects/", rest.to_owned()))
        .collect();
    paths.extend([
        ("/acme/projects/", format!("/commits/ana/bonds/{draft}")),
        ("/acme/projects/", format!("/runs/{run}")),
        ("/acme/projects/", "/revisions/1/videos/bonds/ana/bonds?at=one.1".to_owned()),
        ("/acme/projects/", "/history/1/videos/bonds?at=one.1".to_owned()),
    ]);
    for (start, rest) in &paths {
        let new = format!("{start}money-course{rest}");
        assert_eq!(link(&format!("{start}finance{rest}")).await, (SEE, Some(new.clone())));
        let (status, body) = install.get(&new).await;
        let body = String::from_utf8(body).unwrap();
        assert_eq!(status, StatusCode::OK, "{new}: {body}");
        assert!(!body.contains(finance.as_str()), "{new}: {body}");
        assert!(!body.contains("finance"), "{new}: {body}");
    }
    // The link of a published video does not have the address.
    let video = install.video("money-course", "bonds").await;
    for path in ["/acme", "/acme/runs", &video] {
        let body = String::from_utf8(install.get(path).await.1).unwrap();
        assert!(body.contains("money-course") && !body.contains(finance.as_str()), "{path}");
    }
    // With no session, the browser signs in first.
    let answer = install.send("/acme/projects/finance", &[]).await;
    assert_eq!(answer.headers()[header::LOCATION], "/login?next=%2Facme%2Fprojects%2Ffinance");
    // The Code tab and the pictures work at each address.
    let (_, props) = install.page("/acme/projects/money-course/tree").await;
    assert_eq!(props["location"]["repo"], "money-course");

    // A page that was open before the change has the old address, and its link goes to the new one.
    let named = json!({ "address": "finance", "branch": "ana/bonds", "name": "Bonds" });
    let old = json!("/acme/projects/finance/drafts/ana/bonds");
    assert_eq!(install.act("draft/rename", named).await, (SEE, old));

    // An old address is not free, for each other project.
    assert_eq!(rename("other", "finance", "/acme").await.1["props"]["errors"]["address"], used);
    let new = json!({ "address": "finance", "name": "Finance" });
    let (_, page) = install.act("project/create", new).await;
    assert_eq!(page["props"]["errors"], json!({ "address": used }));

    // Back to the first address: no new row, and the other one stays.
    assert_eq!(rename("money-course", "finance", "/").await, (SEE, json!("/")));
    let rows: Vec<(String, bool)> = sqlx::query_as(
        "SELECT address, main FROM project_addresses WHERE project = $1 ORDER BY address",
    )
    .bind(finance.as_str())
    .fetch_all(&install.server.store.database)
    .await
    .unwrap();
    assert_eq!(rows, [("finance".to_owned(), true), ("money-course".to_owned(), false)]);
    let old = Some("/acme/projects/finance/drafts".to_owned());
    assert_eq!(link("/acme/projects/money-course/drafts").await, (SEE, old));
}

/// Two persons take one address at the same time: one gets it.
#[tokio::test(flavor = "multi_thread")]
async fn an_address_has_one_project() {
    let install = Install::new().await;
    let folders = || fs::read_dir(install.git_build.config.repositories()).unwrap();
    let made = tokio::join!(
        install.create("finance"),
        install.create("finance"),
        install.create("finance"),
        install.create("finance"),
    );
    let made = [made.0, made.1, made.2, made.3];
    assert_eq!(made.into_iter().filter(|made| *made).count(), 1);
    assert_eq!(folders().count(), 1);

    assert!(install.create("one").await && install.create("two").await);
    let (one, two) = (install.project("one").await, install.project("two").await);
    let new = Address::parse("new").unwrap();
    let person = install.server.allowed(1, Right::RenameProject).await;
    let renamed = tokio::join!(
        install.server.rename_project(&one, "One", &new, &person),
        install.server.rename_project(&two, "Two", &new, &person),
    );
    let (one, two) = (renamed.0.unwrap(), renamed.1.unwrap());
    assert!(one != two);
    let lost = install.project(if one { "two" } else { "one" }).await;
    assert_eq!(lost.address.as_str(), lost.name);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_activity_of_all_projects() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    let install = Install::new().await;
    let (component, props) = install.page("/acme/activity").await;
    assert_eq!(component, "Activity");
    let empty = json!({ "items": [], "previousCursor": null, "nextCursor": null });
    assert_eq!(props["activity"], empty);

    for (address, name) in [("finance", "Finance"), ("other", "Other")] {
        let new = json!({ "address": address, "name": name });
        assert_eq!(install.act("project/create", new).await.0, SEE);
    }
    // The second time, the name and the address are the same: no row.
    for from in ["finance", "course"] {
        let to = json!({
            "address": from, "name": "Finance course", "newAddress": "course", "back": "/",
        });
        assert_eq!(install.act("project/rename", to).await, (SEE, json!("/")));
    }

    // Three pushes, and what follows each one.
    aula_cloud_git_build::queue::start(&install.git_build);
    install.clone_of("course").await;
    let project = install.id("course").await;
    let (mut run, mut title, mut page) = (0, String::new(), String::new());
    for text in ["Intro", "second", "third"] {
        let commit = install.push("intro", text);
        install.git_build.follow_git(None).await.unwrap();
        let build = run_of(&install.server, &project, &commit, 1).await;
        run = ended(&install.server, build).await.run.key();
        title = install.server.store.run(build).await.unwrap().unwrap().task.to_string();
        // The run that the retry starts.
        page = commit;
    }
    for _ in 0..2 {
        let to = json!({ "address": "course", "branch": "intro", "name": "Fix the intro" });
        assert_eq!(install.act("draft/rename", to).await.0, SEE);
    }
    let again = install.act("run/retry", json!({ "run": run })).await;
    let next = run_of(&install.server, &project, &page, 2).await;
    assert_eq!(again, (SEE, json!(format!("/acme/projects/course/runs/{next}"))));
    let page = format!("/acme/projects/course/commits/intro/{page}");
    let ready = install.commit("intro", "fourth").await;
    let chapters = json!([chapter("one", "a")]);
    install.passed("intro", &ready, "2026-12-01T10:00:00.000Z", chapters).await;
    let publish = json!({ "address": "course", "branch": "intro", "commit": ready });
    assert_eq!(install.act("draft/publish", publish).await.0, SEE);
    let closed = install.commit("old", "fifth").await;
    let close = json!({ "address": "course", "branch": "old", "commit": closed });
    assert_eq!(install.act("draft/close", close).await.0, SEE);
    assert_eq!(install.act("project/archive", json!({ "address": "other" })).await.0, SEE);

    let texts = |props: &Value| -> Vec<String> {
        let items = props["activity"]["items"].as_array().unwrap();
        assert!(items.iter().all(|item| item["person"] == ANA));
        // Only a push is of the agent here.
        for item in items {
            let text = text_of_action(item);
            let pushed =
                text.starts_with("changed the draft") || text.starts_with("created the draft");
            assert_eq!(item["platform"], if pushed { "mcp" } else { "web" }, "{text}");
        }
        items.iter().map(text_of_action).collect()
    };
    // A retry of a build is only in code mode.
    let props = install.activity_of("ana", "all").await;
    assert_eq!(
        texts(&props)[2..4],
        [
            "published the draft Fix the intro in Finance course",
            "renamed the draft Intro to Fix the intro in Finance course",
        ]
    );
    install.sql("UPDATE person_settings SET code_mode = TRUE").await;
    let props = install.activity_of("ana", "all").await;
    let first = [
        "archived the project Other",
        "closed the draft fifth in Finance course",
        "published the draft Fix the intro in Finance course",
        &format!("retried {title} in Finance course"),
        "renamed the draft Intro to Fix the intro in Finance course",
        "changed the draft Intro in Finance course",
        "created the draft Intro in Finance course",
        "changed the address of the project Finance course from finance to course",
        "renamed the project Finance to Finance course",
        "created the project Other",
    ];
    assert_eq!(texts(&props), first);
    // The two pushes after the first one are one row. Each link is of the address that the project has now.
    // Ana is an admin, so the archived project has its link too.
    let (project, draft) = ("/acme/projects/course", "/acme/projects/course/drafts/intro");
    let old = "/acme/projects/course/drafts/old";
    let rows = [
        (1, Some("/acme/projects/other")),
        (1, Some(old)),
        (1, Some(draft)),
        (1, Some(&page)),
        (1, Some(draft)),
        (2, Some(draft)),
        (1, Some(draft)),
        (1, Some(project)),
        (1, Some(project)),
        (1, Some("/acme/projects/other")),
    ];
    let items = props["activity"]["items"].as_array().unwrap();
    let shown: Vec<_> = items
        .iter()
        .map(|item| (item["times"].as_u64().unwrap(), item["text"]["link"]["href"].as_str()))
        .collect();
    assert_eq!(shown, rows);
    // A new row does not move the rows of the next page.
    let new = json!({ "address": "third", "name": "Third" });
    assert_eq!(install.act("project/create", new).await.0, SEE);
    let all = "/acme/activity?view=all";
    let (_, page) = install.page(&at(all, &props["activity"]["nextCursor"])).await;
    assert_eq!(texts(&page), ["created the project Finance"]);
    assert_eq!(page["activity"]["nextCursor"], json!(null));
    // The page before it ends right before its first row.
    let (_, page) = install.page(&at(all, &page["activity"]["previousCursor"])).await;
    assert_eq!(texts(&page), first);
    let (url, page) = install.visit("ana", &at(all, &page["activity"]["previousCursor"])).await;
    assert_eq!(texts(&page)[..2], ["created the project Third", first[0]]);
    // The first page has no cursor in its URL.
    assert_eq!((&*url, &page["activity"]["previousCursor"]), (all, &json!(null)));
}

/// Ana, her agent and Bruno act by turns. `Mine` is the first choice, and has only what Ana and her agent did.
#[tokio::test(flavor = "multi_thread")]
async fn the_activity_of_one_person_and_of_all() {
    let install = Install::new().await;
    install.agent().await;
    install.sign_in("bruno").await;
    let create = async |person: &str, address: &str| {
        let new = json!({ "address": address, "name": address });
        let made = install.act_of(person, "project/create", new).await;
        assert_eq!(made.0, StatusCode::SEE_OTHER);
    };
    install.finance().await;
    let push = async |text: &str| {
        install.push("intro", text);
        install.git_build.follow_git(None).await.unwrap();
    };
    push("Intro").await;
    // The agent of Ana pushes three times, with an action of Bruno between two of them.
    for address in ["b1", "b2", "b3"] {
        push(address).await;
        create("bruno", address).await;
    }
    for address in ["a1", "b4", "a2", "b5", "a3", "a4", "a5", "a6", "a7", "a8", "a9"] {
        create(if address.starts_with('a') { "ana" } else { "bruno" }, address).await;
    }

    let rows = |props: &Value| -> Vec<Value> {
        let items = props["activity"]["items"].as_array().unwrap().iter();
        items
            .map(|row| json!([row["person"], row["platform"], text_of_action(row), row["times"]]))
            .collect()
    };
    let made =
        |by: &str, address: &str| json!([by, "web", format!("created the project {address}"), 1]);
    let pushed = |times: u8| json!([ANA, "mcp", "changed the draft Intro in finance", times]);
    let (_, mine) = install.page("/acme/activity").await;
    let first: Vec<_> = ["a9", "a8", "a7", "a6", "a5", "a4", "a3", "a2", "a1"]
        .map(|address| made(ANA, address))
        .into_iter()
        .chain([pushed(3)])
        .collect();
    assert_eq!(rows(&mine), first);
    let show = async |view: &str, cursor: &Value| {
        install.visit("ana", &at(&format!("/acme/activity?view={view}"), cursor)).await.1
    };
    let last = show("mine", &mine["activity"]["nextCursor"]).await;
    assert_eq!(rows(&last).last(), Some(&made(ANA, "finance")));
    assert!(rows(&last).iter().all(|row| row[0] == ANA));
    assert_eq!(last["activity"]["nextCursor"], json!(null));
    let back = show("mine", &last["activity"]["previousCursor"]).await;
    assert_eq!((rows(&back), &back["activity"]["previousCursor"]), (first, &json!(null)));

    let all = show("all", &json!(null)).await;
    let mut of_all = rows(&all);
    of_all.extend(rows(&show("all", &all["activity"]["nextCursor"]).await));
    let turns = [
        made(ANA, "a3"),
        made(BRUNO, "b5"),
        made(ANA, "a2"),
        made(BRUNO, "b4"),
        made(ANA, "a1"),
        made(BRUNO, "b3"),
        pushed(1),
        made(BRUNO, "b2"),
        pushed(1),
        made(BRUNO, "b1"),
        pushed(1),
    ];
    assert_eq!(of_all[6..17], turns);

    let (_, of_bruno) = install.page_of("bruno", "/acme/activity").await;
    let of_bruno = rows(&of_bruno);
    assert_eq!(of_bruno, ["b5", "b4", "b3", "b2", "b1"].map(|address| made(BRUNO, address)));
}

/// A person reads 120 runs in three pages, and comes back. A new run does not move the rows of the next pages.
#[tokio::test(flavor = "multi_thread")]
async fn the_runs_are_in_pages() {
    let install = Install::new().await;
    install.finance().await;
    let first = install.commit("ana/bonds", "first").await;
    let chapters = json!([chapter("one", "The interest is on 100.")]);
    install.passed("ana/bonds", &first, "2026-12-01T10:00:00.000Z", chapters).await;
    // Two builds have each time.
    let add = async |from: i64, to: i64| {
        let rows = r#"WITH copy AS (
               SELECT lpad(i::TEXT, 40, '0') AS copy, i, project, site, runs.*
               FROM builds JOIN tasks ON tasks.id = builds.task JOIN runs ON runs.task = tasks.id,
                 generate_series($1::BIGINT, $2::BIGINT) AS i WHERE "commit" = $3
             ), new AS (
               INSERT INTO tasks (project, kind, key) SELECT project, 'build', copy FROM copy RETURNING id, key
             ), build AS (
               INSERT INTO builds (task, "commit", subject, site)
               SELECT new.id, copy, i::TEXT, site FROM copy JOIN new ON key = copy
             ), revision AS (
               INSERT INTO revisions (project, branch, number, "commit", subject, pushed_at)
               SELECT project, 'ana/bonds', i, copy, i::TEXT, now() FROM copy ON CONFLICT DO NOTHING
             )
             INSERT INTO runs (task, asked_by, platform, state, report, created_at, ended_at)
             SELECT new.id, asked_by, platform, state, report, created_at + (i / 2) * interval '1 minute', ended_at
             FROM copy JOIN new ON key = copy ORDER BY i"#;
        let rows = sqlx::query(rows).bind(from).bind(to).bind(&first);
        rows.execute(&install.server.store.database).await.unwrap();
    };
    add(2, 120).await;
    let subjects = |page: &Value| -> Vec<String> {
        let items = page["items"].as_array().unwrap();
        items.iter().map(|item| item["detail"].as_str().unwrap().to_owned()).collect()
    };
    let rows = |from: i64, to: i64| -> Vec<String> {
        (to..=from).rev().map(|n| if n == 1 { "first".to_owned() } else { n.to_string() }).collect()
    };
    for address in [None, Some("finance")] {
        let path =
            address.map_or("/acme/runs".to_owned(), |at| format!("/acme/projects/{at}/runs"));
        let show =
            async |cursor: &Value| install.visit("ana", &at(&path, cursor)).await.1["runs"].take();
        let newest = install.page(&path).await.1["runs"].take();
        assert_eq!((subjects(&newest), &newest["previousCursor"]), (rows(120, 71), &json!(null)));
        add(121, 125).await;
        let second = show(&newest["nextCursor"]).await;
        assert_eq!(subjects(&second), rows(70, 21));
        let last = show(&second["nextCursor"]).await;
        assert_eq!((subjects(&last), &last["nextCursor"]), (rows(20, 1), &json!(null)));
        let back = show(&last["previousCursor"]).await;
        assert_eq!(subjects(&back), rows(70, 21));
        let back = show(&back["previousCursor"]).await;
        assert_eq!(subjects(&back), rows(120, 71));
        let back = show(&back["previousCursor"]).await;
        assert_eq!((subjects(&back), &back["previousCursor"]), (rows(125, 76), &json!(null)));
        install
            .sql("DELETE FROM tasks USING builds WHERE task = id AND subject IN ('121', '122', '123', '124', '125')")
            .await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_health_of_the_server() {
    let install = Install::new().await;
    let health = async |host: &str| {
        let request = Request::builder().uri("/health").header(header::HOST, host);
        let request = request.body(Body::empty()).unwrap();
        let answer = router(&install.server).oneshot(request).await.unwrap();
        assert_eq!(answer.headers()[header::CACHE_CONTROL], "private, no-store");
        answer.status()
    };
    for host in ["10.1.2.3:8787", "app.test"] {
        assert_eq!(health(host).await, StatusCode::OK);
    }
    install.server.store.database.close().await;
    assert_eq!(health("10.1.2.3:8787").await, StatusCode::SERVICE_UNAVAILABLE);
}

/// Ana is the owner. Bruno signed in as a writer, and his browser stays the same.
#[tokio::test(flavor = "multi_thread")]
async fn an_admin_archives_a_project_and_changes_a_role() {
    let install = Install::new().await;
    for address in ["finance", "money"] {
        assert!(install.create(address).await);
    }
    install.agent().await;
    install.sign_in("bruno").await;
    let ana =
        json!({ "id": "ana", "email": ANA, "role": "owner", "roleSet": null, "removable": false });
    let bruno = |role: &str, set: &Value| json!({ "id": "bruno", "email": BRUNO, "role": role, "roleSet": set, "removable": true });
    let set = |person: &str, role: &str| json!({ "person": person, "role": role });
    let refused = |(status, page): (StatusCode, Value), why: &str| {
        assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &json!(why)));
    };

    // Only an admin sees the people.
    let (_, props) = install.page("/acme/people").await;
    assert_eq!(props["people"]["items"], json!([ana, bruno("writer", &json!(null))]));
    let no_people = "The role Admin is necessary to see the people and change a role. An organization admin can give it.";
    let (component, props) = install.page_of("bruno", "/acme/people").await;
    let said = (&*component, &props["status"], &props["message"]);
    assert_eq!(said, ("Error", &json!(403), &json!(no_people)));
    refused(install.act_of("bruno", "people/role", set("bruno", "admin")).await, no_people);
    let no_archive =
        "The role Admin is necessary to archive a project. An organization admin can give it.";
    let finance = json!({ "address": "finance" });
    refused(install.act_of("bruno", "project/archive", finance.clone()).await, no_archive);

    // Nobody changes the role of the owner, and nobody gives it.
    let one = "Only the owner and an install admin can change the owner.";
    for (person, role) in [("ana", "writer"), ("ana", "owner"), ("bruno", "owner")] {
        refused(install.act("people/role", set(person, role)).await, one);
    }
    assert_eq!(install.act("people/role", set("carla", "admin")).await.0, StatusCode::NOT_FOUND);

    // A change works at the next request of the person.
    let done = install.act("people/role", set("bruno", "admin")).await;
    assert_eq!(done, (StatusCode::SEE_OTHER, json!("/acme/people")));
    let (_, props) = install.page("/acme/people").await;
    let items = &props["people"]["items"];
    assert_eq!(items[1]["roleSet"]["person"], ANA);
    assert_eq!(*items, json!([ana, bruno("admin", &items[1]["roleSet"])]));
    let archived = install.act_of("bruno", "project/archive", finance).await;
    assert_eq!(archived, (StatusCode::SEE_OTHER, json!("/acme")));
    let (_, home) = install.page("/acme").await;
    let archived = &home["projects"][1]["archived"];
    assert_eq!(
        (&archived["person"], &home["projects"][0]["archived"]),
        (&json!(BRUNO), &json!(null))
    );
    let (_, props) = install.page("/acme/projects/finance").await;
    assert_eq!(&props["project"]["archived"], archived);
    let list = install.tool("list", json!({})).await;
    let list = list["content"][0]["text"].as_str().unwrap();
    let at = archived["time"].as_str().unwrap();
    let line =
        format!("ARCHIVED: finance (acme/finance), archived by {BRUNO} at {at}: no version yet");
    assert!(list.contains(&line), "{list}");

    // An admin who takes their own role away goes to the page Projects.
    let gone = install.act_of("bruno", "people/role", set("bruno", "writer")).await;
    assert_eq!(gone, (StatusCode::SEE_OTHER, json!("/acme")));
    let (_, props) = install.page("/acme/people").await;
    let row = &props["people"]["items"][1];
    assert_eq!((&row["role"], &row["roleSet"]["person"]), (&json!("writer"), &json!(BRUNO)));
    let money = json!({ "address": "money" });
    refused(install.act_of("bruno", "project/archive", money).await, no_archive);

    // The answer goes to the page of the list with the person.
    for at in 0..9 {
        install.sign_in(&format!("person-{at}")).await;
    }
    let done = install.act("people/role", set("person-8", "admin")).await;
    assert_eq!(done, (StatusCode::SEE_OTHER, json!("/acme/people?cursor=10")));
    let (_, page) = install.page("/acme/people?cursor=10").await;
    let people = &page["people"];
    assert_eq!((&people["start"], &people["total"]), (&json!(10), &json!(11)));
    assert_eq!(people["items"][0]["role"], "admin");

    // So does the answer to a person who is not added, which has its error.
    let member = "person-8@example.com";
    let again = json!({ "email": member, "role": "reader" });
    let (_, page) = install.act("people/add", again).await;
    assert_eq!(page["url"], "/acme/people?cursor=10");
    let row = &page["props"]["people"]["items"][0];
    assert_eq!((&row["email"], &row["role"]), (&json!(member), &json!("admin")));
    let why = format!("{member} is a member. Change the role in the list.");
    assert_eq!(page["props"]["errors"], json!({ "email": why }));
}

/// `git commit --amend` and `git rebase` keep the date of the commit, and a person can get a new email.
#[tokio::test(flavor = "multi_thread")]
async fn a_push_gives_the_draft_its_own_time_and_person() {
    let install = Install::new().await;
    install.finance().await;
    install.sign_in("bruno").await;
    let (project, bruno) = (install.id("finance").await, PersonId::of("bruno".to_owned()));
    let push = |text: &str| {
        let old = "--date=2026-01-05T10:00:00Z";
        install.git(&["commit", "-q", "--allow-empty", old, "-m", text]);
        install.git(&["push", "-q", "origin", "HEAD:ana/late"]);
    };
    let follow = async |by: By<'_>| {
        install.git_build.follow(&project, "ana/late", by).await.unwrap();
        let row = "SELECT pushed_by, pushed_at FROM revisions ORDER BY number DESC";
        let row = sqlx::query_as::<_, (String, DateTime<Utc>)>(row);
        row.fetch_one(&install.server.store.database).await.unwrap()
    };

    // The push of Ana lost its row: git knows the date and the email of the commit. The same head changes nothing.
    push("first");
    let of_git = ("ana".to_owned(), "2026-01-05T10:00:00Z".parse().unwrap());
    assert_eq!(follow(By::Git).await, of_git);
    assert_eq!(follow(By::Push(&bruno)).await, of_git);

    // Bruno pushes a commit that has the email of Ana and the old date.
    let before = Utc::now();
    push("second");
    let pushed = follow(By::Push(&bruno)).await;
    assert!(pushed.0 == "bruno" && pushed.1 >= before, "{pushed:?}");
    install.sql("UPDATE people SET email = 'bruno@new.test' WHERE id = 'bruno'").await;
    assert_eq!(follow(By::Git).await, pushed);
    let (_, props) = install.page("/acme/projects/finance/drafts").await;
    let row = &props["branches"][0];
    assert_eq!((&row["author"], &row["time"]), (&json!("bruno@new.test"), &json!(iso(pushed.1))));
}

/// What a person with code mode off can know: which revision a page shows, and if a newer one is ready.
#[tokio::test(flavor = "multi_thread")]
async fn the_revisions_of_a_draft_say_which_videos_a_page_shows() {
    const DRAFT: &str = "/acme/projects/finance/drafts/ana/bonds";
    let install = Install::with(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    install.finance().await;
    install.agent().await;
    let video =
        |number: i64| format!("/acme/projects/finance/revisions/{number}/videos/bonds/ana/bonds");
    let link = |number: i64| format!("http://app.test{}", video(number));
    let shown = async |number: i64| {
        let (_, props) = install.page(&video(number)).await;
        props["bar"]["draft"]["revision"].clone()
    };
    let passed = async |commit: &str, day: u8| {
        let chapters = json!([chapter("one", "a")]);
        let at = format!("2026-12-0{day}T10:00:00.000Z");
        install.passed("ana/bonds", commit, &at, chapters).await;
    };
    let numbers = |props: &Value| {
        let older = props["older"].as_array().unwrap().iter();
        let rows = iter::once(&props["newest"]).chain(older);
        rows.map(|row| json!([row["number"], row["subject"], row["video"]])).collect::<Vec<_>>()
    };

    let first = install.commit("ana/bonds", "first").await;
    let (_, props) = install.page(DRAFT).await;
    assert_eq!((numbers(&props), &props["shown"]), (vec![json!([1, "first", null])], &json!(null)));
    passed(&first, 1).await;
    let newest = json!({ "number": 1, "newest": 1, "state": "passed", "ready": null });
    assert_eq!(shown(1).await, newest);

    // A push of three commits is one revision: its newest commit. The videos of revision 1 stay on the page.
    install.git(&["commit", "-q", "--allow-empty", "-m", "a"]);
    install.git(&["commit", "-q", "--allow-empty", "-m", "b"]);
    let second = install.commit("ana/bonds", "second").await;
    // A push that comes again, and the check of git, make no other revision.
    let project = install.id("finance").await;
    let by = ana();
    let follow = || install.git_build.follow(&project, "ana/bonds", By::Close(&by));
    let (one, two) = tokio::join!(follow(), follow());
    assert!(one.is_ok() && two.is_ok());
    let (_, props) = install.page(DRAFT).await;
    let rows = vec![json!([2, "second", null]), json!([1, "first", link(1)])];
    assert_eq!((numbers(&props), &props["shown"]), (rows, &json!(1)));
    let waits = json!({ "number": 1, "newest": 2, "state": null, "ready": null });
    assert_eq!(shown(1).await, waits);
    let card_of = async |number: i64| {
        let shown = install.tool("show", json!({ "links": [link(number)] })).await;
        let watched = install.tool("watch", json!({ "link": link(number) })).await;
        let draft = shown["structuredContent"]["cards"][0]["draft"].clone();
        (draft, watched["structuredContent"]["state"].clone())
    };
    let old =
        json!({ "name": "first", "state": "open", "revision": 1, "newest": 2, "ready": null });
    assert_eq!(card_of(1).await.0, old);
    // The newest revision has no build yet: it waits.
    let new =
        json!({ "name": "first", "state": "open", "revision": 2, "newest": 2, "ready": null });
    assert_eq!(card_of(2).await, (new, json!("loading")));
    let refusal = async |number: i64| {
        let (_, props) = install.page(&video(number)).await;
        // The arrow of the page of the error goes to the draft too.
        assert_eq!(props["bar"]["up"]["level"]["href"], DRAFT);
        props["message"].clone()
    };
    let turn = "the video waits for its turn: open this link again in a few minutes";
    assert_eq!(refusal(2).await, turn);
    let (_, list) = install.page("/acme/projects/finance/drafts").await;
    assert_eq!(list["branches"][0]["revision"], 2);

    // The new revision is ready: the page of the old one has the link of the same video.
    passed(&second, 2).await;
    let ready = json!({ "number": 2, "link": video(2) });
    let old = json!({ "number": 1, "newest": 2, "state": "passed", "ready": ready });
    assert_eq!(shown(1).await, old);

    // The card, and the texts of the tools.
    let card = install.tool("show", json!({ "links": [link(1)] })).await;
    let of_card = &card["structuredContent"]["cards"][0]["draft"];
    let old = json!({ "name": "first", "state": "open", "revision": 1, "newest": 2, "ready": 2 });
    assert_eq!(of_card, &old);
    let text = card["content"][0]["text"].as_str().unwrap();
    assert!(
        text.contains("draft ana/bonds, revision 1 of 2, not the newest, revision 2 is ready"),
        "{text}"
    );
    let now =
        install.tool("draft", json!({ "address": "acme/finance", "branch": "ana/bonds" })).await;
    let text = now["content"][0]["text"].as_str().unwrap();
    let head = format!("(ana/bonds) in acme/finance: revision 2 @{second}, ");
    assert!(text.contains(&head), "{text}");

    // The video of revision 1 is not in revision 3: its page has the link of the draft.
    let third = install.commit("ana/bonds", "third").await;
    passed(&third, 3).await;
    install.edits_site(&third, |site| site.videos.clear()).await;
    assert_eq!(shown(1).await["ready"], json!({ "number": 3, "link": DRAFT }));

    // A close and an open again count no revision: only the next push does.
    let close = json!({ "address": "finance", "branch": "ana/bonds", "commit": third });
    assert_eq!(install.act("draft/close", close).await.0, StatusCode::SEE_OTHER);
    let (_, props) = install.page(DRAFT).await;
    assert_eq!((&props["state"], &props["newest"]["number"]), (&json!("closed"), &json!(3)));
    let fourth = install.commit("ana/bonds", "fourth").await;
    let (_, props) = install.page(DRAFT).await;
    assert_eq!((&props["state"], &props["newest"]["number"]), (&json!("open"), &json!(4)));

    // No build starts for the newest revision of a closed draft, or for an older revision.
    let not_ready = "the video is not ready: ask your agent to look at its draft";
    assert_eq!(refusal(4).await, turn);
    let close = json!({ "address": "finance", "branch": "ana/bonds", "commit": fourth });
    assert_eq!(install.act("draft/close", close).await.0, StatusCode::SEE_OTHER);
    assert_eq!((refusal(4).await, card_of(4).await.1), (json!(not_ready), json!("error")));
    install.commit("ana/bonds", "fifth").await;
    assert_eq!((refusal(4).await, card_of(4).await.1), (json!(not_ready), json!("error")));

    // A revision that the draft does not have.
    assert_eq!(refusal(9).await, "No revision 9 in this draft.");
    let link = link(9);
    let none = install.tool("show", json!({ "links": [link] })).await;
    let why = format!(
        "show refused:\n{link} is not a link of a video of this app: No revision 9 in this draft."
    );
    assert_eq!((&none["isError"], &none["content"][0]["text"]), (&json!(true), &json!(why)));

    // Code mode adds the commit.
    let on = json!({ "codeMode": true, "back": "/" });
    install.act("code-mode", on).await;
    let (_, props) = install.page(DRAFT).await;
    assert_eq!(props["older"][3]["commit"], first);
}

/// The author of a commit is a text that nobody checks: no page shows it.
#[tokio::test(flavor = "multi_thread")]
async fn a_page_names_the_person_who_pushed_published_or_closed() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    let install = Install::new().await;
    let finance = install.finance().await;
    install.agent().await;
    install.sign_in("bruno").await;
    let head = || install.git(&["rev-parse", "HEAD"]);

    // Ana pushes the first draft, and Bruno publishes it.
    let first = install.commit("ana/bonds", "first").await;
    let publish = NewVersion {
        draft: "ana/bonds",
        commit: &CommitId::parse(&first).unwrap(),
        title: "Bonds",
        published_by: BRUNO,
        aula: "1.9.0",
    };
    let main = install.publishes(&finance, &publish).await;
    install.git(&["fetch", "-q", "origin", "main"]);
    install.git(&["reset", "-q", "--hard", "FETCH_HEAD"]);

    // Bruno pushes a commit with another author, and with the message of a version that Ana published.
    let message = install.git(&["log", "-1", "--format=%B"]).replace(BRUNO, ANA);
    let author = "--author=Someone <someone@other.test>";
    let committer = format!("user.email={BRUNO}");
    install.git(&["-c", &committer, "commit", "-q", "--allow-empty", author, "-m", &message]);
    install.git(&["push", "-q", "origin", "HEAD:bruno/loans"]);
    install.sets_draft("bruno/loans").await;
    let second = head();

    let (_, props) = install.page("/acme/projects/finance/drafts").await;
    let rows = props["branches"].as_array().unwrap().iter();
    let mut authors: Vec<_> = rows.map(|row| json!([row["branch"], row["author"]])).collect();
    authors.sort_by_key(Value::to_string);
    assert_eq!(authors, [json!(["ana/bonds", ANA]), json!(["bruno/loans", BRUNO])]);
    let page = "/acme/projects/finance/drafts/bruno/loans";
    let (_, props) = install.page(page).await;
    assert_eq!(json!([props["newest"]["author"], props["closed"]]), json!([BRUNO, null]));
    let (_, props) = install.page("/acme/projects/finance/commits/bruno/loans").await;
    for (at, (branch, commit)) in
        [("bruno/loans", &*second), ("main", main.as_str())].into_iter().enumerate()
    {
        assert_eq!(
            json!([props["commits"]["items"][at]["hash"], props["commits"]["items"][at]["author"]]),
            json!([commit, BRUNO])
        );
        let page = format!("/acme/projects/finance/commits/{branch}/{commit}");
        let (_, props) = install.page(&page).await;
        assert_eq!(props["commit"]["author"], BRUNO);
    }
    let (_, props) =
        install.page(&format!("/acme/projects/finance/commits/ana/bonds/{first}")).await;
    assert_eq!(props["commit"]["author"], ANA);
    let given = install.tool("project", json!({ "address": "acme/finance" })).await;
    let given = given["content"][0]["text"].as_str().unwrap();
    assert!(given.contains(&format!("version 1, \"Bonds\", published by {BRUNO}")), "{given}");
    assert!(given.contains(&format!("(bruno/loans) revision 1, pushed by {BRUNO}: ")), "{given}");

    // Ana closes the draft of Bruno. A close of an old page changes nothing.
    let close =
        |commit: &str| json!({ "address": "finance", "branch": "bruno/loans", "commit": commit });
    assert_eq!(install.act("draft/close", close(&second)).await.0, SEE);
    let (_, props) = install.page(page).await;
    let closed = props["closed"].clone();
    assert_eq!(json!([props["newest"]["author"], closed["person"]]), json!([BRUNO, ANA]));
    assert!(closed["time"].as_str().unwrap().ends_with(".000Z"), "{closed}");
    assert_eq!(install.act_of("bruno", "draft/close", close(&second)).await.0, SEE);
    assert_eq!(install.page(page).await.1["closed"], closed);
    let activity = install.activity_of("ana", "all").await;
    let closes = activity["activity"]["items"].as_array().unwrap().iter();
    let closes = closes.filter(|row| text_of_action(row).starts_with("closed the draft"));
    assert_eq!(closes.count(), 1);

    // A push opens the draft again, and a refused close names nobody.
    let third = install.commit("bruno/loans", "third").await;
    assert_eq!(
        json!([install.page(page).await.1["state"], install.page(page).await.1["closed"]]),
        json!(["open", null])
    );
    assert_eq!(install.act_of("bruno", "draft/close", close(&second)).await.0, StatusCode::OK);
    assert_eq!(install.page(page).await.1["closed"], json!(null));
    assert_eq!(install.act_of("bruno", "draft/close", close(&third)).await.0, SEE);
    assert_eq!(install.page(page).await.1["closed"]["person"], BRUNO);
}

/// The title of the tab of the browser, in the HTML of each page.
#[tokio::test(flavor = "multi_thread")]
async fn each_page_has_a_title() {
    let install = Install::new().await;
    install.finance().await;
    install.sql("UPDATE projects SET name = 'Finance course'").await;
    let commit = install.commit("ana/bonds", "Explain two bonds\n\nWith a table.").await;
    install.sql("UPDATE drafts SET name = 'Two bonds'").await;
    let chapters = json!([chapter("one", "a")]);
    install.passed("ana/bonds", &commit, "2026-12-01T10:00:00.000Z", chapters).await;

    let run = install.run("finance", &commit).await;
    let titles = [
        ("/acme", "aula-cloud"),
        ("/acme/activity", "Activity · aula-cloud"),
        ("/acme/people", "People · aula-cloud"),
        ("/acme/runs", "Runs · aula-cloud"),
        ("/acme/projects/finance", "Finance course · aula-cloud"),
        ("/acme/projects/finance/drafts", "Drafts · Finance course · aula-cloud"),
        ("/acme/projects/finance/history", "History · Finance course · aula-cloud"),
        ("/acme/projects/finance/downloads", "Downloads · Finance course · aula-cloud"),
        ("/acme/projects/finance/settings", "Settings · Finance course · aula-cloud"),
        ("/acme/projects/finance/tree", "Code · Finance course · aula-cloud"),
        ("/acme/projects/finance/runs", "Runs · Finance course · aula-cloud"),
        ("/acme/projects/finance/drafts/ana/bonds", "Two bonds · Finance course · aula-cloud"),
        (
            "/acme/projects/finance/commits/ana/bonds",
            "Commits of Two bonds · Finance course · aula-cloud",
        ),
        (
            &format!("/acme/projects/finance/commits/ana/bonds/{commit}"),
            "Explain two bonds · Finance course · aula-cloud",
        ),
        (
            &format!("/acme/projects/finance/runs/{run}"),
            &format!("Run {run} · Finance course · aula-cloud"),
        ),
        (
            "/acme/projects/finance/revisions/1/videos/bonds/ana/bonds",
            "Bonds · Finance course · aula-cloud",
        ),
    ];
    for (path, title) in titles {
        let html = String::from_utf8(install.get(path).await.1).unwrap();
        let title = format!("<title data-inertia=\"\">{title}</title>");
        assert!(html.contains(&title), "{path}: {html}");
    }
    // Only a visit gets the error page: another request gets text.
    let (_, props) = install.page("/acme/projects/finance/history/7").await;
    assert_eq!(props["head"]["title"], "Error 404 · aula-cloud");

    // A run knows the subject of the commit of its build.
    let (_, props) = install.page(&format!("/acme/projects/finance/runs/{run}")).await;
    assert_eq!(props["run"]["detail"], "Explain two bonds");
    let (_, props) =
        install.page(&format!("/acme/projects/finance/commits/ana/bonds/{commit}")).await;
    let texts = (&props["commit"]["subject"], &props["commit"]["body"]);
    assert_eq!(texts, (&json!("Explain two bonds"), &json!("With a table.")));
}
