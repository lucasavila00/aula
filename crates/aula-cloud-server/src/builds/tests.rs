//! Builds of a small repository with the aula program of this checkout, from the push to the player.
//! npm, the CDN and the speech are those of the tests of `crates/aula-cloud-build`.

#[expect(dead_code, reason = "the tests of the build runner use the rest")]
#[path = "../../../aula-cloud-build/tests/support/mod.rs"]
pub mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use aula_git_server::{CommitId, Push};
use axum::http::{HeaderMap, StatusCode, header};
use reqwest::redirect::Policy;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use tokio::time::{sleep, timeout};
use url::Url;

use super::{Refused, retry};
use crate::activity::Actor;
use crate::answer::Failure;
use crate::bucket::tests::{TestBucket, key, place};
use crate::database::tests::{Databases, password};
use crate::grants::{card_url, frame_url};
use crate::pages::tests::ana;
use crate::projects::{Address, Owner, Project, ProjectId, Unarchived};
use crate::queue;
use crate::records::BuildId;
use crate::server::{Server, router};
use crate::settings::{Limits, Origin, Settings, Sources};
use crate::sign_in::Renewed;
use crate::web_app::WebApp;

const ANA: &str = "ana@acme.com";
/// The sign-ins of `sign_in`: the one of the browser, and the one of the chat.
const BROWSER: i64 = 1;
const CHAT: i64 = 2;
const VOICE: &str = "phonon/zoey";

/// The lite player of the package of aula.
const LITE: &[u8] = b"<p>the lite player</p>";

/// Makes the package `version` of aula the one package of the repository, and gives it to the registry.
fn lock_aula(fakes: &mut support::Server, version: &str) {
    let program = json!({ "version": version, "aulaProgram": { "commit": "" } }).to_string();
    let archive = support::tarball(&[
        ("package/package.json", program.as_bytes()),
        ("package/dist/lite.html", LITE),
    ]);
    fakes.lock("@beff/aula-cli", &archive, |_| ());
    let sha256 = format!("{:x}", Sha256::digest(LITE));
    let about = json!({
        "dist": { "tarball": "https://registry.npmjs.org/@beff/aula-cli/-/package-1.0.0.tgz" },
        "aulaPlayer": {
            "lite": "lite.html",
            "files": { "lite.html": { "file": "dist/lite.html", "sha256": sha256 } },
        },
    });
    let path = format!("/registry/@beff/aula-cli/{version}");
    fakes.shared.files.lock().unwrap().insert(path, about.to_string().into_bytes());
}

pub struct Install {
    pub server: Arc<Server>,
    pub fakes: support::Server,
    pub databases: Databases,
    pub bucket: TestBucket,
    http: reqwest::Client,
    listens: JoinHandle<std::io::Result<()>>,
    /// The queue of the builds, with one place.
    pub queue: JoinHandle<()>,
}

/// The settings of an install in `folder`, at `port`, with the names of the release `names` in `data`. npm, the
/// releases, the CDN and the speech are at `fakes`. `database` is of the same release.
/// `bucket` is the name of the bucket.
pub fn settings(
    folder: &Path,
    fakes: &Url,
    hourly: u32,
    names: &str,
    port: u16,
    database: Url,
    bucket: &str,
) -> Settings {
    let origin = |host: &str| {
        let host = format!("{host}:{port}");
        let url = format!("http://{host}");
        Origin { root: Url::parse(&url).unwrap(), url, host }
    };
    Settings {
        app: origin("127.0.0.1"),
        media: origin("localhost"),
        issuer: "http://issuer.test".to_owned(),
        client_id: "aula".to_owned(),
        client_secret: "secret".to_owned(),
        forced_admin: ANA.to_owned(),
        data: folder.join("data"),
        database,
        database_password: password(),
        repositories: folder.join(format!("data/repositories-{names}")),
        builds: folder.join("builds"),
        s3: place(bucket),
        s3_key: key(),
        language: "en".to_owned(),
        speech: fakes.clone(),
        limits: Limits {
            builds_per_person_per_hour: hourly.try_into().unwrap(),
            builds_at_once: 1.try_into().unwrap(),
            tokens_per_person_per_hour: 1.try_into().unwrap(),
            tool_calls_per_person_per_hour: 5.try_into().unwrap(),
        },
        sources: Sources {
            npm: fakes.join("registry/").unwrap(),
            releases: fakes.join("releases/").unwrap(),
            cdn: fakes.clone(),
        },
    }
}

impl Install {
    /// An install that listens, with a project at `finance`. A person has `hourly` builds in an hour.
    pub async fn new(hourly: u32) -> Self {
        let mut fakes = support::Server::start().await;
        fakes.keep_program();
        lock_aula(&mut fakes, &support::version());
        let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
        let (server, listens) = Self::serve(&fakes, &databases, &bucket, hourly, "052", 0).await;
        assert!(
            server
                .create_project(&address("finance"), "finance", Actor::web(&ana()))
                .await
                .unwrap()
        );
        fakes.files = {
            let mut files = support::repository(Some(&server.settings.app.url));
            for name in ["package.json", "package-lock.json"] {
                files.insert(name.to_owned(), fakes.files[name].clone());
            }
            files
        };
        let queue = queue::start(&server);
        let mut install = Self { server, fakes, databases, bucket, http: client(), listens, queue };
        install.narrator(VOICE);
        install
    }

    /// Starts a server on the volumes of the install, with the names of the release `names` in `data`, at `port` (0: a free one).
    async fn serve(
        fakes: &support::Server,
        databases: &Databases,
        bucket: &TestBucket,
        hourly: u32,
        names: &str,
        port: u16,
    ) -> (Arc<Server>, JoinHandle<std::io::Result<()>>) {
        let listener = TcpListener::bind(("127.0.0.1", port)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let database = databases.url(names);
        let settings =
            settings(&fakes.at(""), &fakes.install.app, hourly, names, port, database, &bucket.0);
        let server = Server::open(settings, web_app()).await.unwrap();
        let person = "INSERT INTO people (id, subject, email) VALUES ('ana', 'ana', $1) ON CONFLICT DO NOTHING";
        sqlx::query(person).bind(ANA).execute(&server.database).await.unwrap();
        // The program of this checkout is in no release.
        let kept = server.install.programs.join(format!("aula-{}", support::version()));
        if !kept.exists() {
            std::os::unix::fs::symlink(support::aula(), kept).unwrap();
        }
        let app = router(&server).unwrap();
        (server, tokio::spawn(async move { axum::serve(listener, app).await }))
    }

    /// Takes the one place of the queue, until `free`.
    pub async fn occupy(&self) {
        // No page shows a project with no address.
        self.sql("INSERT INTO projects (id, name) VALUES ('00000000-0000-0000-0000-000000000000', 'occupied')").await;
        self.sql(
            r#"INSERT INTO builds (id, project, branch, "commit", subject, n, state, pushed_by, platform, created_at, lock_token, lock_until)
               VALUES ('occupied', '00000000-0000-0000-0000-000000000000', 'draft', '0', '', 1, 'running', 'ana', 'web', '2026-01-01T00:00:00.000Z', 'other', 'infinity')"#,
        )
        .await;
    }

    pub async fn free(&self) {
        self.sql("DELETE FROM builds WHERE id = 'occupied'").await;
        self.sql("DELETE FROM projects WHERE name = 'occupied'").await;
        self.server.queue.notify_one();
    }

    /// Stops the server, empties the volume `builds`, and starts the server with the names of the release
    /// `names` in `data`.
    async fn reset(&mut self, names: &str) {
        self.stop().await;
        fs::remove_dir_all(&self.server.settings.builds).unwrap();
        self.start(names).await;
    }

    /// Frees the port of the install.
    pub async fn close(&mut self) {
        self.listens.abort();
        assert!((&mut self.listens).await.unwrap_err().is_cancelled());
    }

    /// Listens at the port of the install again.
    pub async fn listen(&mut self) {
        let port = self.server.settings.app.root.port().unwrap();
        let listener = TcpListener::bind(("127.0.0.1", port)).await.unwrap();
        let app = router(&self.server).unwrap();
        self.listens = tokio::spawn(async move { axum::serve(listener, app).await });
    }

    async fn stop(&mut self) {
        self.close().await;
        self.queue.abort();
        assert!((&mut self.queue).await.unwrap_err().is_cancelled());
        self.server.database.close().await;
        // An open connection can keep the stopped server in the process of the test.
        self.server._data_lock.unlock().unwrap();
    }

    async fn start(&mut self, names: &str) {
        let port = self.server.settings.app.root.port().unwrap();
        (self.server, self.listens) =
            Self::serve(&self.fakes, &self.databases, &self.bucket, 10, names, port).await;
        self.queue = queue::start(&self.server);
        self.http = client();
    }

    /// The person `ana` signs in, in the browser and in a chat.
    pub async fn sign_in(&self) {
        let ana = format!("{:x}", Sha256::digest("ana"));
        let rows = format!(
            r#"INSERT INTO sign_ins (id, person, upstream, confirmed_at, cookie) OVERRIDING SYSTEM VALUE
                 VALUES ({BROWSER}, 'ana', '', '2255-01-01', '{ana}'), ({CHAT}, 'ana', '', '2255-01-01', NULL);
               INSERT INTO oauth_grants (id, client, redirect_uri, scope, code_challenge, code, code_used, code_ends)
                 VALUES ({CHAT}, 'chat', '', '', '', '', TRUE, 'epoch');
               ALTER TABLE sign_ins ALTER id RESTART WITH 3;
               INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES ('{ana}', {CHAT}, '2255-01-01');"#
        );
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&self.server.database).await.unwrap();
    }

    pub fn narrator(&mut self, voice: &str) {
        let theme = format!(
            "export default {{ narration: {{ narrator: \"{voice}\", prebuiltVoices: [\"{voice}\"] }} }};"
        );
        self.fakes.files.insert("theme.ts".to_owned(), theme);
    }

    /// Commits the files of the repository, pushes them and starts their build: the commit.
    pub async fn push(&self) -> String {
        let commit = self.commit().await;
        self.accept(&commit).await;
        commit
    }

    /// Commits the files of the repository, and moves the draft of the project to it: the commit.
    async fn commit(&self) -> String {
        let (repository, commit) = self.fakes.commit(|_| ());
        let bare = format!("{}.git", self.finance().await.key());
        let bare = self.server.settings.repositories.join(bare);
        let refs = format!("{commit}:refs/heads/draft");
        let pushed = Command::new("git")
            .args(["--git-dir", repository.to_str().unwrap(), "push", "--quiet"])
            .args([bare.to_str().unwrap(), &refs])
            .status();
        assert!(pushed.unwrap().success());
        commit
    }

    /// Pushes the files of the repository, and waits until their build passes: the requests for speech.
    async fn spoken(&self) -> Vec<String> {
        self.fakes.shared.requests.lock().unwrap().clear();
        let id = self.build(&self.push().await, 1).await;
        let (state, error) = self.ended(&id).await;
        assert_eq!(state, "Passed", "{error}");
        let requests = self.fakes.shared.requests.lock().unwrap();
        let mut speech: Vec<_> = requests
            .iter()
            .filter_map(|request| request.strip_prefix("POST /speech?voice=phonon%2Fzoey "))
            .map(str::to_owned)
            .collect();
        speech.sort();
        speech
    }

    async fn accept(&self, commit: &str) {
        self.pushed("ana", commit).await.unwrap();
    }

    /// What the server does after a push of `person` moved the draft to `commit`: the lines that git shows.
    async fn pushed(&self, person: &str, commit: &str) -> Result<Vec<String>, Failure> {
        let push = Push {
            repository: self.finance().await.repository().clone(),
            reference: "refs/heads/draft".to_owned(),
            old: None,
            new: CommitId::parse(commit).unwrap(),
            by: person.to_owned(),
        };
        self.server.pushed(&push).await
    }

    pub async fn sql(&self, text: &'static str) {
        sqlx::raw_sql(text).execute(&self.server.database).await.unwrap();
    }

    /// Each row of the activity of a draft or a build: the person, the platform and the kind.
    pub async fn activity(&self) -> Vec<(String, String, String)> {
        let rows = "SELECT person, platform, action::JSON ->> 'kind' FROM activity
                    WHERE action::JSON ->> 'kind' <> 'projectCreated' ORDER BY id";
        sqlx::query_as(rows).fetch_all(&self.server.database).await.unwrap()
    }

    /// The project, also after a change of its main address.
    async fn project(&self) -> Unarchived<Project> {
        self.server.owner("finance").await.unwrap().and_then(Owner::open).unwrap()
    }

    /// The id of the project.
    async fn finance(&self) -> ProjectId {
        self.project().await.id.clone()
    }

    /// The commit of `main` in git.
    async fn main(&self) -> String {
        let refs = self.server.git.refs(&self.finance().await).await.unwrap();
        refs.main().unwrap().to_string()
    }

    /// The build `n` of a commit of the project.
    pub async fn build(&self, commit: &str, n: i64) -> BuildId {
        BuildId::of(&self.finance().await, commit, n)
    }

    /// Retries the newest build of a commit of the project.
    pub async fn retry(&self, commit: &str) -> Result<BuildId, String> {
        let next = retry(&self.server, &self.project().await, commit, Actor::web(&ana())).await;
        next.unwrap().map_err(Refused::why)
    }

    /// The build `id` when it ended: its state and its error.
    pub async fn ended(&self, id: &BuildId) -> (String, String) {
        let build = super::ended(&self.server, id).await.unwrap();
        (format!("{:?}", build.state), build.error.unwrap_or_default())
    }

    async fn get(&self, url: &str, headers: &[(&str, &str)]) -> (StatusCode, HeaderMap, Vec<u8>) {
        let mut request = self.http.get(url);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let answer = request.send().await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        (status, headers, answer.bytes().await.unwrap().into())
    }
}

fn address(text: &str) -> Address {
    Address::parse(text).unwrap()
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().redirect(Policy::none()).build().unwrap()
}

pub fn web_app() -> WebApp {
    WebApp {
        folder: Path::new("/none").to_owned(),
        version: support::version(),
        commit: "f".repeat(40),
        document: "<!--page-->".to_owned(),
        message: "<!--message-->".to_owned(),
        card: "<p>the cards</p>".to_owned(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_push_gives_a_video_that_a_person_with_a_grant_watches() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let commit = install.push().await;
    install.accept(&commit).await;
    let id = install.build(&commit, 1).await;
    let result = || {
        fs::read_to_string(
            install.server.settings.builds.join(format!("files/builds/{}.json", id.key())),
        )
    };
    assert_eq!(install.ended(&id).await.0, "Passed", "{:?}", result());
    let result: Value = serde_json::from_str(&result().unwrap()).unwrap();
    let steps: Vec<_> = result["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step["step"].as_str().unwrap())
        .collect();
    assert_eq!(
        steps,
        [
            "queue",
            "git checkout",
            "npm ci",
            "aula program",
            "aula check",
            "aula build",
            "store",
            "narration",
            "aula mix",
        ]
    );
    let speech = install.fakes.shared.requests.lock().unwrap().iter().any(|request| {
        request.starts_with(&format!("POST /speech?voice={} ", VOICE.replace('/', "%2F")))
    });
    assert!(speech, "the speech server gets the id of the voice");
    let site = result["site"].as_str().unwrap();

    // A site with no grant and no cookie, or with those of another site, is refused.
    let media = install.server.settings.media.url.clone();
    let root = format!("{media}/s/{site}/");
    let page = format!("{root}one/");
    let (status, _, body) = install.get(&page, &[]).await;
    assert_eq!((status, &*body), (StatusCode::FORBIDDEN, &b"sign in to watch this video\n"[..]));
    let other = "a".repeat(52);
    let grant = frame_url(&install.server, BROWSER, &other, "one/").await.unwrap();
    let grant = grant.split_once('?').unwrap().1;
    assert_eq!(install.get(&format!("{page}?{grant}"), &[]).await.0, StatusCode::FORBIDDEN);

    // A grant works one time, and gives the cookie of the site.
    // The page of the video gave the frame the sentence where it starts.
    let grant = frame_url(&install.server, BROWSER, site, "one/").await.unwrap()
        + "&chapterNumber=3&sentence=2";
    let (status, headers, _) = install.get(&grant, &[]).await;
    assert_eq!(status, StatusCode::FOUND);
    assert_eq!(
        headers[header::LOCATION],
        format!("/s/{site}/one/?chapterNumber=3&sentence=2").as_str()
    );
    let set = headers[header::SET_COOKIE].to_str().unwrap();
    assert!(set.contains(&format!("; Path=/s/{site}/; ")) && set.contains("HttpOnly"), "{set}");
    let cookie = [("cookie", set.split_once(';').unwrap().0)];
    assert_eq!(install.get(&grant, &[]).await.0, StatusCode::FORBIDDEN);
    // The browser loads the frame again: the cookie opens the page.
    assert_eq!(install.get(&grant, &cookie).await.0, StatusCode::OK);
    let old = frame_url(&install.server, BROWSER, site, "one/").await.unwrap();
    sqlx::query("UPDATE media_grants SET expires_at = expires_at - interval '60 seconds'")
        .execute(&install.server.database)
        .await
        .unwrap();
    assert_eq!(install.get(&old, &[]).await.0, StatusCode::FORBIDDEN);

    // The files of the site. Only a video has a page.
    assert_eq!(install.get(&root, &cookie).await.0, StatusCode::NOT_FOUND);
    let (status, headers, body) = install.get(&page, &cookie).await;
    assert_eq!(
        (status, &headers[header::CONTENT_TYPE] == "text/html; charset=utf-8"),
        (StatusCode::OK, true)
    );
    let part = install.get(&page, &[cookie[0], ("range", "bytes=1-4")]).await;
    assert_eq!((part.0, &*part.2), (StatusCode::PARTIAL_CONTENT, &body[1..5]));
    let tag = headers[header::ETAG].to_str().unwrap();
    let known = install.get(&page, &[cookie[0], ("if-none-match", tag)]).await;
    assert_eq!(known.0, StatusCode::NOT_MODIFIED);
    let (_, headers, host) = install.get(&format!("{root}aula-host.json"), &cookie).await;
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    let host: Value = serde_json::from_slice(&host).unwrap();
    let mix = &host["prebuilt"]["videos"]["one"]["mix"];
    let times = mix["times"][VOICE].as_str().unwrap();
    let prebuilt = json!({
        "videos": { "one": { "narrator": VOICE, "prebuiltVoices": [VOICE], "mix": mix } },
        "mixFolder": "aula-mix/",
    });
    assert_eq!(host["prebuilt"], prebuilt);
    // The times name the scene and the final sound of each chapter, and the site has no speech of a sentence.
    let (_, _, times) = install.get(&format!("{root}aula-mix/{times}"), &cookie).await;
    let times: Value = serde_json::from_slice(&times).unwrap();
    let chapters = times["chapters"].as_array().unwrap();
    assert_eq!(chapters.len(), 2);
    for chapter in chapters {
        let scene = chapter["scene"]["scene"]["name"].as_str().unwrap();
        let (status, _, scene) = install.get(&format!("{root}aula-mix/{scene}"), &cookie).await;
        assert_eq!((status, &scene[..2]), (StatusCode::OK, &b"\x1f\x8b"[..]));
        let sound = chapter["sound"].as_str().unwrap();
        let url = format!("{root}aula-mix/{sound}");
        let (status, _, sound) = install.get(&url, &cookie).await;
        assert_eq!(status, StatusCode::OK);
        // Opus packets of 480 samples and 240 bytes, after a pre-skip of 156 samples.
        let samples = chapter["samples"].as_u64().unwrap() + chapter["tail"].as_u64().unwrap();
        assert_eq!(sound.len() as u64, (156 + samples).div_ceil(480) * 240);
        assert_eq!(install.get(&url, &[]).await.0, StatusCode::FORBIDDEN);
        // The player asks for a part.
        let (status, headers, part) =
            install.get(&url, &[cookie[0], ("range", "bytes=100-299")]).await;
        assert_eq!((status, &part[..]), (StatusCode::PARTIAL_CONTENT, &sound[100..300]));
        assert_eq!(headers["content-range"], format!("bytes 100-299/{}", sound.len()));
        let far = install.get(&url, &[cookie[0], ("range", "bytes=99999999-")]).await;
        assert_eq!(far.0, StatusCode::RANGE_NOT_SATISFIABLE);
    }
    for speech in fs::read_dir(install.server.settings.builds.join("files/aula-speech")).unwrap() {
        let speech = speech.unwrap().file_name().into_string().unwrap();
        let (status, ..) = install.get(&format!("{root}aula-speech/{speech}"), &cookie).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    let lite = install.get(&format!("{root}aula-npm/lite.html"), &[]).await;
    assert_eq!((lite.0, &*lite.2), (StatusCode::OK, &b"<p>the lite player</p>"[..]));

    // The card of a chat has no cookie.
    let card = card_url(&install.server, CHAT, site, "one/").unwrap();
    let (status, headers, _) = install.get(&card, &[]).await;
    assert_eq!(
        (status, &headers[header::ACCESS_CONTROL_ALLOW_ORIGIN] == "*"),
        (StatusCode::OK, true)
    );
    let wrong = card.replace(site, &other);
    assert_eq!(install.get(&wrong, &[]).await.0, StatusCode::FORBIDDEN);

    // The same commit again: the audio and the player are in the store.
    install.fakes.shared.requests.lock().unwrap().clear();
    let next = install.retry(&commit).await.unwrap();
    assert!(next == install.build(&commit, 2).await);
    assert_eq!(install.ended(&next).await.0, "Passed");
    let requests = install.fakes.shared.requests.lock().unwrap().clone();
    assert!(!requests.iter().any(|request| request.contains("/speech")), "{requests:?}");

    // The commit is one row of the list, with its newest build. The person clicked Retry.
    let builds = install.props("/projects/finance/builds").await["builds"].take();
    let row = &builds["items"][0];
    let who = json!([row["n"], row["subject"], row["person"], row["platform"]]);
    assert_eq!((&builds["total"], who), (&json!(1), json!([2, "One", ANA, "web"])));
    assert!(row["milliseconds"].as_i64().unwrap() > 0, "{row}");
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_new_sentence_is_spoken() {
    let mut install = Install::new(10).await;
    let square = install.fakes.files["chapter.ts"].clone();
    let circle = square.replace("square", "circle").replace("m.Square", "m.Circle");
    install.fakes.files.insert("circle.ts".to_owned(), circle);
    let video = install.fakes.files["index.ts"].clone();
    let one = r#"() => import("./chapter.ts")"#;
    let two = r#"() => import("./circle.ts")"#;
    install.fakes.files.insert("index.ts".to_owned(), video.replace(one, &format!("{one}, {two}")));
    let all = [
        "A circle.",
        "A square.",
        "The first video.",
        "Vello draws a circle.",
        "Vello draws a square.",
    ];
    assert_eq!(install.spoken().await, all);

    // New pauses, the chapters in another order and one new sentence.
    let pauses = "narration: { sentencePauseSeconds: 0.7, paragraphPauseSeconds: 1.2,";
    let theme = install.fakes.files["theme.ts"].replace("narration: {", pauses);
    install.fakes.files.insert("theme.ts".to_owned(), theme);
    install.fakes.files.insert("index.ts".to_owned(), video.replace(one, &format!("{two}, {one}")));
    let square = square.replace("draws a square.", "draws a blue square.");
    install.fakes.files.insert("chapter.ts".to_owned(), square);
    assert_eq!(install.spoken().await, ["Vello draws a blue square."]);

    // Another version of aula: this program with another number.
    let version = support::version();
    let (rest, last) = version.split_at(version.len() - 1);
    let next = format!("{rest}{}", if last == "9" { "8" } else { "9" });
    let kept = install.server.install.programs.join(format!("aula-{next}"));
    let renamed = Command::new("sed")
        .env("LC_ALL", "C")
        .arg(format!("s/{}/{next}/g", version.replace('.', r"\.")))
        .arg(support::aula())
        .stdout(fs::File::create(&kept).unwrap())
        .status();
    assert!(renamed.unwrap().success());
    fs::set_permissions(&kept, fs::Permissions::from_mode(0o755)).unwrap();
    lock_aula(&mut install.fakes, &next);
    assert_eq!(install.spoken().await, [""; 0]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_does_not_end_keeps_the_speech_that_it_made() {
    const LAST: &str = "Vello draws a square.";
    let mut install = Install::new(10).await;
    let shared = install.fakes.shared.clone();
    shared.unspoken.send_replace(Some((LAST, None)));
    let commit = install.push().await;
    // The store gets the two other sentences while `aula narrate` runs.
    let stored = install.server.settings.builds.join("files/aula-speech");
    let count = || fs::read_dir(&stored).map_or(0, Iterator::count);
    let both = async {
        while count() < 2 {
            sleep(Duration::from_millis(50)).await;
        }
    };
    timeout(Duration::from_secs(60), both).await.unwrap();

    let asked = || {
        let mut requests = shared.requests.lock().unwrap();
        let asked: Vec<_> = requests.drain(..).filter(|one| one.starts_with("POST ")).collect();
        asked
    };
    // The server stops in the narration, and starts again. The build that starts by itself asks only for the last
    // sentence. It fails, and the store keeps the others.
    install.stop().await;
    asked();
    shared.unspoken.send_replace(Some((LAST, Some(StatusCode::SERVICE_UNAVAILABLE))));
    install.start("052").await;
    install.sql("UPDATE builds SET lock_until = '2026-01-01'").await;
    install.server.queue.notify_one();
    assert_eq!(install.ended(&install.build(&commit, 1).await).await.0, "Stopped");
    let failed = install.build(&commit, 2).await;
    assert_eq!(install.ended(&failed).await.0, "Failed");
    assert_eq!(count(), 2);
    shared.unspoken.send_replace(None);
    let log = |id: &BuildId| {
        let log = format!("files/builds/{}.log", id.key());
        fs::read_to_string(install.server.settings.builds.join(log)).unwrap()
    };
    let passed = install.retry(&commit).await.unwrap();
    assert_eq!(install.ended(&passed).await.0, "Passed", "{}", log(&passed));
    for id in [&failed, &passed] {
        assert!(log(id).contains("3 sentences: 1 to make, 2 on the server"), "{}", log(id));
    }
    let last = format!("POST /speech?voice=phonon%2Fzoey {LAST}");
    assert_eq!((asked(), count()), (vec![last.clone(), last], 3));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_repository_that_names_no_voice_needs_no_speech_server() {
    const GEORGE: &str = "aula/george";
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let (_, answer) = install.tool("voices", json!({})).await;
    let offered: Vec<Value> =
        serde_json::from_str(answer["content"][0]["text"].as_str().unwrap()).unwrap();
    let of = |id: &str| offered.iter().filter(|voice| voice["id"] == id).collect::<Vec<_>>();
    let george = json!({
        "id": GEORGE, "name": "George", "description": "aula's own voice.", "languages": ["en"],
    });
    assert_eq!((of(GEORGE), of(VOICE).len()), (vec![&george], 1));

    // The pause between two sentences is a part of the times, and not of the speech.
    let theme = "export default { narration: { sentencePauseSeconds: 5 } };";
    install.fakes.files.insert("theme.ts".to_owned(), theme.to_owned());
    let chapter = install.fakes.files["chapter.ts"].replace("a square.`", "a square. It is new.`");
    install.fakes.files.insert("chapter.ts".to_owned(), chapter);
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "Passed", "{error}");
    let requests = install.fakes.shared.requests.lock().unwrap().clone();
    assert!(!requests.iter().any(|request| request.contains("/speech")), "{requests:?}");
    let result = install.server.files.result(&id).unwrap().unwrap();
    let result = serde_json::to_value(result).unwrap();
    let audio = &result["audio"]["one"];
    let (player, files): (Value, Value) =
        sqlx::query_as("SELECT player, files FROM site_videos WHERE video = 'one'")
            .fetch_one(&install.server.database)
            .await
            .unwrap();
    assert_eq!((&audio["narrator"], &player["prebuiltVoices"]), (&json!(GEORGE), &json!([GEORGE])));
    // Each file is an object with the hash of its bytes as its name.
    let files = files.as_object().unwrap();
    assert!(files.contains_key("one/index.html"), "{files:?}");
    for (path, file) in files {
        let hash = file["hash"].as_str().unwrap();
        let object = install.server.bucket.get(&format!("files/{hash}"), None).await.unwrap();
        let bytes = object.unwrap().body.collect().await.unwrap().to_vec();
        assert_eq!(file["size"], json!(bytes.len()), "{path}");
        assert_eq!(hash, format!("{:x}", Sha256::digest(&bytes)), "{path}");
        assert!(path.strip_prefix("aula-mix/").is_none_or(|name| name == hash), "{path}");
    }
    let times = player["mix"]["times"][GEORGE].as_str().unwrap();
    assert!(files.contains_key(&format!("aula-mix/{times}")));
    let times = install.server.bucket.text(&format!("files/{times}")).await.unwrap();
    let times: Value = serde_json::from_str(&times).unwrap();
    // The times are those of the drawn chapters: near the prediction, and not the same.
    let video = &result["snapshot"]["videos"][0];
    let seconds = |of: &Value| of.as_f64().unwrap();
    let predicted = seconds(&video["titleSeconds"]) + seconds(&video["chapters"][0]["seconds"]);
    let starts = &audio["starts"][GEORGE];
    let length = |chapter: &Value| seconds(&chapter["samples"]) / 24_000.0;
    let real: f64 = times["chapters"].as_array().unwrap().iter().map(length).sum();
    assert!((seconds(&starts["end"]) - real).abs() < 1e-9, "{starts}, not {real}");
    let [chapter, said, end] =
        [&starts["chapters"][0], &starts["sentences"][0][0], &starts["end"]].map(seconds);
    assert!(0.0 < chapter && chapter < said && said < end, "{starts}");
    assert!((0.001..1.0).contains(&(end - predicted).abs()), "{starts}, not {predicted}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_does_not_run_or_pass_says_why() {
    let mut install = Install::new(2).await;
    install.narrator("phonon/debora");
    install.occupy().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let active = install.retry(&commit).await.unwrap_err();
    install.free().await;
    assert!(active.contains("(build 1 is queued)"), "{active}");
    assert_eq!(install.ended(&id).await.0, "Failed");
    let result = install.server.files.result(&id).unwrap().unwrap();
    let error = aula_cloud_build::text(result.end.errors());
    let expected = "the video one has the prebuilt voice phonon/debora, but aula-cloud does not make this voice\n  fix: name only these voices";
    assert!(error.contains(expected), "{error}");
    let none = "finance@0 has no build, and only the newest commit of a draft or of main gets one";
    assert_eq!(install.retry("0").await.unwrap_err(), none);

    // The lock of the build expires, and the server stopped after it wrote the result: that is the end.
    let expire = "UPDATE builds SET state = 'running', ended_at = NULL, lock_until = '2026-01-01'";
    install.sql(expire).await;
    install.server.queue.notify_one();
    assert_eq!(install.ended(&id).await.0, "Failed");
    // The same with no result. A lost build of an archived project gets no next build.
    install.sql("UPDATE projects SET archived_at = '2026-01-01'").await;
    let result = install.server.settings.builds.join(format!("files/builds/{}.json", id.key()));
    fs::remove_file(result).unwrap();
    install.sql(expire).await;
    install.server.queue.notify_one();
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "Stopped");
    assert!(error.contains("the server stopped") && error.ends_with("Retry the build."), "{error}");
    install.sql("UPDATE projects SET archived_at = NULL").await;
    let builds = "SELECT COUNT(*) FROM builds";
    let builds: i64 = sqlx::query_scalar(builds).fetch_one(&install.server.database).await.unwrap();
    assert_eq!(builds, 1);
    // The log has the lines from before the stop, then why it ended.
    let lines = install.server.files.log(&id, 0).unwrap().0;
    let texts: Vec<_> = lines.iter().filter_map(|line| line.text.as_deref()).collect();
    let start = ["the build has a place to run", &format!("commit {commit} One")];
    assert!(texts.windows(2).any(|two| two == start), "{texts:?}");
    assert!(texts.iter().any(|text| text.contains("phonon/debora")), "{texts:?}");
    let last = lines.last().unwrap();
    assert_eq!(last.level, Some(aula_cloud_contract::LogLevel::Error));
    assert!(last.text.as_deref().unwrap().contains("the server stopped"));

    // The two builds of this hour, then one more.
    let second = install.retry(&commit).await.unwrap();
    assert_eq!(install.ended(&second).await.0, "Failed");
    let third = install.retry(&commit).await.unwrap();
    let (state, error) = install.ended(&third).await;
    assert_eq!(state, "Refused");
    assert_eq!(
        error,
        format!("Build limit reached: 2 builds in one hour (buildsPerPersonPerHour) for {ANA}.")
    );
    let result = install.server.files.result(&third).unwrap().unwrap();
    let said = result.end.errors()[0].to_string();
    assert!(said.contains("\nThe build did not start. Retry it after "), "{said}");
}

impl Install {
    /// The answer to the action at `path` of the web app, for the person `ana`: its status, and the link
    /// to go to, the page, or the text of an unexpected error.
    async fn act(&self, path: &str, body: Value) -> (StatusCode, Value) {
        let app = &self.server.settings.app.url;
        let request = self.http.post(format!("{app}/actions/{path}"));
        let request = request.header("origin", app).header("cookie", "aula-session=ana");
        let answer = request.header("x-inertia", "true").json(&body).send().await.unwrap();
        let status = answer.status();
        match answer.headers().get(header::LOCATION) {
            Some(link) => (status, json!(link.to_str().unwrap())),
            None => {
                let text = answer.text().await.unwrap();
                (status, serde_json::from_str(&text).unwrap_or(json!(text)))
            }
        }
    }

    /// The answer of `/mcp` to the client of `ana`: the result, or the text of a refused request.
    async fn mcp(&self, method: &str, params: Value) -> (StatusCode, Value) {
        let request = self.http.post(format!("{}/mcp", self.server.settings.app.url));
        let request = request
            .header("authorization", "Bearer ana")
            .header("accept", "application/json, text/event-stream")
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }));
        let answer = request.send().await.unwrap();
        let (status, text) = (answer.status(), answer.text().await.unwrap());
        let json = text.lines().map(|line| line.strip_prefix("data: ").unwrap_or(line));
        let mut json = json.filter_map(|line| serde_json::from_str::<Value>(line).ok());
        let result = json.next_back().map(|mut answer| answer["result"].take());
        (status, result.unwrap_or(json!(text)))
    }

    /// The props of the page at `path`, for the person `ana`.
    async fn props(&self, path: &str) -> Value {
        let version = support::version();
        let headers = [
            ("cookie", "aula-session=ana"),
            ("x-inertia", "true"),
            ("x-inertia-version", version.as_str()),
        ];
        let url = format!("{}{path}", self.server.settings.app.url);
        let (_, _, page) = self.get(&url, &headers).await;
        serde_json::from_slice::<Value>(&page).unwrap()["props"].take()
    }

    /// The lines of the log of `build` after `next`, as its page gets them.
    async fn lines(&self, build: &str, next: u64) -> Value {
        let url = format!("{}{build}/log?after={next}", self.server.settings.app.url);
        let (status, headers, log) = self.get(&url, &[("cookie", "aula-session=ana")]).await;
        assert_eq!(
            (status, &headers["x-content-type-options"]),
            (StatusCode::OK, &"nosniff".parse().unwrap())
        );
        serde_json::from_slice(&log).unwrap()
    }

    pub async fn tool(&self, name: &str, arguments: Value) -> (StatusCode, Value) {
        self.mcp("tools/call", json!({ "name": name, "arguments": arguments })).await
    }
}

/// With one place, the first build runs and the others wait in the order of their pushes.
#[tokio::test(flavor = "multi_thread")]
async fn the_queue_has_the_builds_that_are_not_ended() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let work = "const end = Date.now() + 3000;\nwhile (Date.now() < end);";
    install.fakes.files.insert("index.ts".to_owned(), support::video(work));
    let mut commits = Vec::new();
    for at in 0..3 {
        install.fakes.files.insert("push.txt".to_owned(), at.to_string());
        let commit = install.push().await;
        let id = install.build(&commit, 1).await;
        // It is in the queue before the next push.
        while !install.server.build(&id).await.unwrap().unwrap().is_active() {
            tokio::task::yield_now().await;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        commits.push(commit);
    }
    // The page until its queue is `wanted`: the commit, the state and the place of each build.
    let queue = async |wanted: Value| {
        loop {
            let props = install.props("/builds").await;
            let builds = props["queue"]["builds"].as_array().unwrap();
            let rows = builds.iter().map(|one| &one["build"]);
            let rows: Vec<_> =
                rows.map(|row| json!([row["commit"], row["state"], row["place"]])).collect();
            if json!(rows) == wanted {
                return props;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    };
    let [one, two, three] = &commits[..] else { unreachable!() };
    let props =
        queue(json!([[one, "running", null], [two, "queued", 1], [three, "queued", 2]])).await;
    assert_eq!(json!([props["queue"]["inUse"], props["queue"]["places"]]), json!([1, 1]));
    assert!(props["queue"]["builds"][2]["build"]["milliseconds"].is_i64());
    assert_eq!(props["builds"]["total"], 0);
    let place = install.props(&format!("/projects/finance/builds/{three}/1")).await;
    assert_eq!(place["build"]["place"], 2);
    let project = install.props("/projects/finance/builds").await;
    assert_eq!(
        json!([project["builds"]["total"], project["builds"]["items"][0]["place"]]),
        json!([3, 2])
    );
    let draft = install.props("/projects/finance/drafts/draft").await;
    assert_eq!(draft["check"]["place"], 2);

    // The first one ends: it is in the list below, and the places move up.
    let props = queue(json!([[two, "running", null], [three, "queued", 1]])).await;
    assert_eq!(props["builds"]["total"], 1);
    assert_eq!(props["builds"]["items"][0]["commit"], json!(one));
    let props = queue(json!([])).await;
    assert_eq!(json!([props["queue"]["inUse"], props["builds"]["total"]]), json!([0, 3]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_signed_in_person_reads_the_log_of_a_build_while_it_runs() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    // It prints, and works for some seconds.
    let code = r#"console.log("  12:3 warning[layout-tiny]: tiny text\n  14:1 error[layout-frame]: out of the frame");
console.log("\u001b[31m<script>alert(1)</script>\u001b[0m");
const end = Date.now() + 4000;
while (Date.now() < end);"#;
    install.fakes.files.insert("index.ts".to_owned(), support::video(code));
    install.occupy().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let page = format!("/projects/finance/builds/{commit}/1");
    // It waits for the one place.
    assert_eq!(install.props(&page).await["build"]["state"], "queued");
    let queue = &install.lines(&page, 0).await["lines"];
    let queue = queue.as_array().unwrap().iter();
    let queue: Vec<_> = queue.map(|line| (&line["step"], &line["text"])).collect();
    assert_eq!(queue, [(&json!("queue"), &Value::Null)]);
    install.free().await;
    let script = json!("<script>alert(1)</script>");
    let (next, count) = loop {
        let log = install.lines(&page, 0).await;
        let lines = log["lines"].as_array().unwrap();
        if let Some(line) = lines.iter().find(|line| line["text"] == script) {
            assert_eq!((&line["step"], &line["level"]), (&json!("aula build"), &json!(null)));
            let level = |text: &str| {
                let line = lines.iter().find(|line| line["text"] == text);
                line.unwrap_or_else(|| panic!("no {text}: {lines:?}"))["level"].clone()
            };
            assert_eq!(level("  12:3 warning[layout-tiny]: tiny text"), "warning");
            assert_eq!(level("  14:1 error[layout-frame]: out of the frame"), "error");
            break (log["next"].as_u64().unwrap(), lines.len());
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    };
    assert!(install.server.build(&id).await.unwrap().unwrap().is_active());

    // Only who can open the page gets the log.
    let app = &install.server.settings.app.url;
    for path in ["", "/log.txt", "/log?after=0"] {
        let url = format!("{app}{page}{path}");
        for headers in [&[][..], &[("cookie", "aula-session=other")]] {
            let (status, headers, body) = install.get(&url, headers).await;
            assert_eq!((status, body.len()), (StatusCode::FOUND, 0), "{url}");
            assert!(headers["location"].to_str().unwrap().starts_with("/login?"), "{headers:?}");
        }
    }
    let ana = [("cookie", "aula-session=ana")];
    for path in ["finance/builds/0/1/log.txt", "other/builds/0/1/log?after=0"] {
        let (status, ..) = install.get(&format!("{app}/projects/{path}"), &ana).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    let (status, ..) = install.get(&format!("{app}{page}/log?after=../a"), &ana).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    assert_eq!(install.ended(&id).await.0, "Passed");
    let all = install.lines(&page, 0).await["lines"].take();
    let rest = install.lines(&page, next).await["lines"].take();
    assert_eq!(all.as_array().unwrap()[count..], *rest.as_array().unwrap());
    let starts = all.as_array().unwrap().iter().filter(|line| line["text"].is_null());
    let steps: Vec<_> = starts.map(|line| line["step"].as_str().unwrap()).collect();
    assert_eq!(steps, crate::steps::ORDER);
    let texts: Vec<_> =
        all.as_array().unwrap().iter().filter_map(|line| line["text"].as_str()).collect();
    for start in [format!("commit {commit} "), "the player".to_owned(), "the site: ".to_owned()] {
        assert!(texts.iter().any(|text| text.starts_with(&start)), "{start}: {texts:?}");
    }
    let (_, headers, text) = install.get(&format!("{app}{page}/log.txt"), &ana).await;
    assert_eq!(headers[header::CONTENT_TYPE], "text/plain; charset=utf-8");
    assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    let text = String::from_utf8(text).unwrap();
    assert!(
        text.contains("Z ## npm ci\n") && text.contains("Z <script>alert(1)</script>\n"),
        "{text}"
    );

    // A build that prints more than the limit ends as each other one.
    let code = "for (let i = 0; i < 30000; i++) console.log(`line ${String(i)}`);";
    install.fakes.files.insert("index.ts".to_owned(), support::video(code));
    let id = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "Passed", "{error}");
    let log = install.server.settings.builds.join(format!("files/builds/{}.log", id.key()));
    assert!((900_000..=1_000_000).contains(&fs::metadata(log).unwrap().len()));
    let lines = install.server.files.log(&id, 0).unwrap().0;
    assert_eq!(lines.last().unwrap().step, "aula mix");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_publishes_a_draft_and_watches_it_in_a_chat() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    const DRAFT: &str = "/projects/finance/drafts/draft";
    let install = Install::new(10).await;
    let (server, app) = (&install.server, install.server.settings.app.url.clone());
    install.sign_in().await;

    // Before the build passed.
    install.occupy().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let draft =
        json!({ "address": "finance", "branch": "draft", "commit": commit, "base": "none" });
    let (status, page) = install.act("draft/publish", draft.clone()).await;
    assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(DRAFT)));
    assert_eq!(
        page["props"]["refused"],
        "Publish refused: the build of the draft has not ended: publish the draft when its build passes"
    );
    let link = format!("{app}/r/finance/@{commit}/one/");
    let Renewed::Signed(chat) = server.renew(CHAT).await.unwrap() else { panic!("no sign-in") };
    let loading = crate::card::watch(server, &chat, &link).await.unwrap().ok().unwrap();
    assert_eq!(loading.data, json!({ "state": "loading" }));
    install.free().await;
    assert_eq!(install.ended(&id).await.0, "Passed");
    // The card of an open draft opens the page of the draft.
    let open = crate::card::show(server, &chat, std::slice::from_ref(&link)).await.unwrap();
    let open = open.ok().unwrap();
    let open = &open.data["cards"][0];
    assert_eq!(open["draft"], json!({ "name": "One", "state": "open" }));
    assert_eq!(open["page"], format!("{app}{DRAFT}"));

    // The player of an open draft and of a published video has the comment button, not that of a published draft.
    let comment = async |link: &str| {
        let watched = crate::card::watch(server, &chat, link).await.unwrap().ok().unwrap();
        watched.data["start"]["comment"].clone()
    };
    assert_eq!(comment(&link).await, json!(true));

    // Publish starts no build: the commit of main has the site of the draft. It makes the keys of the videos.
    let project = install.project().await;
    assert!(server.links_of(&project.id).await.unwrap().is_empty());
    assert_eq!(install.act("draft/publish", draft.clone()).await, (SEE, json!(DRAFT)));
    // The person published, and their agent pushed. The build of a publish did not run.
    let builds = install.props("/builds").await["builds"].take();
    let row = |at: usize| {
        let row = &builds["items"][at];
        json!([row["branch"], row["person"], row["platform"], row["milliseconds"].is_null()])
    };
    assert_eq!(row(0), json!(["main", ANA, "web", true]));
    assert_eq!(row(1), json!(["draft", ANA, "mcp", false]));
    let project = install.project().await;
    assert!(server.links_of(&project.id).await.unwrap().contains_key("one"));
    let main = install.main().await;
    let of = async |commit: &str| server.builds_of(&project.id, commit).await.unwrap().remove(0);
    let (copied, built) = (of(&main).await, of(&commit).await);
    assert!(copied.id == install.build(&main, 1).await && copied.branch == "main");
    assert_eq!(copied.site, built.site);
    assert!(server.files.result(&copied.id).unwrap().unwrap().steps.is_empty());
    let (_, page) = install.act("draft/publish", draft).await;
    let why = "Publish refused: the draft is published as version 1";
    assert_eq!(page["props"]["refused"], why);
    assert_eq!(comment(&link).await, json!(false));
    assert_eq!(comment(&format!("{app}/r/finance/one/")).await, json!(true));

    // A crash after git moved main: the next start gives main its build.
    let lost = sqlx::query("DELETE FROM builds WHERE branch = 'main'");
    lost.execute(&server.database).await.unwrap();
    server.follow_git().await.unwrap();
    assert_eq!(of(&main).await.site, built.site);

    // Retry of the web app answers while the build waits for its place. Two at the same time start one build.
    install.occupy().await;
    let mut again = json!({ "address": "finance", "commit": commit });
    let retry = || install.act("build/retry", again.clone());
    let (one, two) = tokio::join!(retry(), retry());
    let (made, refused) = if one.0 == SEE { (one, two) } else { (two, one) };
    assert_eq!(made, (SEE, json!(format!("/projects/finance/builds/{commit}/2"))));
    let message = json!("this build cannot run again now: load its page again");
    assert_eq!((refused.0, &refused.1["props"]["message"]), (StatusCode::CONFLICT, &message));
    let path = format!("/projects/finance/builds/{commit}/2");
    let props = install.props(&path).await;
    assert_eq!(props["build"]["state"], "queued");
    assert_eq!(props["retryable"], false);
    // The commit has the build that passed before, and its page has the new one too.
    let props = install.props(&format!("/projects/finance/commit/{commit}")).await;
    assert_eq!(props["commit"]["check"]["state"], "passed");
    assert_eq!(props["commit"]["builds"][0]["state"], "queued");
    install.free().await;
    assert_eq!(install.ended(&install.build(&commit, 2).await).await.0, "Passed");
    assert_eq!(install.props(&path).await["build"]["state"], "passed");
    again["commit"] = json!("7");
    assert_eq!(install.act("build/retry", again).await.0, StatusCode::CONFLICT);

    // The view of the cards.
    let (_, tools) = install.mcp("tools/list", json!({})).await;
    let tools = tools["tools"].as_array().unwrap();
    let watch = tools.iter().find(|tool| tool["name"] == "watch").unwrap();
    let ui = json!({ "resourceUri": "ui://aula-cloud/videos.html", "visibility": ["app"] });
    assert_eq!(watch["_meta"]["ui"], ui);
    let (_, view) = install.mcp("resources/read", json!({ "uri": ui["resourceUri"] })).await;
    let view = &view["contents"][0];
    assert_eq!(view["text"], "<p>the cards</p>");
    assert_eq!(view["mimeType"], "text/html;profile=mcp-app");
    let media = [&server.settings.media.url];
    let csp = json!({ "resourceDomains": media, "connectDomains": media });
    assert_eq!(view["_meta"]["ui"]["csp"], csp);

    // The cards of the draft and of the published video.
    let links = json!({ "links": [link, format!("{app}/r/finance/one/")] });
    let (_, shown) = install.tool("show", links).await;
    let cards = &shown["structuredContent"]["cards"];
    assert_eq!((&cards[0]["kind"], &cards[1]["kind"]), (&json!("commit"), &json!("main")));
    let published = json!({ "name": "One", "state": "published" });
    assert_eq!((&cards[0]["draft"], &cards[0]["version"]), (&published, &json!(1)));
    assert_eq!((&cards[0]["page"], &cards[1]["page"]), (&cards[0]["link"], &cards[1]["link"]));
    let text = shown["content"][0]["text"].as_str().unwrap();
    assert!(text.contains(" (finance · version 1, draft draft · base none): "), "{text}");
    assert!(text.contains(" (finance, published): "), "{text}");
    let (_, watched) = install.tool("watch", json!({ "link": link })).await;
    let part = |path: &str| {
        watched["structuredContent"].pointer(path).unwrap().as_str().unwrap().to_owned()
    };
    let page = part("/start/site") + &part("/start/page");
    assert_eq!(install.get(&page, &[]).await.0, StatusCode::OK, "{page}");
    // A browser can ask if the card may send a range. The answer does not check the token: the request for the file does.
    let (_, rest) = page.split_once("/card/").unwrap().1.split_once('/').unwrap();
    let wrong = format!("{}/card/wrong/{rest}", server.settings.media.url);
    for url in [&page, &wrong] {
        let ask = install.http.request(reqwest::Method::OPTIONS, url);
        let ask = ask.header("origin", "null").header("access-control-request-method", "GET");
        let answer = ask.header("access-control-request-headers", "range").send().await.unwrap();
        assert_eq!(answer.status(), StatusCode::NO_CONTENT);
        assert_eq!(answer.headers()["access-control-allow-origin"], "*");
        assert_eq!(answer.headers()["access-control-allow-headers"], "range");
    }
    assert_eq!(install.get(&wrong, &[("range", "bytes=0-9")]).await.0, StatusCode::FORBIDDEN);
    let player = install.get(&part("/player"), &[]).await;
    assert_eq!((player.0, &*player.2), (StatusCode::OK, &b"<p>the lite player</p>"[..]));
    let none = json!({ "links": [format!("{app}/r/finance/two/")] });
    let (_, refused) = install.tool("show", none).await;
    assert_eq!(refused["isError"], true);
    let text = refused["content"][0]["text"].as_str().unwrap();
    assert!(text.ends_with(&format!("the build of {main} has no video two")), "{text}");

    // The limits: 1 token and 5 calls of a tool. The second `remote` is the fifth call.
    let remote = json!({ "address": "finance" });
    assert_eq!(install.tool("remote", remote.clone()).await.0, StatusCode::OK);
    for limit in [
        "Token limit reached: 1 write token in one hour (tokensPerPersonPerHour) for ana@acme.com.\nTry again after ",
        "Tool call limit reached: 5 MCP tool calls in one hour (toolCallsPerPersonPerHour) for ana@acme.com.\nTry again after ",
    ] {
        let (status, refused) = install.tool("remote", remote.clone()).await;
        assert_eq!((status, &refused["isError"]), (StatusCode::OK, &json!(true)));
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(text.starts_with(limit), "{text}");
    }
}

/// The database refuses each new build, or takes them again.
const BROKEN: &str =
    "CREATE FUNCTION broken() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$;
     CREATE TRIGGER broken BEFORE INSERT ON builds FOR EACH ROW EXECUTE FUNCTION broken()";
const REPAIRED: &str = "DROP FUNCTION broken CASCADE";

#[tokio::test(flavor = "multi_thread")]
async fn a_head_that_lost_its_build_gets_it_with_retry_or_at_the_start() {
    const DRAFT: &str = "/projects/finance/drafts/draft";
    let install = Install::new(10).await;
    install.sign_in().await;
    install
        .sql("INSERT INTO people (id, subject, email) VALUES ('bruno', 'bruno', 'bruno@acme.com')")
        .await;
    let server = &install.server;
    let row = |person: &str, platform: &str, kind: &str| {
        (person.to_owned(), platform.to_owned(), kind.to_owned())
    };
    let builds = async |commit: &str| {
        let project = install.finance().await;
        server.builds_of(&project, commit).await.unwrap().len()
    };
    let not_built = |props: &Value| {
        let check = props.get("check").unwrap_or(&props["commit"]["check"]);
        assert_eq!((check, &props["retryable"]), (&json!(null), &json!(true)));
    };

    // Git has the push of Bruno, and its build gets no row.
    let commit = install.commit().await;
    install.sql(BROKEN).await;
    assert!(install.pushed("bruno", &commit).await.is_err());
    install.sql(REPAIRED).await;
    let project = install.finance().await;
    assert_eq!((builds(&commit).await, install.activity().await), (0, vec![]));
    let of_commit = format!("/projects/finance/commit/{commit}");
    not_built(&install.props(DRAFT).await);
    not_built(&install.props(&of_commit).await);
    let (_, listed) = install.tool("list", json!({})).await;
    let first = format!("not built: retry the build finance@{commit}/1");
    assert!(listed.to_string().contains(&first), "{listed}");

    // The push, the start and two clicks of Ana at the same time make one build. It is of who made it.
    // The page of the draft and of the commit show it while it waits.
    install.occupy().await;
    let again = json!({ "address": "finance", "commit": commit, "back": DRAFT });
    let click = || install.act("build/retry", again.clone());
    let (one, two) = tokio::join!(click(), click());
    let mut statuses = [one.0, two.0];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::SEE_OTHER, StatusCode::CONFLICT]);
    let shown = if one.0 == StatusCode::SEE_OTHER { one.1 } else { two.1 };
    assert_eq!(shown, json!(DRAFT));
    let waits = |check: &Value| {
        assert_eq!((&check["commit"], &check["n"]), (&json!(commit), &json!(1)));
        assert_eq!(check["state"], "queued");
    };
    waits(&install.props(DRAFT).await["check"]);
    waits(&install.props(&of_commit).await["commit"]["check"]);
    install.free().await;
    assert_eq!(install.ended(&install.build(&commit, 1).await).await.0, "Passed");
    // This push started no build.
    let told = install.pushed("bruno", &commit).await.unwrap();
    let page = format!("  {}{DRAFT}", server.settings.app.url);
    assert_eq!(told, ["Draft page, for the person to review when the build passed:", &page]);
    server.follow_git().await.unwrap();
    assert_eq!(builds(&commit).await, 1);
    let mut activity = vec![row("ana", "web", "buildRetried")];
    assert_eq!(install.activity().await, activity);
    let by = "SELECT pushed_by FROM builds";
    let by: String = sqlx::query_scalar(by).fetch_one(&server.database).await.unwrap();
    assert_eq!(by, "ana");
    let draft = install.props(DRAFT).await;
    assert_eq!((&draft["name"], &draft["check"]["state"]), (&json!("One"), &json!("passed")));

    // The same for a publish. The tool retry makes the build of main.
    let publish =
        json!({ "address": "finance", "branch": "draft", "commit": commit, "base": "none" });
    install.sql(BROKEN).await;
    let failed = install.act("draft/publish", publish).await;
    assert_eq!(failed.0, StatusCode::INTERNAL_SERVER_ERROR);
    install.sql(REPAIRED).await;
    let main = install.main().await;
    assert_eq!((builds(&main).await, install.activity().await), (0, activity.clone()));
    assert!(server.links_of(&project).await.unwrap().is_empty());
    not_built(&install.props("/projects/finance/history/1").await);
    let retry = json!({ "build": format!("finance@{main}/1") });
    // The build of the draft is not there: its Retry comes first.
    install.sql("UPDATE builds SET state = 'stopped'").await;
    let (_, refused) = install.tool("retry", retry.clone()).await;
    let first = "retry the build of the draft first";
    assert!(refused["isError"] == true && refused.to_string().contains(first), "{refused}");
    let web = install.act("build/retry", json!({ "address": "finance", "commit": main })).await;
    let why = web.1["props"]["message"].as_str().unwrap();
    assert!(web.0 == StatusCode::CONFLICT && why.ends_with(first), "{why}");
    server.follow_git().await.unwrap();
    assert_eq!(builds(&main).await, 0);
    install.sql("UPDATE builds SET state = 'passed'").await;
    let (_, retried) = install.tool("retry", retry).await;
    assert_ne!(retried["isError"], true, "{retried}");
    server.follow_git().await.unwrap();
    assert_eq!(builds(&main).await, 1);
    activity.push(row("ana", "mcp", "buildRetried"));
    assert_eq!(install.activity().await, activity);
    assert!(server.links_of(&project).await.unwrap().contains_key("one"));
    assert_eq!(install.props("/projects/finance/history/1").await["check"]["state"], "passed");

    // With no click, the start makes the two builds. The persons are those of git.
    // A project before it, with no repository, does not stop the start.
    let broken = address("broken");
    assert!(server.create_project(&broken, "Broken", Actor::web(&ana())).await.unwrap());
    let project = server.owner("broken").await.unwrap().and_then(Owner::open).unwrap();
    let bare = format!("{}.git", project.id.key());
    fs::remove_dir_all(server.settings.repositories.join(bare)).unwrap();
    install.sql("DELETE FROM versions; DELETE FROM site_videos; DELETE FROM sites; DELETE FROM builds; DELETE FROM drafts; DELETE FROM activity").await;
    server.follow_git().await.unwrap();
    let id = install.build(&commit, 1).await;
    assert_eq!(install.ended(&id).await.0, "Passed");
    server.follow_git().await.unwrap();
    assert_eq!((builds(&commit).await, builds(&main).await), (1, 1));
    let made = [row("ana", "mcp", "draftCreated"), row("ana", "web", "draftPublished")];
    assert_eq!(install.activity().await, made);
}

#[tokio::test(flavor = "multi_thread")]
async fn new_names_are_a_reset_and_the_old_names_need_only_retry() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let commit = install.push().await;
    assert_eq!(install.ended(&install.build(&commit, 1).await).await.0, "Passed");
    let draft =
        json!({ "address": "finance", "branch": "draft", "commit": commit, "base": "none" });
    assert_eq!(install.act("draft/publish", draft).await.0, StatusCode::SEE_OTHER);
    let project = install.project().await;
    let main = install.main().await;

    install.reset("053").await;
    assert!(install.server.unarchived_projects().await.unwrap().is_empty());

    // Back to the old names: the project and its repository are there, and the builds have no files.
    install.reset("052").await;
    assert_eq!(install.main().await, main);
    let lost = ("Stopped".to_owned(), "the files of this build are gone".to_owned());
    for commit in [&commit, &main] {
        assert_eq!(install.ended(&install.build(commit, 1).await).await, lost);
        assert_eq!(install.server.builds_of(&project.id, commit).await.unwrap().len(), 1);
    }
    let app = install.server.settings.app.url.clone();
    let person = [("cookie", "aula-session=ana")];
    let page = async |path: &str| install.get(&format!("{app}{path}"), &person).await;
    for path in ["/", "/projects/finance", "/projects/finance/drafts/draft"] {
        assert_eq!(page(path).await.0, StatusCode::OK, "{path}");
    }
    let (_, _, build) = page(&format!("/projects/finance/builds/{main}/1")).await;
    let build = String::from_utf8(build).unwrap();
    assert!(build.contains(&lost.1) && build.contains(r#""retryable":true"#), "{build}");
    assert_eq!(page("/r/finance/one/").await.0, StatusCode::NOT_FOUND);

    // Retry of the published version: the video plays again.
    let again = json!({ "address": "finance", "commit": main });
    assert_eq!(install.act("build/retry", again).await.0, StatusCode::SEE_OTHER);
    assert_eq!(install.ended(&install.build(&main, 2).await).await.0, "Passed");
    assert_eq!(page("/r/finance/one/").await.0, StatusCode::OK);
    let build = install.server.build(&install.build(&main, 2).await).await.unwrap().unwrap();
    let frame = frame_url(&install.server, BROWSER, &build.site.unwrap(), "one/").await.unwrap();
    let (_, headers, _) = install.get(&frame, &[]).await;
    let cookie = headers[header::SET_COOKIE].to_str().unwrap().split_once(';').unwrap().0;
    let player = install.get(frame.split_once('?').unwrap().0, &[("cookie", cookie)]).await;
    assert_eq!(player.0, StatusCode::OK);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_with_a_result_and_no_rows_did_not_pass() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let commit = install.push().await;
    let first = install.build(&commit, 1).await;
    assert_eq!(install.ended(&first).await.0, "Passed");
    // The server stopped after it wrote the result, before the transaction with the rows of the site.
    install
        .sql(
            "DELETE FROM site_videos; DELETE FROM sites;
             UPDATE builds SET state = 'running', site = NULL, ended_at = NULL, lock_until = '2026-01-01'",
        )
        .await;
    install.server.queue.notify_one();
    let next = install.build(&commit, 2).await;
    support::until(async || install.server.build(&next).await.unwrap().is_some()).await;
    let (state, why) = install.ended(&first).await;
    assert_eq!(state, "Stopped");
    assert!(why.ends_with("Build 2 of the commit starts by itself."), "{why}");
    let name = format!("finance@{commit}/1");
    let (_, errors) = install.tool("errors", json!({ "build": name })).await;
    let expected = json!([{ "message": why }]);
    assert_eq!(errors["structuredContent"]["errors"]["items"], expected);
    assert_eq!(install.ended(&next).await.0, "Passed");
}

#[tokio::test(flavor = "multi_thread")]
async fn git_and_the_tools_take_an_old_address() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let app = &install.server.settings.app.url;
    let project = install.project().await;
    let renamed = install.server.rename_project(&project, "Money", &address("money"), &ana()).await;
    assert!(renamed.unwrap());

    // The tool remote gives the main address, and makes no second project.
    let (_, given) = install.tool("remote", json!({ "address": "finance" })).await;
    let given = given["content"][0]["text"].as_str().unwrap().to_owned();
    assert!(given.starts_with(&format!("Git URL: {app}/git/money.git\n")), "{given}");
    assert_eq!(install.server.unarchived_projects().await.unwrap().len(), 1);

    // Git reads at the old address. (A push needs the program of the server as the hook of git, and this is
    // the program of the tests: `packages/web-tests/tests/cloud.spec.ts` pushes.)
    let commit = install.push().await;
    let token = given.split_once("Authorization: Bearer ").unwrap().1.split('"').next().unwrap();
    let header = format!("http.extraHeader=Authorization: Bearer {token}");
    let mut git = tokio::process::Command::new("git");
    git.args(["-c", &header, "ls-remote", &format!("{app}/git/finance.git")]);
    let refs = git.output().await.unwrap();
    assert!(refs.stdout.starts_with(commit.as_bytes()), "{refs:?}");

    assert_eq!(install.ended(&install.build(&commit, 1).await).await.0, "Passed");

    // Each text of a tool has the main address, also for a link and a build with the old one.
    let (_, listed) = install.tool("list", json!({})).await;
    let link = format!("{app}/r/finance/@{commit}/one/");
    let (_, shown) = install.tool("show", json!({ "links": [link] })).await;
    let retry = json!({ "build": format!("finance@{commit}/1") });
    let (_, warned) = install.tool("warnings", retry.clone()).await;
    let (_, retried) = install.tool("retry", retry).await;
    for (answer, part) in [
        (listed, format!("(money@{commit}/1)")),
        (shown, format!("{app}/r/money/@{commit}/one/")),
        (warned, format!("money@{commit}/1")),
        (retried, format!("(money@{commit}/2)")),
    ] {
        let text = answer.to_string();
        assert_ne!(answer["isError"], true, "{text}");
        assert!(text.contains(&part), "{part}: {text}");
        assert!(!text.contains("finance") && !text.contains(project.id.key()), "{text}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_reads_the_errors_of_a_build_with_their_fields() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let package = r#"{ "dependencies": { "b": "2" } }"#;
    install.fakes.files.insert("package.json".to_owned(), package.to_owned());
    let commit = install.push().await;
    let (key, id) = (install.build(&commit, 1).await, format!("finance@{commit}/1"));
    let why = "package-lock.json does not have b 2 of package.json: run `npm install` and commit package-lock.json";
    assert_eq!(install.ended(&key).await, ("Failed".to_owned(), why.to_owned()));
    let text_of = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let list = async || text_of(&install.tool("list", json!({})).await.1);
    let errors =
        async |input: Value| install.tool("errors", input).await.1["structuredContent"].clone();

    // An error of another step has the step and its text.
    let listed = list().await;
    assert!(listed.contains(&format!("the build failed ({id}) at npm ci\n")), "{listed}");
    assert!(listed.contains(&format!("\n    {why}\n    draft page: ")), "{listed}");
    let first = errors(json!({ "build": id })).await;
    assert_eq!((&first["build"], &first["step"]), (&json!(id), &json!("npm ci")));
    assert_eq!(first["errors"]["items"], json!([{ "message": why }]));

    // The result of a check with 61 errors: the list has the first ones, and the tool has them all.
    let all: Vec<Value> = (1..=61)
        .map(|line| {
            json!({
                "video": "one", "chapterNumber": 1, "message": "say: empty text", "fix": "delete the say",
                "rule": "empty-say", "file": "chapter.ts", "line": line,
            })
        })
        .collect();
    let file = format!("files/builds/{}.json", key.key());
    let file = install.server.settings.builds.join(file);
    let mut result: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    result["errors"] = json!(all);
    fs::remove_file(&file).unwrap();
    fs::write(&file, result.to_string()).unwrap();
    let listed = list().await;
    let tenth = "    one, chapter 1 (chapter.ts:10) [empty-say]: say: empty text\n      fix: delete the say\n    51 more errors: call errors with this build id\n";
    assert!(listed.contains(tenth), "{listed}");
    let first = errors(json!({ "build": id })).await;
    assert_eq!(first["errors"]["items"], json!(all[..50]));
    let last = errors(json!({ "build": id, "cursor": first["errors"]["nextCursor"] })).await;
    assert_eq!(
        (&last["errors"]["items"], &last["errors"]["total"]),
        (&json!(all[50..]), &json!(61))
    );
    // The page of the commit has them too.
    let props = install.props(&format!("/projects/finance/commit/{commit}")).await;
    let build = &props["commit"]["builds"][0];
    assert_eq!((&build["n"], &build["errors"]), (&json!(1), &json!(all)));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_reads_the_warnings_of_a_build_in_pages() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    // The pause between two sentences is a part of the times, and not of the speech.
    let theme = "export default { narration: { sentencePauseSeconds: 5 } };";
    install.fakes.files.insert("theme.ts".to_owned(), theme.to_owned());
    let chapter = install.fakes.files["chapter.ts"].replace("a square.`", "a square. It is new.`");
    install.fakes.files.insert("chapter.ts".to_owned(), chapter);
    let commit = install.commit().await;
    // The output of git push gives the id that the tools take.
    let told = install.pushed("ana", &commit).await.unwrap();
    let id = told[0].strip_prefix("Build ").unwrap().split_once(" started. Call list").unwrap().0;
    assert_eq!(id, format!("finance@{commit}/1"));
    let key = install.build(&commit, 1).await;
    assert_eq!(install.ended(&key).await.0, "Passed");
    // The result of a check with 61 warnings: one is of the repository.
    let warning = |video: &str, chapter: u32, rule: &str| json!({ "video": video, "chapterNumber": chapter, "message": "it is small", "fix": "make it larger", "rule": rule });
    let mut warnings: Vec<Value> = (1..=55).map(|n| warning("bonds", n, "layout-tiny")).collect();
    warnings.extend((1..=3).map(|n| warning("one", n, "slow-move")));
    warnings.extend((4..=5).map(|n| warning("one", n, "layout-tiny")));
    warnings.push(json!({
        "message": "it is old", "rule": "old-voice",
    }));
    let file = format!("files/builds/{}.json", key.key());
    let file = install.server.settings.builds.join(file);
    let mut result: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    result["warnings"] = json!(warnings);
    fs::remove_file(&file).unwrap();
    fs::write(&file, result.to_string()).unwrap();

    let call = async |name: &str, arguments: Value| {
        // The test makes more calls than the limit of an hour.
        sqlx::query("DELETE FROM starts").execute(&install.server.database).await.unwrap();
        install.tool(name, arguments).await.1
    };
    let text_of = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let list = text_of(&call("list", json!({})).await);
    let count = "\n    passed with 61 warnings: call warnings with this build id, correct those that are right, and push again\n    draft page: ";
    assert!(list.contains(count) && !list.contains("it is small"), "{list}");

    let (_, tools) = install.mcp("tools/list", json!({})).await;
    let tool = tools["tools"].as_array().unwrap().iter().find(|tool| tool["name"] == "warnings");
    let schema = &tool.unwrap()["outputSchema"];
    assert_eq!(schema["required"], json!(["build", "summary", "warnings"]));
    let page = schema["properties"]["warnings"]["$ref"].as_str().unwrap();
    let page = schema.pointer(page.strip_prefix('#').unwrap()).unwrap();
    let fields = json!(["items", "total", "start", "size", "previousCursor", "nextCursor"]);
    assert_eq!(page["required"], fields);

    // The first page, as a whole.
    let first = call("warnings", json!({ "build": id })).await;
    let of = |video: &str, rule: &str, count: u32| json!({ "video": video, "rule": rule, "count": count });
    let summary = json!([
        of("bonds", "layout-tiny", 55),
        of("one", "slow-move", 3),
        of("one", "layout-tiny", 2),
        { "video": null, "rule": "old-voice", "count": 1 },
    ]);
    let expected = json!({
        "build": id,
        "summary": summary,
        "warnings": {
            "items": warnings[..50],
            "total": 61,
            "start": 0,
            "size": 50,
            "previousCursor": null,
            "nextCursor": "50",
        },
    });
    assert_eq!((&first["structuredContent"], &first["isError"]), (&expected, &json!(false)));
    assert_eq!(first["content"].as_array().unwrap().len(), 1);
    assert_eq!(serde_json::from_str::<Value>(&text_of(&first)).unwrap(), expected);

    // The page of the build has the same groups, and shows one page of one group.
    let props = install.props(&format!("/projects/finance/builds/{commit}/1")).await;
    let shown = |props: &Value| {
        let shown = &props["warnings"];
        json!([shown["group"], shown["page"]["items"], shown["page"]["total"]])
    };
    assert_eq!(props["warnings"]["groups"], summary);
    assert_eq!(shown(&props), json!([0, warnings[..10], 55]));
    let show = async |group: u32, cursor: Value| {
        let asked = json!({ "address": "finance", "commit": commit, "n": 1, "group": group, "cursor": cursor });
        install.act("build/warnings", asked).await
    };
    let last = show(0, json!("50")).await.1;
    assert_eq!(shown(&last["props"]), json!([0, warnings[50..55], 55]));
    let of_one = show(1, Value::Null).await.1;
    assert_eq!(shown(&of_one["props"]), json!([1, warnings[55..58], 3]));
    assert_eq!(show(4, Value::Null).await.0, StatusCode::BAD_REQUEST);

    // Each warning one time, to the end.
    let mut read = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let answer = call("warnings", json!({ "build": id, "cursor": cursor })).await;
        let page = &answer["structuredContent"]["warnings"];
        read.extend(page["items"].as_array().unwrap().clone());
        cursor = page["nextCursor"].clone();
        if cursor.is_null() {
            assert_eq!(page["previousCursor"], "0");
            break;
        }
    }
    assert_eq!(read, warnings);

    // The filters keep the summary of the build.
    let tiny = call("warnings", json!({ "build": id, "rule": "layout-tiny" })).await;
    let tiny = &tiny["structuredContent"];
    assert_eq!((&tiny["warnings"]["total"], &tiny["summary"]), (&json!(57), &summary));
    let none =
        call("warnings", json!({ "build": id, "video": "one", "rule": "no-such-rule" })).await;
    let empty = json!({
        "items": [], "total": 0, "start": 0, "size": 50, "previousCursor": null, "nextCursor": null,
    });
    assert_eq!((&none["structuredContent"]["warnings"], &none["isError"]), (&empty, &json!(false)));

    for cursor in ["7", "100", "next"] {
        let wrong = call("warnings", json!({ "build": id, "cursor": cursor })).await;
        let why = format!("the cursor \"{cursor}\" is not of this list");
        assert!(wrong["isError"] == true && text_of(&wrong).contains(&why), "{wrong}");
    }
    let unknown = call("warnings", json!({ "build": "finance@0/1" })).await;
    assert_eq!(unknown["isError"], true);
    assert_eq!(text_of(&unknown), "warnings refused:\nthere is no build finance@0/1");
    let retried = text_of(&call("retry", json!({ "build": id })).await);
    assert!(retried.contains(&format!("(finance@{commit}/2)")), "{retried}");
}
