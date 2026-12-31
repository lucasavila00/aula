//! Builds of a small project with the aula program of this checkout, from the push to the player.
//! npm, the CDN and the speech are those of `test_support` of `aula-cloud-git-build`.

use std::collections::BTreeMap;
use std::fs;
use std::net::TcpListener as Socket;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::process::Command;
use std::slice;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime};

use aula_cloud_git::Push;
use aula_cloud_git_build::cleaning::CloudLimits;
use aula_cloud_git_build::config as git_build;
use aula_cloud_git_build::test_support as support;
use aula_cloud_git_build::{GitBuild, checks, cleaning, queue};
use aula_cloud_rules::AgentSetup;
use aula_cloud_rules::Right;
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::s2s::Log;
use aula_cloud_store::Failure;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::config::{Origin, Secrets};
use aula_cloud_store::projects::{Address, Project, ProjectId};
use aula_cloud_store::records::Build;
use aula_cloud_store::runs::{Run, RunId};
use aula_cloud_store::settings::Settings;
use aula_cloud_store::stored::RunReport;
use aula_cloud_store::tasks::{NoRetry, Task, TaskKind};
use aula_cloud_store::test_support::bucket::{TestBucket, key, place};
use aula_cloud_store::test_support::database::{Databases, password};
use aula_contract::asset_cache::BUILT_IN;
use aula_contract::{NarrationLanguage, PlayerList, SPEECH_COST, STILL_PLACE, SpeechRequest};
use axum::http::{HeaderMap, StatusCode, header};
use reqwest::redirect::Policy;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::net::TcpListener;
use tokio::sync::{Semaphore, SemaphorePermit};
use tokio::task::JoinHandle;
use tokio::time::{sleep, timeout};
use url::Url;

use crate::config::Config;
use crate::grants::card_url;
use crate::orgs::tests::MARIA;
use crate::pages::tests::ana;
use crate::server::{Server, router};
use crate::web_app::WebApp;

#[path = "tests/merging.rs"]
mod of_merging;
#[path = "tests/queue.rs"]
mod of_queue;
#[path = "tests/settings.rs"]
mod of_settings;
#[path = "tests/speech.rs"]
mod of_speech;

use of_queue::SLOW;

const ANA: &str = "ana@acme.com";
/// The sign-in of the chat (`sign_in`). The one of the browser is 1.
const CHAT: i64 = 2;
/// The cookie of the browser of Ana.
const SESSION: (&str, &str) = ("cookie", "aula-session=ana");
const VOICE: &str = "acme/zoey";
/// The link of the video of the project, when it is published.
const LINK: &str = "/acme/v/b25lLW9uZS1vbmUtb25lLQ";

/// The installs that run at the same time. Each one makes real builds, and with more of them each build is too slow for
/// `BUILT`.
static PLACES: Semaphore = Semaphore::const_new(2);

pub struct Install {
    pub server: Arc<Server>,
    pub git_build: Arc<GitBuild>,
    pub fakes: support::Server,
    /// The speech servers of the config, by their names.
    speech: BTreeMap<String, Url>,
    pub databases: Databases,
    pub bucket: TestBucket,
    http: reqwest::Client,
    /// The sockets of the two servers, for the life of the install. Each start listens on a clone: a port that closes is not
    /// free at once, because a program that another test starts has each open socket of this process until its `exec`.
    sockets: [Socket; 2],
    /// The two servers.
    listen: [JoinHandle<std::io::Result<()>>; 2],
    /// The queue of the builds, with one place.
    pub queue: JoinHandle<()>,
    _place: SemaphorePermit<'static>,
}

/// An origin of a test, for example `http://app.test`.
pub fn origin(url: &str) -> Origin {
    Origin::try_from(Url::parse(url).unwrap()).unwrap()
}

/// The number of the items of a page of a list.
fn count(page: &Value) -> usize {
    page["items"].as_array().unwrap().len()
}

/// Gives the settings the values of a test, with `hourly` builds of a person in one hour.
pub fn limits(hourly: u32) -> impl FnOnce(&mut Settings) {
    move |settings| {
        *settings = Settings {
            git_tokens_per_person_per_hour: 1.try_into().unwrap(),
            mcp_tool_calls_per_person_per_hour: 5.try_into().unwrap(),
            builds_per_person_per_hour: hourly.try_into().unwrap(),
            speech_calls_per_person_per_hour: 100.try_into().unwrap(),
            speech_dollars_per_person_per_hour: 4.0.try_into().unwrap(),
            speech_dollars_per_person_per_day: 10.0.try_into().unwrap(),
            speech_dollars_per_person_per_week: 30.0.try_into().unwrap(),
            max_file_megabytes: 50.try_into().unwrap(),
            max_project_media_megabytes: 500.try_into().unwrap(),
            can_create_orgs: false,
            can_auto_join: settings.can_auto_join,
            agent_setups: vec![AgentSetup::Claude, AgentSetup::ClaudeTeam],
        }
    }
}

/// The limits of the git + build server of a test.
pub fn git_limits() -> git_build::Limits {
    git_build::Limits {
        builds_at_once: 1.try_into().unwrap(),
        max_memory_gigabytes: 4.0.try_into().unwrap(),
        speech_requests_at_once: 8.try_into().unwrap(),
        download_days: 3.try_into().unwrap(),
    }
}

/// The secrets of the database and the bucket of a test.
pub fn secrets() -> Secrets {
    Secrets { password: password(), key: key() }
}

/// The config of the git + build server of an install in `folder`, with the names of the release `names` in `data`. npm and
/// the speech are at `fakes`. `database_url` is of the same release.
pub fn git_config(
    folder: &Path,
    fakes: &Url,
    limits: git_build::Limits,
    names: &str,
    database_url: Url,
) -> git_build::Config {
    git_build::Config {
        data_folder: folder.join("data"),
        database_url,
        secrets: secrets(),
        repositories_folder_name: format!("repositories-{names}"),
        builds_folder: folder.join("builds"),
        cache: CloudLimits { results: BUILT_IN, packages: BUILT_IN.sound },
        speech_servers: at_fakes(fakes),
        limits,
        npm_registry_url: fakes.join("registry/").unwrap(),
    }
}

/// The one speech server of an install, which is at `fakes`.
fn at_fakes(fakes: &Url) -> BTreeMap<String, Url> {
    BTreeMap::from([("acme".to_owned(), fakes.clone())])
}

/// A socket that listens at a free port.
fn socket() -> Socket {
    let socket = Socket::bind(("127.0.0.1", 0)).unwrap();
    socket.set_nonblocking(true).unwrap();
    socket
}

/// A server listens on `socket`, which stays open after it.
fn on(socket: &Socket) -> TcpListener {
    TcpListener::from_std(socket.try_clone().unwrap()).unwrap()
}

impl Install {
    /// An install that listens, with a project at `finance`. A person has `hourly` builds in an hour.
    pub async fn new(hourly: u32) -> Self {
        Self::with(limits(hourly), git_limits()).await
    }

    /// An install that listens, with a project at `finance`.
    async fn with(limits: impl FnOnce(&mut Settings), of_git: git_build::Limits) -> Self {
        let place = PLACES.acquire().await.unwrap();
        let mut fakes = support::Server::start().await;
        fakes.keep_program();
        let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
        let speech = at_fakes(&fakes.app);
        let sockets = [socket(), socket()];
        let (server, git_build, listen) =
            Self::serve(&fakes, &databases, &bucket, (limits, of_git), &speech, "052", &sockets)
                .await;
        assert!(
            server
                .create_project(
                    &server.acme().await,
                    &address("finance"),
                    "finance",
                    Actor::web(&ana())
                )
                .await
                .unwrap()
        );
        fakes.files = {
            let mut files = support::project(Some(&server.config.app_url.url));
            for name in ["package.json", "package-lock.json"] {
                files.insert(name.to_owned(), fakes.files[name].clone());
            }
            files
        };
        let queue = queue::start(&git_build);
        let mut install = Self {
            server,
            git_build,
            fakes,
            speech,
            databases,
            bucket,
            http: client(),
            sockets,
            listen,
            queue,
            _place: place,
        };
        install.narrator(VOICE);
        install
    }

    /// Starts the two servers on the volumes of the install, with the names of the release `names` in `data`. They listen
    /// on `sockets`.
    async fn serve(
        fakes: &support::Server,
        databases: &Databases,
        bucket: &TestBucket,
        (limits, limits_of_git): (impl FnOnce(&mut Settings), git_build::Limits),
        speech: &BTreeMap<String, Url>,
        names: &str,
        [app_socket, git_socket]: &[Socket; 2],
    ) -> (Arc<Server>, Arc<GitBuild>, [JoinHandle<std::io::Result<()>>; 2]) {
        let listener = on(app_socket);
        let port = listener.local_addr().unwrap().port();
        let database = databases.url(names);
        let folder = fakes.at("");
        let app = &fakes.app;
        let git_listener = on(git_socket);
        let of_git = git_listener.local_addr().unwrap();
        let config = Config {
            app_url: origin(&format!("http://127.0.0.1:{port}")),
            oidc_issuer_url: "http://issuer.test".to_owned(),
            oidc_client_id: "aula".to_owned(),
            client_secret: "secret".to_owned(),
            install_admins: vec![MARIA.to_owned()],
            token_signing_secret: "the signing secret of the tests!".to_owned(),
            video_language: NarrationLanguage::En,
            database_url: database.clone(),
            s3: place(&bucket.0),
            secrets: secrets(),
            git_build_url: Url::parse(&format!("http://{of_git}")).unwrap(),
            cdn_url: app.clone(),
        };
        let server = Server::open(config, web_app(&folder)).await.unwrap();
        server.sets(limits).await;
        if server.store.org("acme").await.unwrap().is_none() {
            server.add_acme(ANA).await;
        }
        let mut git = git_config(&folder, app, limits_of_git, names, database);
        git.speech_servers = speech.clone();
        let git_build = GitBuild::open(git, of_git.port()).await.unwrap();
        let app_of_git = aula_cloud_git_build::router(&git_build).unwrap();
        let git = tokio::spawn(async move { axum::serve(git_listener, app_of_git).await });
        // The program of this checkout is in no release.
        let programs = &git_build.config.builds_folder.join("programs");
        if !programs.join(format!("aula-{}", support::version())).exists() {
            support::keep_program(programs);
        }
        let app = router(&server);
        let app = tokio::spawn(async move { axum::serve(listener, app).await });
        (server, git_build, [app, git])
    }

    /// Stops the queue: each new run waits, until `start_queue`.
    pub async fn stop_queue(&mut self) {
        self.queue.abort();
        assert!((&mut self.queue).await.unwrap_err().is_cancelled());
    }

    pub fn start_queue(&mut self) {
        self.queue = queue::start(&self.git_build);
    }

    /// The report of an ended run.
    pub async fn report(&self, id: RunId) -> Option<RunReport> {
        let run = self.run(id).await;
        self.server.report(run.report.as_deref()).await.unwrap()
    }

    /// Gives an ended build the errors or the warnings (`field`) `found`.
    async fn sets(&self, id: RunId, field: &str, found: &[Value]) {
        let mut report = serde_json::to_value(self.report(id).await.unwrap()).unwrap();
        report[field] = json!(found);
        let warnings = i64::try_from(report["warnings"].as_array().unwrap().len()).unwrap();
        let report: RunReport = serde_json::from_value(report).unwrap();
        let report = report.keep(&self.server.store.bucket).await.unwrap();
        sqlx::query("UPDATE runs SET report = $1, warnings = $2 WHERE id = $3")
            .bind(report)
            .bind(warnings)
            .bind(id)
            .execute(&self.server.store.database)
            .await
            .unwrap();
    }

    /// The texts of the log of a build.
    pub async fn log(&self, id: RunId) -> String {
        let lines = self.server.log(id, 0).await.unwrap().0;
        lines.into_iter().filter_map(|line| line.text).collect::<Vec<_>>().join("\n")
    }

    /// Waits until the log of each build that ended is in the bucket.
    pub async fn kept_logs(&self) {
        let left = "SELECT COUNT(*) FROM run_log JOIN runs ON id = run WHERE ended_at IS NOT NULL";
        support::until(support::SOON, "the logs in the bucket", async || {
            let left: i64 =
                sqlx::query_scalar(left).fetch_one(&self.server.store.database).await.unwrap();
            left == 0
        })
        .await;
    }

    /// Stops the server, and starts it with the names of the release `names` in `data`.
    async fn reset(&mut self, names: &str) {
        self.stop().await;
        self.start(names).await;
    }

    async fn stop(&mut self) {
        for server in &mut self.listen {
            server.abort();
            assert!(server.await.unwrap_err().is_cancelled());
        }
        self.stop_queue().await;
        self.server.store.database.close().await;
        // An open connection can keep the stopped server in the process of the test.
        self.git_build._data_lock.unlock().unwrap();
    }

    async fn start(&mut self, names: &str) {
        (self.server, self.git_build, self.listen) = Self::serve(
            &self.fakes,
            &self.databases,
            &self.bucket,
            (limits(10), git_limits()),
            &self.speech,
            names,
            &self.sockets,
        )
        .await;
        self.start_queue();
        self.http = client();
    }

    /// The person `ana` signs in, in the browser and in a chat.
    pub async fn sign_in(&self) {
        self.server.add_sign_in("ana", Some("ana")).await;
        assert_eq!(self.server.add_agent("ana", "ana").await, CHAT);
    }

    pub fn narrator(&mut self, voice: &str) {
        let theme = format!(
            "export default {{ narration: {{ narrator: \"{voice}\", prebuiltVoices: [\"{voice}\"] }} }};"
        );
        self.fakes.files.insert("theme.ts".to_owned(), theme);
    }

    /// Writes the link id `to` in the video of the project, in place of the link id `from`.
    fn links(&mut self, from: &str, to: &str) {
        let json = self.fakes.files.get_mut("aula.json").unwrap();
        assert!(json.contains(from), "{json}");
        *json = json.replace(from, to);
    }

    /// Commits the files of the project, pushes them and starts their build: the commit.
    pub async fn push(&self) -> String {
        let commit = self.commit().await;
        self.accept(&commit).await;
        commit
    }

    /// Commits the files of the project, and moves the draft of the project to it: the commit.
    async fn commit(&self) -> String {
        let (repository, commit) = self.fakes.commit(|_| ());
        let bare = format!("{}.git", self.finance().await.key());
        let bare = self.git_build.config.repositories().join(bare);
        let refs = format!("{commit}:refs/heads/draft");
        let pushed = Command::new("git")
            .args(["--git-dir", repository.to_str().unwrap(), "push", "--quiet"])
            .args([bare.to_str().unwrap(), &refs])
            .status();
        assert!(pushed.unwrap().success());
        commit
    }

    /// Pushes the files of the project, and waits until their build passes: the requests for speech.
    async fn spoken(&self) -> Vec<String> {
        self.fakes.shared.requests.lock().unwrap().clear();
        let id = self.build(&self.push().await, 1).await;
        let (state, error) = self.ended(id).await;
        assert_eq!(state, "Passed", "{error}");
        let requests = self.fakes.shared.requests.lock().unwrap();
        let mut speech: Vec<_> = requests
            .iter()
            .filter_map(|request| request.strip_prefix("POST /speech "))
            .map(|body| serde_json::from_str::<SpeechRequest>(body).unwrap().text)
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
            draft: "draft".to_owned(),
            commit: CommitId::parse(commit).unwrap(),
            by: person.to_owned(),
        };
        self.git_build.pushed(&push).await
    }

    pub async fn sql(&self, text: &'static str) {
        sqlx::raw_sql(text).execute(&self.server.store.database).await.unwrap();
    }

    /// Each row of the activity of a draft or a build: the person, the platform and the kind.
    pub async fn activity(&self) -> Vec<(String, String, String)> {
        let rows = "SELECT person, platform, action ->> 'kind' FROM activity
                    WHERE action::JSON ->> 'kind' <> 'projectCreated' ORDER BY id";
        sqlx::query_as(rows).fetch_all(&self.server.store.database).await.unwrap()
    }

    /// The project, also after a change of its main address.
    pub async fn project(&self) -> Project {
        self.server.store.project_at(&self.server.acme().await, "finance").await.unwrap().unwrap()
    }

    /// The id of the project.
    async fn finance(&self) -> ProjectId {
        self.project().await.id.clone()
    }

    /// The commit of `main` in git.
    async fn main(&self) -> String {
        let repository = self.finance().await.repository().clone();
        let log = Log { repository, at: "main".to_owned() };
        let log = self.server.git.call(log).await.unwrap();
        log[0].id.to_string()
    }

    /// The run of the build `n` of a commit of the project, when there is one.
    pub async fn build(&self, commit: &str, n: i64) -> RunId {
        run_of(&self.server, &self.finance().await, commit, n).await
    }

    /// The run `id`.
    pub async fn run(&self, id: RunId) -> Run {
        self.server.store.run(id).await.unwrap().unwrap()
    }

    /// Makes the run 1 of the build of a commit, which passed, a stopped one: a person can retry it.
    async fn stopped(&self, commit: &str) {
        let id = self.build(commit, 1).await;
        for text in [
            "UPDATE runs SET state = 'stopped' WHERE id = $1",
            "UPDATE builds SET site = NULL WHERE task = (SELECT task FROM runs WHERE id = $1)",
        ] {
            let database = &self.server.store.database;
            sqlx::query(text).bind(id.key()).execute(database).await.unwrap();
        }
    }

    /// Retries the newest build of a commit of the project.
    pub async fn retry(&self, commit: &str) -> Result<RunId, NoRetry> {
        self.retry_in(&self.project().await, commit).await
    }

    /// Retries the newest build of a commit of `project`.
    async fn retry_in(&self, project: &Project, commit: &str) -> Result<RunId, NoRetry> {
        let store = &self.server.store;
        let newest = store.builds_of(&project.id, commit).await.unwrap().remove(0);
        let run = self.run(newest.run).await;
        store.retry(project, &run.task, Actor::web(&ana())).await.unwrap()
    }

    /// The build `id` when it ended: its state and its error.
    pub async fn ended(&self, id: RunId) -> (String, String) {
        ended(&self.server, id).await;
        let run = self.run(id).await;
        (format!("{:?}", run.state), run.error.unwrap_or_default())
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

/// The run `n` of the build of a commit of `project`, when there is one: 1 for the first one.
pub async fn run_of(server: &Server, project: &ProjectId, commit: &str, n: i64) -> RunId {
    let of = async || {
        let builds = server.store.builds_of(project, commit).await.unwrap();
        let mut runs: Vec<_> = builds.into_iter().map(|build| build.run).collect();
        runs.sort_unstable_by_key(|run| run.key());
        runs.get(usize::try_from(n - 1).unwrap()).copied()
    };
    support::until(support::BUILT, "the build", async || of().await.is_some()).await;
    of().await.unwrap()
}

/// The path of the page of a run of `finance`.
fn run_page(run: i64) -> String {
    format!("/acme/projects/finance/runs/{run}")
}

/// The build of the run `id`, as its commit has it.
pub async fn build_of(server: &Server, id: RunId) -> Build {
    let Task { project, kind, .. } = server.store.run(id).await.unwrap().unwrap().task;
    let TaskKind::Build(input) = kind else { panic!("the run {id} is of no build") };
    let builds = server.store.builds_of(&project, input.commit.as_str()).await.unwrap();
    builds.into_iter().find(|build| build.run == id).unwrap()
}

/// The build `id` when it ended.
pub async fn ended(server: &Server, id: RunId) -> Build {
    let build = async || build_of(server, id).await;
    support::until(support::BUILT, "the end of the build", async || {
        !build().await.state.is_active()
    })
    .await;
    build().await
}

fn address(text: &str) -> Address {
    Address::parse(text).unwrap()
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().redirect(Policy::none()).build().unwrap()
}

/// A web app with no file, in `folder`.
fn web_app(folder: &Path) -> WebApp {
    fs::create_dir_all(folder.join("app")).unwrap();
    WebApp {
        folder: folder.to_owned(),
        version: support::version(),
        commit: "f".repeat(40),
        document: "<!--page-->".to_owned(),
        message: "<!--message-->".to_owned(),
        card: "<p>the cards</p>".to_owned(),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_push_gives_a_video_that_a_signed_in_person_watches() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    // The chapter plays a clip, and a sound with a picture.
    let clips = ["clips/demo.mp4", "samples/tone.mp3", "samples/tone.jpg"].map(|path| {
        fs::read(Path::new(env!("AULA_FIXTURES")).join("embed-clip").join(path)).unwrap()
    });
    let source = install.fakes.at("source");
    fs::create_dir_all(&source).unwrap();
    for (name, bytes) in ["clip.mp4", "tone.mp3", "tone.jpg"].iter().zip(&clips) {
        fs::write(source.join(name), bytes).unwrap();
    }
    let embeds = "say`A clip plays.`, embed`a test pattern`(clip), say`A tone plays.`, embed`a green picture`(tone, { image }),\n  ],";
    let chapter = install.fakes.files["chapter.ts"]
        .replace("{ AulaChapter,", "{ AulaChapter, embed,")
        .replace("  ],", embeds);
    let imports = "import clip from \"./clip.mp4\";\nimport image from \"./tone.jpg\";\nimport tone from \"./tone.mp3\";\n";
    install.fakes.files.insert("chapter.ts".to_owned(), format!("{imports}{chapter}"));
    let commit = install.push().await;
    install.accept(&commit).await;
    let id = install.build(&commit, 1).await;
    let (state, error) = install.ended(id).await;
    assert_eq!(state, "Passed", "{error}");
    let report = serde_json::to_value(install.report(id).await.unwrap()).unwrap();
    let steps: Vec<_> = report["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step["step"].as_str().unwrap())
        .collect();
    assert_eq!(steps, ["queue", "git checkout", "npm ci", "aula program", "build", "store"]);
    let speech = support::asked("Vello draws a square.");
    let requests = install.fakes.shared.requests.lock().unwrap().clone();
    assert!(requests.contains(&speech), "{requests:?}");
    assert_eq!((&report["errors"], &report["warnings"]), (&json!([]), &json!([])));
    let build = build_of(&install.server, id).await;
    let site = &*build.site.unwrap();

    // Only a person who signed in to the app opens the page of the video and its files.
    let app = install.server.config.app_url.url.clone();
    let page = format!("{app}/acme/s/{site}/one/");
    let (status, _, body) = install.get(&page, &[]).await;
    assert_eq!((status, &*body), (StatusCode::FORBIDDEN, &b"sign in to watch this video\n"[..]));
    let cookie = [SESSION];
    // The page of the player of the program, with the data of the page of the video. The frame gets the paragraph where it starts.
    let (status, _, body) =
        install.get(&format!("{page}?chapterNumber=1&paragraph=1"), &cookie).await;
    let body = String::from_utf8(body).unwrap();
    assert_eq!(status, StatusCode::OK, "{body}");
    support::by_hand(&install.fakes.at(""), &["player", "player"], support::assets());
    let player = install.fakes.at("player");
    let list = fs::read(player.join("player.json")).unwrap();
    let PlayerList { full, files, .. } = serde_json::from_slice(&list).unwrap();
    let full = fs::read_to_string(player.join(full)).unwrap();
    let (_, after) = full.split_once("<head>").unwrap();
    let (before_still, after_still) = after.split_once(STILL_PLACE).unwrap();
    assert!(body.contains(before_still) && body.ends_with(after_still), "{body}");
    assert!(body.contains(&format!(r#"<div class="splash-still"><img src="{page}"#)), "{body}");
    let version = support::version();
    let key = format!("player/{version}.json");
    assert_eq!(install.server.store.bucket.text(&key).await.unwrap().as_bytes(), list);
    for file in files {
        let (status, _, body) = install.get(&format!("{app}/aula-npm/{version}/{file}"), &[]).await;
        assert_eq!(status, StatusCode::OK, "{file}");
        assert!(body == fs::read(player.join(&file)).unwrap(), "{file}");
    }
    let start =
        body.split_once("application/json\">").unwrap().1.split_once("</script>").unwrap().0;
    let start: Value = serde_json::from_str(start).unwrap();
    let video = &start["player"];
    let name = video["times"][VOICE].as_str().unwrap().to_owned();
    // The page needs no list of the speech server.
    let mut voice = support::voices().voices.remove(0).voice;
    voice.provider = Some("acme".to_owned());
    let player = json!({
        "localId": "one", "title": "The first video", "language": "en", "narrator": VOICE, "voices": [voice],
        "times": video["times"], "thumbnail": video["thumbnail"],
    });
    assert_eq!(start, json!({ "app": app, "files": page, "player": player }));
    let data = format!("{page}{name}");
    assert_eq!(install.get(&data, &[]).await.0, StatusCode::FORBIDDEN);
    let (status, headers, body) = install.get(&data, &cookie).await;
    assert_eq!(
        (status, headers[header::CONTENT_TYPE].to_str().unwrap()),
        (StatusCode::OK, "application/octet-stream")
    );
    let part = install.get(&data, &[SESSION, ("range", "bytes=1-4")]).await;
    assert_eq!((part.0, &*part.2), (StatusCode::PARTIAL_CONTENT, &body[1..5]));
    let tag = headers[header::ETAG].to_str().unwrap();
    let known = install.get(&data, &[SESSION, ("if-none-match", tag)]).await;
    assert_eq!(known.0, StatusCode::NOT_MODIFIED);
    // The times name the scene and the final sound of each chapter, and the site has no speech of a sentence.
    let times: Value = serde_json::from_slice(&body).unwrap();
    let chapters = times["chapters"].as_array().unwrap();
    assert_eq!(chapters.len(), 2);
    for chapter in chapters {
        let scene = chapter["scene"]["scene"]["name"].as_str().unwrap();
        let (status, _, scene) = install.get(&format!("{page}{scene}"), &cookie).await;
        assert_eq!((status, &scene[..2]), (StatusCode::OK, &b"\x1f\x8b"[..]));
        assert_eq!(chapter["sound"]["kind"], "saved");
        let sound = chapter["sound"]["file"].as_str().unwrap();
        let url = format!("{page}{sound}");
        let (status, _, sound) = install.get(&url, &cookie).await;
        assert_eq!(status, StatusCode::OK);
        // Opus packets of 960 samples and 240 bytes, after a pre-skip of 312 samples.
        let samples =
            chapter["samples"].as_u64().unwrap() + chapter["sound"]["tail"].as_u64().unwrap();
        assert_eq!(sound.len() as u64, (312 + samples).div_ceil(960) * 240);
        assert_eq!(install.get(&url, &[]).await.0, StatusCode::FORBIDDEN);
        // The player asks for a part.
        let (status, headers, part) =
            install.get(&url, &[SESSION, ("range", "bytes=100-299")]).await;
        assert_eq!((status, &part[..]), (StatusCode::PARTIAL_CONTENT, &sound[100..300]));
        assert_eq!(headers["content-range"], format!("bytes 100-299/{}", sound.len()));
        let far = install.get(&url, &[SESSION, ("range", "bytes=99999999-")]).await;
        assert_eq!(far.0, StatusCode::RANGE_NOT_SATISFIABLE);
    }
    // They name each clip and the picture of the sound. Each one is an object of the bucket, with the hash of its bytes and
    // its extension as its name, and the server gives it with its type.
    let [video, sound] = chapters[1]["clips"].as_array().unwrap().as_slice() else {
        panic!("not two clips: {times}")
    };
    let named = [&video["file"], &sound["file"], &sound["image"]];
    let kinds = [("mp4", "video/mp4"), ("mp3", "audio/mpeg"), ("jpg", "image/jpeg")];
    for ((name, bytes), (extension, kind)) in named.into_iter().zip(&clips).zip(kinds) {
        assert_eq!(name, &json!(format!("{:x}.{extension}", Sha256::digest(bytes))));
        let name = name.as_str().unwrap();
        let object = install.server.store.bucket.get(&format!("files/{name}"), None).await.unwrap();
        assert_eq!(object.unwrap().body.collect().await.unwrap().to_vec(), *bytes);
        let url = format!("{page}{name}");
        let (status, headers, given) = install.get(&url, &cookie).await;
        assert_eq!(
            (status, headers[header::CONTENT_TYPE].to_str().unwrap()),
            (StatusCode::OK, kind)
        );
        assert!(given == *bytes, "{name}");
        assert_eq!(install.get(&url, &[]).await.0, StatusCode::FORBIDDEN);
    }
    for speech in
        fs::read_dir(install.git_build.config.builds_folder.join("cache/aula-speech")).unwrap()
    {
        let speech = speech.unwrap().file_name().into_string().unwrap();
        let (status, ..) = install.get(&format!("{page}{speech}"), &cookie).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    // The card of a chat has no cookie.
    let card = card_url(
        &install.server,
        &install.server.member_of(CHAT).await,
        site,
        &format!("one/{name}"),
    )
    .unwrap();
    let (status, headers, _) = install.get(&card, &[]).await;
    assert_eq!(
        (status, &headers[header::ACCESS_CONTROL_ALLOW_ORIGIN] == "*"),
        (StatusCode::OK, true)
    );
    let wrong = card.replace(site, &"a".repeat(52));
    assert_eq!(install.get(&wrong, &[]).await.0, StatusCode::FORBIDDEN);

    // A build that passed has no retry.
    assert_eq!(install.retry(&commit).await.unwrap_err(), NoRetry::HasResult);

    let runs = install.props("/acme/projects/finance/runs").await["runs"].take();
    let row = &runs["items"][0];
    let who = json!([row["run"], row["kind"], row["detail"], row["person"], row["platform"]]);
    assert_eq!((count(&runs), who), (1, json!([id.key(), "build", "One", ANA, "mcp"])));
    assert!(row["milliseconds"].as_i64().unwrap() > 0, "{row}");
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_new_sentence_is_spoken() {
    let mut install = Install::new(10).await;
    let square = install.fakes.files["chapter.ts"].clone();
    let circle = square.replace("square", "circle").replace("m.Square", "m.Circle");
    install.fakes.files.insert("circle.ts".to_owned(), circle);
    let json = install.fakes.files["aula.json"].clone();
    let one = r#""chapter.ts""#;
    let two = r#""circle.ts""#;
    install.fakes.files.insert("aula.json".to_owned(), json.replace(one, &format!("{one}, {two}")));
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
    install.fakes.files.insert("aula.json".to_owned(), json.replace(one, &format!("{two}, {one}")));
    let square = square.replace("draws a square.", "draws a blue square.");
    install.fakes.files.insert("chapter.ts".to_owned(), square);
    assert_eq!(install.spoken().await, ["Vello draws a blue square."]);

    // Another version of aula: this program with another number.
    let version = support::version();
    let (rest, last) = version.split_at(version.len() - 1);
    let next = format!("{rest}{}", if last == "9" { "8" } else { "9" });
    let folder =
        install.git_build.config.builds_folder.join("programs").join(format!("aula-{next}"));
    fs::create_dir(&folder).unwrap();
    // The files and not a link: the program knows the types of TypeScript by their real folder.
    let typescript = support::aula().with_file_name("typescript");
    assert!(Command::new("cp").arg("-r").args([&typescript, &folder]).status().unwrap().success());
    let kept = folder.join("aula");
    let renamed = Command::new("sed")
        .env("LC_ALL", "C")
        .arg(format!("s/{}/{next}/g", version.replace('.', r"\.")))
        .arg(support::aula())
        .stdout(fs::File::create(&kept).unwrap())
        .status();
    assert!(renamed.unwrap().success());
    fs::set_permissions(&kept, fs::Permissions::from_mode(0o755)).unwrap();
    install.fakes.package("@beff/aula-cli", &json!({ "version": next }));
    assert_eq!(install.spoken().await, [""; 0]);

    // Another version of the voice: each sentence is spoken again, one time.
    install.fakes.shared.voices.lock().unwrap().as_mut().unwrap().voices[0].voice.version =
        "2".into();
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let all = [
        "A circle.",
        "A square.",
        "The first video.",
        "Vello draws a blue square.",
        "Vello draws a circle.",
    ];
    assert_eq!(install.spoken().await, all);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_says_who_corrects_an_error_of_a_voice() {
    let mut install = Install::new(10).await;
    let shared = install.fakes.shared.clone();
    let asked = || {
        let requests = shared.requests.lock().unwrap();
        requests.iter().any(|request| request.starts_with("POST /speech"))
    };
    // The person who runs the install: the speech server does not answer.
    let voices = shared.voices.lock().unwrap().take();
    let id = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(id).await;
    let says = "the speech server \"acme\" gives HTTP 503: closed for today";
    assert!(state == "Stopped" && error.contains(says), "{state} {error}");

    // The author: the install does not have the voice. No sentence is spoken.
    *shared.voices.lock().unwrap() = voices;
    install.narrator("acme/nobody");
    let id = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(id).await;
    let says = r#"this aula-cloud install does not have the voice "acme/nobody""#;
    assert!(state == "Failed" && error.contains(says), "{state} {error}");
    assert!(!asked());

    // The author: the provider refuses the sentence.
    install.narrator(VOICE);
    let refused = Some(("Vello", Some(StatusCode::UNPROCESSABLE_ENTITY)));
    shared.unspoken.send_replace(refused);
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let id = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(id).await;
    let says = "refuses the sentence \"Vello draws a square.\": closed for today";
    assert!(state == "Failed" && error.contains(says), "{state} {error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_does_not_end_keeps_the_speech_that_it_made() {
    const LAST: &str = "Vello draws a square.";
    let mut install = Install::new(10).await;
    let shared = install.fakes.shared.clone();
    shared.unspoken.send_replace(Some((LAST, None)));
    let commit = install.push().await;
    // The cache gets the two other sentences while the last one has no answer. A file with the name of a hash is
    // complete. Each sentence also has the speech of the voice of aula, which gives the times of its words.
    let cache = install.git_build.config.builds_folder.join("cache/aula-speech");
    let count = || {
        let speech = fs::read_dir(&cache).into_iter().flatten().flatten();
        speech.filter(|file| file.file_name().len() == 64).count()
    };
    let both = async {
        while count() < 4 {
            sleep(Duration::from_millis(50)).await;
        }
    };
    timeout(support::BUILT, both).await.expect("the cache gets two sentences");

    let asked = || {
        let mut requests = shared.requests.lock().unwrap();
        let asked: Vec<_> = requests.drain(..).filter(|one| one.starts_with("POST ")).collect();
        asked
    };
    // The server stops while it waits for the speech, and starts again. The build that starts by itself asks only for the last
    // sentence. It fails, and the cache keeps the others.
    install.stop().await;
    asked();
    shared.unspoken.send_replace(Some((LAST, Some(StatusCode::SERVICE_UNAVAILABLE))));
    install.start("052").await;
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Stopped");
    let failed = install.build(&commit, 2).await;
    let (state, error) = install.ended(failed).await;
    assert!(state == "Stopped" && error.contains("HTTP 503: closed for today"), "{state} {error}");
    assert_eq!(count(), 4);
    shared.unspoken.send_replace(None);
    let passed = install.retry(&commit).await.unwrap();
    assert_eq!(install.ended(passed).await.0, "Passed");
    let last = support::asked(LAST);
    assert_eq!((asked(), count()), (vec![last.clone(), last], 6));
    // The build paid for each sentence one time, also in the run that did not end.
    let all = "A square.The first video.".len() + LAST.len();
    assert_eq!(install.new_speech().await, [(3, i64::try_from(all).unwrap())]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_project_that_names_no_voice_needs_no_speech_server() {
    const GEORGE: &str = "aula/george";
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let (_, answer) = install.tool("voices", json!({})).await;
    let offered: Value =
        serde_json::from_str(answer["content"][0]["text"].as_str().unwrap()).unwrap();
    let offered = offered["voices"].as_array().unwrap();
    let of = |id: &str| offered.iter().filter(|voice| voice["id"] == id).collect::<Vec<_>>();
    let george = json!({
        "id": GEORGE, "name": "George", "description": "aula's own voice.", "languages": ["en"],
        "dollarsPerMinute": 0.0,
    });
    let zoey = json!({
        "id": VOICE, "name": "Zoey", "description": "A clear voice.", "languages": ["en"],
        "dollarsPerMinute": 0.072,
    });
    assert_eq!((of(GEORGE), of(VOICE)), (vec![&george], vec![&zoey]));
    install.fakes.shared.voices.lock().unwrap().take();
    // After a start, the server has no last list.
    install.stop().await;
    install.start("052").await;
    let (_, answer) = install.tool("voices", json!({})).await;
    let text = answer["content"][0]["text"].as_str().unwrap();
    assert!(answer["isError"] == true && text.contains("closed for today"), "{text}");

    // The pause between two sentences is a part of the times, and not of the speech.
    let theme = "export default { narration: { sentencePauseSeconds: 5 } };";
    install.fakes.files.insert("theme.ts".to_owned(), theme.to_owned());
    let chapter = install.fakes.files["chapter.ts"].replace("a square.`", "a square. It is new.`");
    install.fakes.files.insert("chapter.ts".to_owned(), chapter);
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let (state, error) = install.ended(id).await;
    assert_eq!(state, "Passed", "{error}");
    let requests = install.fakes.shared.requests.lock().unwrap().clone();
    assert!(!requests.iter().any(|request| request.contains("/speech")), "{requests:?}");
    let report = install.report(id).await.unwrap();
    assert!(report.errors.is_empty() && !report.steps.is_empty());
    let build = build_of(&install.server, id).await;
    let build_site = build.site.unwrap();
    // The row has the hashes, and the bucket has the files.
    let stored = async |folder: &str, hash: &str| -> Value {
        let text = install.server.store.bucket.text(&format!("{folder}/{hash}")).await.unwrap();
        assert_eq!(hash, format!("{:x}", Sha256::digest(&text)), "{folder}");
        serde_json::from_str(&text).unwrap()
    };
    let site = stored("sites", &build_site).await;
    let of_site = &site["videos"][0];
    let video = stored("texts", of_site["text"].as_str().unwrap()).await;
    let play = stored("plays", of_site["play"].as_str().unwrap()).await;
    let (player, files, starts) = (&play["player"], &play["files"], &play["starts"]);
    let narrator = of_site["narrator"].as_str().unwrap();
    let picture = of_site["picture"].as_str().unwrap();
    assert_eq!((narrator, &player["voices"][0]["id"]), (GEORGE, &json!(GEORGE)));
    let items = video["chapters"][0]["items"].as_array().unwrap();
    let says = |item: &Value| item["text"].as_str().unwrap().contains("a square. It is new.");
    assert!(video["id"] == "one" && items.iter().any(says), "{video}");
    // Each file is an object with the hash of its bytes as its name.
    let files = files.as_object().unwrap();
    for (name, file) in files {
        let object = install.server.store.bucket.get(&format!("files/{name}"), None).await.unwrap();
        let bytes = object.unwrap().body.collect().await.unwrap().to_vec();
        assert_eq!(file["size"], json!(bytes.len()), "{name}");
        let (hash, extension) = name.split_once('.').unwrap_or((name, ""));
        assert_eq!(hash, format!("{:x}", Sha256::digest(&bytes)), "{name}");
        // Only the PNG file of the thumbnail has an extension: the video plays no clip.
        assert_eq!(
            (extension, bytes.starts_with(b"\x89PNG")),
            if name == picture { ("png", true) } else { ("", false) }
        );
    }
    assert_eq!(files[picture]["type"], "image/png");
    let times = player["times"][GEORGE].as_str().unwrap();
    assert!(files.contains_key(times));
    let times = install.server.store.bucket.text(&format!("files/{times}")).await.unwrap();
    let times: Value = serde_json::from_str(&times).unwrap();
    // The times are those of the drawn chapters.
    let seconds = |of: &Value| of.as_f64().unwrap();
    let starts = &starts[GEORGE];
    let length = |chapter: &Value| seconds(&chapter["samples"]) / 48_000.0;
    let real: f64 = times["chapters"].as_array().unwrap().iter().map(length).sum();
    assert!((seconds(&starts["end"]) - real).abs() < 1e-9, "{starts}, not {real}");
    let [chapter, said, end] =
        [&starts["chapters"][0], &starts["paragraphs"][0][0], &starts["end"]].map(seconds);
    // The first chapter starts when the title card ends.
    assert!(0.0 < chapter && chapter < said && said < end, "{starts}");

    // Another build of the same commit makes the same files: the site file is the same, and so each file that it names.
    install.stopped(&commit).await;
    let next = install.retry(&commit).await.unwrap();
    assert_eq!(install.ended(next).await.0, "Passed");
    let next = build_of(&install.server, next).await;
    assert_eq!(next.site.unwrap(), build_site);
}

/// The push came before the archive. The build does not ask if the project is archived, and a person publishes it.
#[tokio::test(flavor = "multi_thread")]
async fn a_push_from_before_the_archive_builds_and_deploys() {
    let mut install = Install::new(2).await;
    install.sign_in().await;
    install.stop_queue().await;
    let commit = install.push().await;
    let archived = install.act("project/archive", json!({ "address": "finance" })).await;
    assert_eq!(archived.0, StatusCode::SEE_OTHER);
    install.start_queue();
    let (state, error) = install.ended(install.build(&commit, 1).await).await;
    assert_eq!(state, "Passed", "{error}");
    let draft = json!({ "address": "finance", "branch": "draft", "commit": commit });
    assert_eq!(install.act("draft/publish", draft).await.0, StatusCode::SEE_OTHER);
    assert_eq!(install.server.store.versions(&install.finance().await).await.unwrap().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_does_not_run_or_pass_says_why() {
    let mut install = Install::new(2).await;
    install.narrator("aula/dora-pt");
    install.sign_in().await;
    install.stop_queue().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    // Why the page of the draft does not let a person publish it.
    let not_publishable = async |install: &Install| {
        let mut page = install.props("/acme/projects/finance/drafts/draft").await;
        // The page has no detail of the build with code mode off.
        assert_eq!((&page["check"]["detail"], &page["buildErrors"]), (&json!(null), &json!([])));
        json!([page["notPublishable"].take(), page["retry"].take()])
    };
    let why = "the videos of the draft are not ready yet: publish the draft when they are";
    assert_eq!(not_publishable(&install).await, json!([why, null]));
    let active = install.retry(&commit).await.unwrap_err();
    install.start_queue();
    assert_eq!(active, NoRetry::Runs(id));
    assert_eq!(install.ended(id).await.0, "Failed");
    let failed = "the videos of the draft could not be prepared: ask your agent to correct the draft, then publish it";
    assert_eq!(not_publishable(&install).await, json!([failed, id]));
    let report = install.report(id).await.unwrap();
    let error = report.errors.iter().map(ToString::to_string).collect::<Vec<_>>().join("\n");
    let expected =
        r#"theme.narration.narrator: "aula/dora-pt" speaks pt-BR, and the project is in en"#;
    assert!(error.contains(expected), "{error}");

    // The server stops in the middle of the build, a second time: a lost build then gets no next build.
    install.stop_queue().await;
    install
        .sql(
            "UPDATE runs SET state = 'running', stalled = 1, ended_at = NULL, log = NULL, report = NULL;
             UPDATE builds SET site = NULL",
        )
        .await;
    install.start_queue();
    let (state, error) = install.ended(id).await;
    assert_eq!(state, "Stopped");
    assert!(error.contains("the server stopped") && error.ends_with("Retry the run."), "{error}");
    let why =
        "the videos of the draft are not ready: press Retry, and publish the draft when they are";
    assert_eq!(not_publishable(&install).await, json!([why, id]));
    let builds = "SELECT COUNT(*) FROM runs";
    let builds: i64 =
        sqlx::query_scalar(builds).fetch_one(&install.server.store.database).await.unwrap();
    assert_eq!(builds, 1);

    let next = install.retry(&commit).await.unwrap();
    assert_eq!(install.ended(next).await.0, "Failed");
    assert_eq!(not_publishable(&install).await, json!([failed, next]));
}

/// The frontend server refuses the push and Retry before the work exists. The git + build server has no limit of a person.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_over_the_limit_of_builds_cannot_push_or_retry() {
    const DRAFT: &str = "/acme/projects/finance/drafts/draft";
    let mut install = Install::new(1).await;
    install.sign_in().await;
    // An empty project: its build fails at once.
    install.fakes.files.remove("aula.json");
    let commit = install.push().await;
    let run = install.build(&commit, 1).await;
    assert_eq!(install.ended(run).await.0, "Failed");
    let database = install.server.store.database.clone();
    let after =
        "SELECT to_char((queued_at + interval '1 hour') AT TIME ZONE 'UTC', 'HH24:MI') FROM runs";
    let after: String = sqlx::query_scalar(after).fetch_one(&database).await.unwrap();
    let why = format!(
        "Build limit reached: 1 build in one hour for {ANA}. Try again after {after} UTC. The page Settings of the Install Admin Panel has this limit: Builds per hour."
    );
    let runs = async || -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM runs").fetch_one(&database).await.unwrap()
    };

    let url = format!("{}/acme/git/finance.git", install.server.config.app_url.url);
    let push = install.server.allowed(CHAT, Right::Push).await;
    let token = install.server.git_token(&push, &install.project().await).await.unwrap();
    let header = format!("http.extraHeader=Authorization: Bearer {token}");
    let clone = install.fakes.at("clone");
    let git = async |args: &[&str]| {
        let mut git = tokio::process::Command::new("git");
        git.args(["-c", &header, "-c", "user.name=Ana", "-c", &format!("user.email={ANA}")]);
        let output = git.args(args).env("LC_ALL", "C").output().await.unwrap();
        (output.status.success(), String::from_utf8(output.stderr).unwrap())
    };
    let at = clone.to_str().unwrap();
    let (cloned, said) = git(&["clone", "--branch", "draft", &url, at]).await;
    assert!(cloned, "{said}");
    let (made, said) = git(&["-C", at, "commit", "--allow-empty", "-m", "Next"]).await;
    assert!(made, "{said}");
    let push = ["-C", at, "push", "origin", "draft"];
    assert_eq!(git(&push).await, (false, format!("fatal: remote error: {why}\n")));
    let (fetched, said) = git(&["-C", at, "fetch", "origin"]).await;
    assert!(fetched, "{said}");
    // The second request of a push, with no first one.
    let pack = install.http.post(format!("{url}/git-receive-pack"));
    let pack = pack.header("authorization", format!("Bearer {token}")).send().await.unwrap();
    assert_eq!(pack.text().await.unwrap()[4..], format!("\u{3}{why}\n"));
    assert_eq!(install.props(DRAFT).await["commit"], json!(commit));

    let (_, page) = install.act("run/retry", json!({ "run": run, "back": DRAFT })).await;
    assert_eq!((&page["url"], &page["props"]["errors"]["text"]), (&json!(DRAFT), &json!(why)));
    let (_, said) = install.tool("retry", json!({ "run": run })).await;
    assert_eq!(said["content"][0]["text"], json!(format!("retry refused: {why}")));
    assert_eq!(runs().await, 1);

    // The build of a commit that is in git starts, and what the server starts by itself does not count.
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let commit = install.commit().await;
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Failed");
    install.sql("UPDATE runs SET queued_at = now() - interval '1 hour' WHERE NOT by_server").await;
    // The hour has room. A real push needs the program of the server (`packages/web-tests/tests/cloud.spec.ts`).
    let (merged, said) = git(&["-C", at, "pull", "--no-rebase", "origin", "draft"]).await;
    assert!(merged, "{said}");
    let (pushed, said) = git(&["-C", at, "push", "--dry-run", "origin", "draft"]).await;
    assert!(pushed, "{said}");
    let (_, next) = install.act("run/retry", json!({ "run": run, "back": DRAFT })).await;
    assert_eq!((next, runs().await), (json!(DRAFT), 3));
}

impl Install {
    /// The answer to the action at `path` of the web app, for the person `ana`: its status, and the link
    /// to go to, the page, or the text of an unexpected error.
    async fn act(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.act_as("ana", path, body).await
    }

    /// The same, for the person with the cookie `cookie`.
    async fn act_as(&self, cookie: &str, path: &str, mut body: Value) -> (StatusCode, Value) {
        crate::pages::tests::from_its_page(path, &mut body);
        let app = &self.server.config.app_url.url;
        let request = self.http.post(format!("{app}/acme/actions/{path}"));
        let session = format!("aula-session={cookie}");
        let request = request.header("origin", app).header("cookie", session);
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
        self.mcp_of("ana", method, params).await
    }

    /// The same for the agent of the person `name`.
    async fn mcp_of(&self, name: &str, method: &str, params: Value) -> (StatusCode, Value) {
        let request = self.http.post(format!("{}/mcp", self.server.config.app_url.url));
        let request = request
            .header("authorization", format!("Bearer {name}"))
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
        let url = format!("{}{path}", self.server.config.app_url.url);
        let (_, _, page) = self.get(&url, &headers).await;
        serde_json::from_slice::<Value>(&page).unwrap()["props"].take()
    }

    /// The lines of the log of `build` after `next`, as its page gets them.
    async fn lines(&self, build: &str, next: u64) -> Value {
        let url = format!("{}{build}/log?after={next}", self.server.config.app_url.url);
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
    // The first one runs until a person stops it.
    let theme = support::video_theme(SLOW);
    let theme = install.fakes.files.insert("video-theme.ts".to_owned(), theme).unwrap();
    let mut commits = Vec::new();
    for at in 0..3 {
        install.fakes.files.insert("push.txt".to_owned(), at.to_string());
        let commit = install.push().await;
        let id = install.build(&commit, 1).await;
        // It is in the queue before the next push.
        support::until(support::SOON, "the build in the queue", async || {
            build_of(&install.server, id).await.state.is_active()
        })
        .await;
        sleep(Duration::from_millis(100)).await;
        commits.push(commit);
        install.fakes.files.insert("video-theme.ts".to_owned(), theme.clone());
    }
    let mut runs = Vec::new();
    for commit in &commits {
        runs.push(install.build(commit, 1).await.key());
    }
    // The page until its queue is `wanted`: the number, the state and the place of each run.
    let queue = async |wanted: Value| {
        let comes = async {
            loop {
                let props = install.props("/acme/runs").await;
                let queued = props["queue"]["runs"].as_array().unwrap();
                let rows = queued.iter().map(|one| &one["run"]);
                let rows: Vec<_> =
                    rows.map(|row| json!([row["run"], row["state"], row["place"]])).collect();
                if json!(rows) == wanted {
                    return props;
                }
                sleep(Duration::from_millis(50)).await;
            }
        };
        timeout(support::BUILT, comes).await.unwrap_or_else(|_| panic!("the queue is not {wanted}"))
    };
    let [one, two, three] = runs[..] else { unreachable!() };
    let props =
        queue(json!([[one, "running", null], [two, "queued", 1], [three, "queued", 2]])).await;
    assert_eq!(props["queue"]["running"], json!(1));
    assert!(props["queue"]["runs"][2]["run"]["milliseconds"].is_i64());
    assert_eq!(count(&props["runs"]), 0);
    let place = install.props(&run_page(three)).await;
    assert_eq!(place["run"]["place"], 2);
    let project = install.props("/acme/projects/finance/runs").await;
    let last = &project["queue"]["runs"][2]["run"];
    assert_eq!(json!([last["run"], last["place"], count(&project["runs"])]), json!([three, 2, 0]));
    install.sql("UPDATE people SET code_mode = TRUE").await;
    let draft = install.props("/acme/projects/finance/drafts/draft").await;
    assert_eq!(draft["newest"]["check"]["detail"]["place"], 2);

    // The first one ends: it is in the list below, and the places move up.
    let first = install.run(RunId::of(one)).await;
    assert!(install.server.store.stop(&first, Actor::web(&ana())).await.unwrap());
    let props = queue(json!([[two, "running", null], [three, "queued", 1]])).await;
    assert_eq!((count(&props["runs"]), &props["runs"]["items"][0]["run"]), (1, &json!(one)));
    queue(json!([[three, "running", null]])).await;
    let props = queue(json!([])).await;
    assert_eq!(json!([props["queue"]["running"], count(&props["runs"])]), json!([0, 3]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_signed_in_person_reads_the_log_of_a_build_while_it_runs() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    // It prints, and its build waits for the speech.
    install.fakes.shared.unspoken.send_replace(Some(("", None)));
    let code = r#"console.log("  12:3 warning[layout-tiny]: tiny text\n  14:1 error[layout-frame]: out of the frame");
console.log("\u001b[31m<script>alert(1)</script>\u001b[0m");"#;
    install.fakes.files.insert("video-theme.ts".to_owned(), support::video_theme(code));
    install.stop_queue().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let page = run_page(id.key());
    // It waits for the one place.
    assert_eq!(install.props(&page).await["run"]["state"], "queued");
    let queue = &install.lines(&page, 0).await["lines"];
    let queue = queue.as_array().unwrap().iter();
    let queue: Vec<_> = queue.map(|line| (&line["step"], &line["text"])).collect();
    assert_eq!(queue, [(&json!("queue"), &Value::Null)]);
    install.start_queue();
    let script = json!(r"\u{1b}[31m<script>alert(1)</script>\u{1b}[0m");
    let shown = async {
        loop {
            let log = install.lines(&page, 0).await;
            let lines = log["lines"].as_array().unwrap();
            if let Some(line) = lines.iter().find(|line| line["text"] == script) {
                assert_eq!((&line["step"], &line["level"]), (&json!("build"), &json!(null)));
                let level = |text: &str| {
                    let line = lines.iter().find(|line| line["text"] == text);
                    line.unwrap_or_else(|| panic!("no {text}: {lines:?}"))["level"].clone()
                };
                assert_eq!(level("  12:3 warning[layout-tiny]: tiny text"), "warning");
                assert_eq!(level("  14:1 error[layout-frame]: out of the frame"), "error");
                break (log["next"].as_u64().unwrap(), lines.len());
            }
            sleep(Duration::from_millis(50)).await;
        }
    };
    let (next, count) = timeout(support::BUILT, shown).await.expect("the page shows the line");
    assert!(build_of(&install.server, id).await.state.is_active());

    // Only who can open the page gets the log.
    let app = &install.server.config.app_url.url;
    for path in ["", "/log.txt", "/log?after=0"] {
        let url = format!("{app}{page}{path}");
        for headers in [&[][..], &[("cookie", "aula-session=other")]] {
            let (status, headers, body) = install.get(&url, headers).await;
            assert_eq!((status, body.len()), (StatusCode::FOUND, 0), "{url}");
            assert!(headers["location"].to_str().unwrap().starts_with("/login?"), "{headers:?}");
        }
    }
    let ana = [("cookie", "aula-session=ana")];
    for path in ["finance/runs/7000/log.txt", "other/runs/7000/log?after=0"] {
        let (status, ..) = install.get(&format!("{app}/acme/projects/{path}"), &ana).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    let (status, ..) = install.get(&format!("{app}{page}/log?after=../a"), &ana).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    install.fakes.shared.unspoken.send_replace(None);
    assert_eq!(install.ended(id).await.0, "Passed");
    let ended = install.lines(&page, 0).await["lines"].take();
    // The bucket has the same lines.
    install.kept_logs().await;
    let log = "SELECT log FROM runs WHERE id = $1";
    let log = sqlx::query_scalar(log).bind(id.key()).fetch_one(&install.server.store.database);
    let log: String = log.await.unwrap();
    let object = install.server.store.bucket.text(&format!("logs/{log}")).await.unwrap();
    let all = install.lines(&page, 0).await["lines"].take();
    assert_eq!((object.lines().count(), &all), (all.as_array().unwrap().len(), &ended));
    let rest = install.lines(&page, next).await["lines"].take();
    assert_eq!(all.as_array().unwrap()[count..], *rest.as_array().unwrap());
    let starts = all.as_array().unwrap().iter().filter(|line| line["text"].is_null());
    let steps: Vec<_> = starts.map(|line| line["step"].as_str().unwrap()).collect();
    assert_eq!(
        steps,
        install.report(id).await.unwrap().steps.iter().map(|time| &*time.step).collect::<Vec<_>>()
    );
    let texts: Vec<_> =
        all.as_array().unwrap().iter().filter_map(|line| line["text"].as_str()).collect();
    for start in
        [format!("commit {commit} "), "the player: ".to_owned(), "built 1 video".to_owned()]
    {
        assert!(texts.iter().any(|text| text.starts_with(&start)), "{start}: {texts:?}");
    }
    let (_, headers, text) = install.get(&format!("{app}{page}/log.txt"), &ana).await;
    assert_eq!(headers[header::CONTENT_TYPE], "text/plain; charset=utf-8");
    assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    let text = String::from_utf8(text).unwrap();
    assert!(
        text.contains("Z ## npm ci\n")
            && text.contains("Z \\u{1b}[31m<script>alert(1)</script>\\u{1b}[0m\n"),
        "{text}"
    );

    // A build that prints more than the limit ends as each other one.
    let code = "for (let i = 0; i < 30000; i++) console.log(`line ${String(i)}`);";
    install.fakes.files.insert("video-theme.ts".to_owned(), support::video_theme(code));
    let id = install.build(&install.push().await, 1).await;
    let (state, error) = install.ended(id).await;
    assert_eq!(state, "Passed", "{error}");
    let lines = install.server.log(id, 0).await.unwrap().0;
    assert_eq!(lines.last().unwrap().step, "store");
    let full = "the log has more than 1 MB: the next lines are not kept";
    assert!(lines.iter().any(|line| line.text.as_deref() == Some(full)), "{}", lines.len());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_publishes_a_draft_and_watches_it_in_a_chat() {
    const SEE: StatusCode = StatusCode::SEE_OTHER;
    const DRAFT: &str = "/acme/projects/finance/drafts/draft";
    let mut install = Install::new(10).await;
    let server = &install.server.clone();
    let app = server.config.app_url.url.clone();
    install.sign_in().await;

    // Before the build passed.
    install.stop_queue().await;
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let draft = json!({ "address": "finance", "branch": "draft", "commit": commit });
    let (status, page) = install.act("draft/publish", draft.clone()).await;
    assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(DRAFT)));
    assert_eq!(
        page["props"]["refused"],
        "Publish refused: the videos of the draft are not ready yet: publish the draft when they are"
    );
    let link = format!("{app}/acme/projects/finance/revisions/1/videos/one/draft");
    let chat = server.person_of(CHAT).await;
    let loading = crate::card::watch(server, &chat, &link).await.unwrap().ok().unwrap();
    assert_eq!(loading.data, json!({ "state": "loading" }));
    install.start_queue();
    assert_eq!(install.ended(id).await.0, "Passed");
    // The card of an open draft opens the page of the draft.
    let open = crate::card::show(server, &chat, std::slice::from_ref(&link)).await.unwrap();
    let open = open.ok().unwrap();
    let open = &open.data["cards"][0];
    assert_eq!(
        open["draft"],
        json!({ "name": "One", "state": "open", "revision": 1, "newest": 1, "ready": null })
    );
    assert_eq!(open["page"], format!("{app}{DRAFT}"));

    // The player of an open draft and of a published video has the write button, not that of a published draft.
    let takes = async |link: &str| {
        let watched = crate::card::watch(server, &chat, link).await.unwrap().ok().unwrap();
        watched.data["start"]["takes"].clone()
    };
    assert_eq!(takes(&link).await, json!("comment"));

    // Publish starts no build: the commit of main has the site of the draft.
    assert!(install.get(&format!("{app}{LINK}"), &[SESSION]).await.0 == StatusCode::NOT_FOUND);
    assert_eq!(install.act("draft/publish", draft.clone()).await, (SEE, json!(DRAFT)));
    // The publish has no run of its own.
    let runs = install.props("/acme/runs").await["runs"].take();
    let rows = runs["items"].as_array().unwrap().iter();
    let rows: Vec<_> = rows.map(|row| json!([row["branch"], row["platform"]])).collect();
    assert_eq!(rows, [json!(["draft", "mcp"])]);
    let project = install.project().await;
    let published = format!("{app}{LINK}");
    let main = install.main().await;
    let of =
        async |commit: &str| server.store.builds_of(&project.id, commit).await.unwrap().remove(0);
    let (copied, built) = (of(&main).await, of(&commit).await);
    assert!(copied.run == install.build(&main, 1).await && copied.branch == "main");
    assert_eq!(copied.site, built.site);
    assert!(copied.report.is_some() && copied.report == built.report);
    let (_, page) = install.act("draft/publish", draft).await;
    let why = "Publish refused: the draft is published as version 1";
    assert_eq!(page["props"]["refused"], why);
    assert_eq!(takes(&link).await, json!(null));
    assert_eq!(takes(&published).await, json!("issue"));

    // A crash after git moved main: the next start gives main its version.
    install.sql("DELETE FROM versions").await;
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!(of(&main).await.site, built.site);

    // Its Retry of the web app answers while the run waits for its place. Two at the same time make one run.
    install.stopped(&commit).await;
    install.stop_queue().await;
    let retry =
        async |install: &Install, run: i64| install.act("run/retry", json!({ "run": run })).await;
    let (one, two) = tokio::join!(retry(&install, id.key()), retry(&install, id.key()));
    let (made, refused) = if one.0 == SEE { (one, two) } else { (two, one) };
    let next = install.build(&commit, 2).await;
    let path = run_page(next.key());
    assert_eq!(made, (SEE, json!(path)));
    let message = |(status, page): (StatusCode, Value)| {
        (status, page["props"]["message"].as_str().unwrap().to_owned())
    };
    let why = "there is nothing to retry: load the page again to see what is ready".to_owned();
    assert_eq!(message(refused), (StatusCode::CONFLICT, why.clone()));
    assert_eq!(message(retry(&install, next.key()).await), (StatusCode::CONFLICT, why.clone()));
    let props = install.props(&path).await;
    assert_eq!((&props["run"]["state"], &props["retryable"]), (&json!("queued"), &json!(false)));
    install.start_queue();
    assert_eq!(install.ended(next).await.0, "Passed");
    let props = install.props(&path).await;
    assert_eq!((&props["run"]["state"], &props["retryable"]), (&json!("passed"), &json!(false)));
    assert_eq!(message(retry(&install, next.key()).await), (StatusCode::CONFLICT, why));
    let why = "there is no run 7000 in the projects that you can read";
    assert_eq!(message(retry(&install, 7000).await), (StatusCode::NOT_FOUND, why.to_owned()));

    // The view of the cards.
    let (_, tools) = install.mcp("tools/list", json!({})).await;
    let tools = tools["tools"].as_array().unwrap();
    let watch = tools.iter().find(|tool| tool["name"] == "watch").unwrap();
    let ui = json!({ "resourceUri": "ui://aula-cloud/videos.html", "visibility": ["app"] });
    assert_eq!(watch["_meta"]["ui"], ui);
    // A chat can ask the person before a card calls a tool that writes.
    assert_eq!(watch["annotations"], json!({ "readOnlyHint": true }));
    let (_, view) = install.mcp("resources/read", json!({ "uri": ui["resourceUri"] })).await;
    let view = &view["contents"][0];
    assert_eq!(view["text"], "<p>the cards</p>");
    assert_eq!(view["mimeType"], "text/html;profile=mcp-app");
    let origin = [&server.config.app_url.url];
    let csp = json!({ "resourceDomains": origin, "connectDomains": origin });
    assert_eq!(view["_meta"]["ui"]["csp"], csp);

    // The cards of the draft and of the published video.
    let links = json!({ "links": [link, published] });
    let (_, shown) = install.tool("show", links).await;
    let cards = &shown["structuredContent"]["cards"];
    assert_eq!((&cards[0]["kind"], &cards[1]["kind"]), (&json!("commit"), &json!("main")));
    let published =
        json!({ "name": "One", "state": "published", "revision": 1, "newest": 1, "ready": null });
    assert_eq!((&cards[0]["draft"], &cards[0]["version"]), (&published, &json!(1)));
    assert_eq!((&cards[0]["page"], &cards[1]["page"]), (&cards[0]["link"], &cards[1]["link"]));
    let text = shown["content"][0]["text"].as_str().unwrap();
    assert!(
        text.contains(" (finance · version 1, draft draft, revision 1, the newest · base none): "),
        "{text}"
    );
    assert!(text.contains(" (finance, published): "), "{text}");
    let (_, watched) = install.tool("watch", json!({ "link": link })).await;
    let part = |path: &str| {
        watched["structuredContent"].pointer(path).unwrap().as_str().unwrap().to_owned()
    };
    let page =
        part("/start/files") + &part(&format!("/start/player/times/{}", VOICE.replace('/', "~1")));
    assert_eq!(install.get(&page, &[]).await.0, StatusCode::OK, "{page}");
    // A browser can ask if the card may send a range. The answer does not check the token: the request for the file does.
    let (_, rest) = page.split_once("/card/").unwrap().1.split_once('/').unwrap();
    let wrong = format!("{}/acme/card/wrong/{rest}", server.config.app_url.url);
    for url in [&page, &wrong] {
        let ask = install.http.request(reqwest::Method::OPTIONS, url);
        let ask = ask.header("origin", "null").header("access-control-request-method", "GET");
        let answer = ask.header("access-control-request-headers", "range").send().await.unwrap();
        assert_eq!(answer.status(), StatusCode::NO_CONTENT);
        assert_eq!(answer.headers()["access-control-allow-origin"], "*");
        assert_eq!(answer.headers()["access-control-allow-headers"], "range");
    }
    assert_eq!(install.get(&wrong, &[("range", "bytes=0-9")]).await.0, StatusCode::FORBIDDEN);
    assert_eq!(install.get(&part("/still"), &[]).await.0, StatusCode::OK);
    let player = install.get(&part("/player"), &[]).await;
    assert_eq!(player.0, StatusCode::OK);
    assert!(part("/player").contains("/lite-"), "{}", part("/player"));
    let two = format!("{app}/acme/projects/finance/history/1/videos/two");
    let (_, refused) = install.tool("show", json!({ "links": [two] })).await;
    assert_eq!(refused["isError"], true);
    let text = refused["content"][0]["text"].as_str().unwrap();
    assert!(text.ends_with(&format!("the build of {main} has no video two")), "{text}");

    // The limits: 1 token and 5 calls of a tool. The second `remote` is the fifth call.
    let remote = json!({ "address": "acme/finance" });
    assert_eq!(install.tool("remote", remote.clone()).await.0, StatusCode::OK);
    for (limit, setting) in [
        (
            "Token limit reached: 1 write token in one hour for ana@acme.com.\nTry again after ",
            "Git tokens per hour",
        ),
        (
            "Tool call limit reached: 5 MCP tool calls in one hour for ana@acme.com.\nTry again after ",
            "Tool calls per hour",
        ),
    ] {
        let (status, refused) = install.tool("remote", remote.clone()).await;
        assert_eq!((status, &refused["isError"]), (StatusCode::OK, &json!(true)));
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(text.starts_with(limit), "{text}");
        let place =
            format!(" The page Settings of the Install Admin Panel has this limit: {setting}.");
        assert!(text.ends_with(&place), "{text}");
    }
}

/// The database refuses each new build, or takes them again.
const BROKEN: &str =
    "CREATE FUNCTION broken() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$;
     CREATE TRIGGER broken BEFORE INSERT ON builds FOR EACH ROW EXECUTE FUNCTION broken();
     CREATE TRIGGER broken BEFORE INSERT ON versions FOR EACH ROW EXECUTE FUNCTION broken()";
const REPAIRED: &str = "DROP FUNCTION broken CASCADE";

#[tokio::test(flavor = "multi_thread")]
async fn a_head_that_lost_its_build_gets_it_with_a_push_or_at_the_start() {
    const DRAFT: &str = "/acme/projects/finance/drafts/draft";
    let mut install = Install::new(10).await;
    install.sign_in().await;
    install.server.add_person("bruno", "bruno@acme.com").await;
    let server = &install.server.clone();
    let row = |person: &str, platform: &str, kind: &str| {
        (person.to_owned(), platform.to_owned(), kind.to_owned())
    };
    let project = install.finance().await;
    let builds = async |commit: &str| server.store.builds_of(&project, commit).await.unwrap().len();
    let not_built = |props: &Value| {
        let check = props.get("newest").unwrap_or(&props["commit"])["check"].clone();
        assert_eq!(check, json!(null));
    };

    // Git has the push of Bruno, and its build gets no row.
    let commit = install.commit().await;
    let activity = vec![row("bruno", "mcp", "draftCreated")];
    install.sql(BROKEN).await;
    assert!(install.pushed("bruno", &commit).await.is_err());
    install.sql(REPAIRED).await;
    assert_eq!((builds(&commit).await, install.activity().await), (0, activity.clone()));
    let of_commit = format!("/acme/projects/finance/commit/{commit}");
    not_built(&install.props(DRAFT).await);
    not_built(&install.props(&of_commit).await);
    let (_, now) =
        install.tool("draft", json!({ "address": "acme/finance", "branch": "draft" })).await;
    let state = format!(
        "@{commit}, pushed by bruno@acme.com\n  not built: the app starts its build by itself. Call draft again after 15 seconds\n"
    );
    assert!(now["content"][0]["text"].as_str().unwrap().contains(&state), "{now}");
    // With no person of the push, the build waits, and the page and the agent read why.
    install.sql("UPDATE revisions SET pushed_by = NULL").await;
    let waits = json!("The person who pushed it must sign in first.");
    assert_eq!(install.props(DRAFT).await["waits"], waits);
    let (_, now) =
        install.tool("draft", json!({ "address": "acme/finance", "branch": "draft" })).await;
    let state = "\n  not built. The build waits: nobody has the email of the person who pushed. That person must sign in first\n";
    assert!(now["content"][0]["text"].as_str().unwrap().contains(state), "{now}");
    install.sql("UPDATE revisions SET pushed_by = 'bruno'").await;
    // The server starts the build by itself: the card and the page of the video wait, and Publish refuses.
    let of_video = "/acme/projects/finance/revisions/1/videos/one/draft";
    let link = format!("{}{of_video}", server.config.app_url.url);
    let (_, card) = install.tool("show", json!({ "links": [link] })).await;
    assert_eq!(card["structuredContent"]["cards"][0]["link"], link, "{card}");
    let (_, watched) = install.tool("watch", json!({ "link": link })).await;
    assert_eq!(watched["structuredContent"], json!({ "state": "loading" }));
    let video = install.props(of_video).await;
    assert_eq!(
        video["message"],
        "the video waits for its turn: open this link again in a few minutes"
    );
    let publish = json!({ "address": "finance", "branch": "draft", "commit": commit });
    let (_, page) = install.act("draft/publish", publish.clone()).await;
    let why = "Publish refused: the videos of the draft are not ready yet: publish the draft when they are";
    assert_eq!(page["props"]["refused"], why);

    // The push comes again, two times at the same moment: one build. The page of the draft and of the commit show it while it
    // waits.
    install.stop_queue().await;
    let (one, two) =
        tokio::join!(install.pushed("bruno", &commit), install.pushed("bruno", &commit));
    let told = [one.unwrap(), two.unwrap()].concat();
    let started = told.iter().filter(|line| line.starts_with("build ")).count();
    assert_eq!((started, builds(&commit).await), (1, 1), "{told:?}");
    let waits = |check: &Value| {
        assert_eq!(check["state"], "queued");
    };
    waits(&install.props(DRAFT).await["newest"]["check"]);
    waits(&install.props(&of_commit).await["commit"]["check"]);
    install.start_queue();
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");
    // This push started no build.
    let told = install.pushed("bruno", &commit).await.unwrap();
    let page = format!("  {}{DRAFT}", server.config.app_url.url);
    assert_eq!(told, ["Draft page, for the person to review when the build passed:", &page]);
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!(builds(&commit).await, 1);
    assert_eq!(install.activity().await, activity);
    let by = "SELECT asked_by FROM runs";
    let by: String = sqlx::query_scalar(by).fetch_one(&server.store.database).await.unwrap();
    assert_eq!(by, "bruno");
    let draft = install.props(DRAFT).await;
    assert_eq!(
        (&draft["name"], &draft["newest"]["check"]["state"]),
        (&json!("One"), &json!("passed"))
    );

    // The same for a publish.
    install.sql(BROKEN).await;
    let failed = install.act("draft/publish", publish.clone()).await;
    assert_eq!(failed.0, StatusCode::INTERNAL_SERVER_ERROR);
    install.sql(REPAIRED).await;
    let main = install.main().await;
    assert_eq!((builds(&main).await, install.activity().await), (0, activity.clone()));
    assert!(server.published(&install.finance().await).await.unwrap().is_none());
    // The version is on no page until it has its row.
    let version = install.props("/acme/projects/finance/history/1").await;
    assert_eq!(version["message"], "finance has no version 1");
    // Git refuses a second click, and the version gets its row: it then has the build of the draft.
    let (_, page) = install.act("draft/publish", publish).await;
    let why = "Publish refused: the draft is published as version 1";
    assert_eq!((&page["props"]["refused"], builds(&main).await), (&json!(why), 1));
    let of_publish = row("ana", "web", "draftPublished");
    let activity = [&activity[..], slice::from_ref(&of_publish)].concat();
    assert_eq!(install.activity().await, activity);
    assert!(server.published(&install.finance().await).await.unwrap().is_some());

    // A start with no change in git writes nothing: Postgres gives each row that it writes another `xmin`.
    let written = async || {
        let rows = "SELECT xmin::TEXT FROM drafts UNION ALL SELECT xmin::TEXT FROM revisions
                    UNION ALL SELECT xmin::TEXT FROM versions";
        let rows = sqlx::query_scalar::<_, String>(rows).fetch_all(&server.store.database);
        (rows.await.unwrap(), builds(&commit).await, builds(&main).await)
    };
    let before = written().await;
    for _ in 0..2 {
        install.git_build.follow_git(None).await.unwrap();
    }
    assert_eq!((written().await, install.activity().await), (before, activity));
    assert!(server.published(&install.finance().await).await.unwrap().is_some());
    assert_eq!(install.props("/acme/projects/finance/history/1").await["check"]["state"], "passed");

    // With no click, the start makes the build and the version. The persons are those of git.
    // A project before it, with no repository, does not stop the start.
    let broken = address("broken");
    assert!(
        server
            .create_project(&server.acme().await, &broken, "Broken", Actor::web(&ana()))
            .await
            .unwrap()
    );
    let project = server.store.project_at(&server.acme().await, "broken").await.unwrap().unwrap();
    let bare = format!("{}.git", project.id.key());
    fs::remove_dir_all(install.git_build.config.repositories().join(bare)).unwrap();
    install
        .sql("DELETE FROM speech_calls; DELETE FROM versions; DELETE FROM tasks; DELETE FROM revisions; DELETE FROM drafts; DELETE FROM activity")
        .await;
    install.git_build.follow_git(None).await.unwrap();
    let id = install.build(&commit, 1).await;
    assert_eq!(install.ended(id).await.0, "Passed");
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!((builds(&commit).await, builds(&main).await), (1, 1));
    let made = [row("ana", "mcp", "draftCreated"), row("ana", "web", "draftPublished")];
    assert_eq!(install.activity().await, made);
}

/// The database refuses each new head of a draft too, after `BROKEN`. `REPAIRED` ends both.
const BROKEN_DRAFTS: &str = "CREATE TRIGGER broken BEFORE INSERT OR UPDATE ON drafts FOR EACH ROW EXECUTE FUNCTION broken()";

#[tokio::test(flavor = "multi_thread")]
async fn the_server_repairs_a_push_that_the_database_lost() {
    let mut install = Install::new(10).await;
    let git_build = install.git_build.clone();
    let row = async |install: &Install| {
        let rows = r#"SELECT pushed_by, "commit", number, (SELECT COUNT(*) FROM builds) FROM revisions
                      ORDER BY number DESC"#;
        let rows = sqlx::query_as::<_, (String, String, i64, i64)>(rows);
        rows.fetch_optional(&install.server.store.database).await.unwrap()
    };
    install.server.add_person("bruno", "bruno@acme.com").await;

    // Each push has one revision and one build.
    let of =
        |person: &str, head: &str, count| Some((person.to_owned(), head.to_owned(), count, count));

    // A round during a push of Bruno sees a new head of the email of Ana. It leaves the head to the push.
    let start = git_build.follow_git(None).await.unwrap();
    let commit = install.commit().await;
    let round = git_build.follow_git(Some(&start)).await.unwrap();
    assert_eq!(row(&install).await, None);
    install.pushed("bruno", &commit).await.unwrap();
    let round = git_build.follow_git(Some(&round)).await.unwrap();
    let round = git_build.follow_git(Some(&round)).await.unwrap();
    let pushed = of("bruno", &commit, 1);
    assert_eq!(row(&install).await, pushed);
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");

    // The database loses the next push, and the rounds that come while it fails go on.
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let commit = install.commit().await;
    install.sql(BROKEN).await;
    install.sql(BROKEN_DRAFTS).await;
    assert!(install.pushed("bruno", &commit).await.is_err());
    let rounds = checks::start(&git_build, round, Duration::from_millis(100));
    sleep(Duration::from_millis(500)).await;
    assert_eq!(row(&install).await, pushed);
    install.sql(REPAIRED).await;
    // Git has only the email of the commit.
    let repaired = of("ana", &commit, 2);
    support::until(support::SOON, "the repair", async || row(&install).await == repaired).await;
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");
    assert!(!rounds.is_finished());
    rounds.abort();

    // Nobody had the email of the head at the repair, and now Ana has it.
    install
        .sql("DELETE FROM speech_calls; DELETE FROM tasks; UPDATE revisions SET pushed_by = NULL")
        .await;
    git_build.follow_git(None).await.unwrap();
    assert_eq!(row(&install).await, Some(("ana".to_owned(), commit.clone(), 2, 1)));
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");
}

/// `docs/adr/56-a-commit-has-one-draft-or-one-version.md`, for a commit with no build. A real push needs the program of the
/// server: `crates/aula-cloud-git/tests/git.rs` has the refusal of a commit that is one of the heads.
#[tokio::test(flavor = "multi_thread")]
async fn a_commit_with_no_build_has_one_draft_too() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let project = install.finance().await;
    let git_build = install.git_build.clone();
    let heads = async || -> Vec<(String, String, String)> {
        let heads = git_build.heads(&project).await.unwrap().into_iter();
        let mut heads: Vec<_> =
            heads.map(|head| (head.draft, head.name, head.commit.to_string())).collect();
        heads.sort();
        heads
    };
    let head = |commit: &str| ("draft".to_owned(), "One".to_owned(), commit.to_owned());

    // A push that comes during the publish of its draft starts no build.
    let first = install.push().await;
    assert_eq!(install.ended(install.build(&first, 1).await).await.0, "Passed");
    let publish = json!({ "address": "finance", "branch": "draft", "commit": first });
    assert_eq!(install.act("draft/publish", publish).await.0, StatusCode::SEE_OTHER);
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let late = install.commit().await;
    // Before the rows of the push, git has the commit.
    let mut both = [head(&first), head(&late)];
    both.sort();
    assert_eq!(heads().await, both);
    install.pushed("ana", &late).await.unwrap();
    let builds = r#"SELECT count(*) FROM builds WHERE "commit" = $1"#;
    let builds = sqlx::query_scalar::<_, i64>(builds).bind(&late);
    assert_eq!(builds.fetch_one(&install.server.store.database).await.unwrap(), 0);
    assert_eq!(heads().await, both);

    // The database refuses the commit in a second draft.
    let bare = install.git_build.config.repositories().join(format!("{}.git", project.key()));
    let made = Command::new("git")
        .args(["--git-dir", bare.to_str().unwrap(), "branch", "second", &late])
        .status();
    assert!(made.unwrap().success());
    let push = Push {
        repository: project.repository().clone(),
        draft: "second".to_owned(),
        commit: CommitId::parse(&late).unwrap(),
        by: "ana".to_owned(),
    };
    let error = install.git_build.pushed(&push).await.unwrap_err().to_string();
    assert!(error.contains("revisions_project_commit_key"), "{error}");
}

/// The clock of the run is one year later than that of the files.
#[tokio::test(flavor = "multi_thread")]
async fn the_server_cleans_the_results_in_the_asset_cache() {
    let install = Install::new(1).await;
    let [speech, package, cdn] = ["aula-speech/a", "aula-packages/a", "cdn/a"]
        .map(|file| install.git_build.config.builds_folder.join("cache").join(file));
    for file in [&speech, &package, &cdn] {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, "a").unwrap();
    }
    let year = || SystemTime::now() + Duration::from_secs(365 * 24 * 60 * 60);
    let rounds = cleaning::start(&install.git_build, Duration::from_millis(20), year);
    support::until(support::SOON, "the cleaning", async || !speech.exists() && !package.exists())
        .await;
    assert!(cdn.exists());
    rounds.abort();
}

/// Pushes the files of the test as the draft `draft` of the project at `address`, from its version `main`: the commit and
/// its build.
async fn push_draft(
    install: &Install,
    address: &str,
    draft: &str,
    main: Option<&str>,
) -> (String, RunId) {
    let project = install
        .server
        .store
        .project_at(&install.server.acme().await, address)
        .await
        .unwrap()
        .unwrap();
    let bare = format!("{}.git", project.id.key());
    let bare = install.git_build.config.repositories().join(bare);
    let git = |folder: &Path, args: &[&str]| {
        let ran = Command::new("git").arg("-C").arg(folder).args(args).status();
        assert!(ran.unwrap().success(), "{args:?}");
    };
    let bare = bare.to_str().unwrap();
    let (repository, commit) = install.fakes.commit(|folder| {
        if main.is_some() {
            git(folder, &["fetch", "--quiet", bare, "main"]);
            git(folder, &["reset", "--quiet", "--soft", "FETCH_HEAD"]);
        }
    });
    git(&repository, &["push", "--quiet", bare, &format!("{commit}:refs/heads/{draft}")]);
    let push = Push {
        repository: project.id.repository().clone(),
        draft: draft.to_owned(),
        commit: CommitId::parse(&commit).unwrap(),
        by: "ana".to_owned(),
    };
    install.git_build.pushed(&push).await.unwrap();
    let build = run_of(&install.server, &project.id, &commit, 1).await;
    (commit, build)
}

/// Pushes a draft as `push_draft` does, and waits until its build passes: what the page of the draft sends to publish it.
async fn drafts(install: &Install, address: &str, draft: &str, main: Option<&str>) -> Value {
    let (commit, build) = push_draft(install, address, draft, main).await;
    let (state, error) = install.ended(build).await;
    assert_eq!(state, "Passed", "{error}");
    json!({ "address": address, "branch": draft, "commit": commit })
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_comes_from_the_code_and_is_of_one_project() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let app = install.server.config.app_url.url.clone();
    let publish = async |install: &Install, draft: Value| {
        let (status, page) = install.act("draft/publish", draft).await;
        (status == StatusCode::SEE_OTHER, page["props"]["refused"].clone())
    };
    let first = drafts(&install, "finance", "first", None).await;

    // The first build of a copy of the project fails, also when nobody published the project.
    assert!(
        install
            .server
            .create_project(
                &install.server.acme().await,
                &address("copy"),
                "copy",
                Actor::web(&ana())
            )
            .await
            .unwrap()
    );
    let taken =
        "one [link-id-taken]: another project of the organization has the linkId of this video";
    let refused = ("Failed".to_owned(), taken.to_owned());
    install.fakes.files.insert("README.md".to_owned(), "A copy".to_owned());
    let (commit, build) = push_draft(&install, "copy", "first", None).await;
    assert_eq!(install.ended(build).await, refused);
    let copy = install
        .server
        .store
        .project_at(&install.server.acme().await, "copy")
        .await
        .unwrap()
        .unwrap();
    let again = install.retry_in(&copy, &commit).await.unwrap();
    assert_eq!(install.ended(again).await, refused);
    let (_, now) =
        install.tool("draft", json!({ "address": "acme/copy", "branch": "first" })).await;
    let now = now["content"][0]["text"].as_str().unwrap();
    assert!(now.contains(taken), "{now}");
    let (_, errors) = install.tool("errors", json!({ "run": again })).await;
    let error = &errors["structuredContent"]["errors"]["items"][0];
    let fix = error["fix"].as_str().unwrap();
    let of_copy = fix.strip_prefix("write in the video one of aula.json: \"linkId\": \"").unwrap();
    let of_copy = of_copy.strip_suffix('"').unwrap().to_owned();
    assert_eq!((&error["video"], of_copy.len()), (&json!("one"), 22));
    let page = install.props(&format!("/acme/projects/copy/runs/{again}")).await;
    assert_eq!(page["run"]["errors"][0]["video"], "one");

    // With the new link id, the next build passes.
    let of_finance = LINK.strip_prefix("/acme/v/").unwrap();
    install.links(of_finance, &of_copy);
    let second = drafts(&install, "copy", "second", None).await;
    install.links(&of_copy, of_finance);
    assert_eq!(publish(&install, second).await, (true, json!(null)));
    assert_eq!(publish(&install, first).await, (true, json!(null)));
    assert_eq!(install.props(LINK).await["address"], "finance");
    assert_eq!(install.props(&format!("/acme/v/{of_copy}")).await["address"], "copy");

    // The video has another localId: the link stays.
    let json = install.fakes.files.get_mut("aula.json").unwrap();
    *json = json.replace(r#""localId":"one""#, r#""localId":"two""#);
    let main = install.main().await;
    let second = drafts(&install, "finance", "second", Some(&main)).await;
    let changes = install.props("/acme/projects/finance/drafts/second").await["changes"].clone();
    assert_eq!(changes["line"], "1 video changed.");
    let part = json!({ "part": "localId", "before": "one", "after": "two" });
    assert_eq!(changes["videos"][0]["parts"], json!([part]));
    assert_eq!(publish(&install, second).await, (true, json!(null)));
    assert_eq!(install.props(LINK).await["localId"], "two");

    // The video has another link id: it is another video, and the old link opens nothing.
    let new = "dHdvLXR3by10d28tdHdvLQ";
    install.links(of_finance, new);
    let main = install.main().await;
    let third = drafts(&install, "finance", "third", Some(&main)).await;
    let page = install.props("/acme/projects/finance/drafts/third").await;
    assert_eq!(page["changes"]["line"], "1 video added, 1 removed.");
    assert_eq!(publish(&install, third).await, (true, json!(null)));
    assert_eq!(install.props(&format!("/acme/v/{new}")).await["localId"], "two");
    let old = install.get(&format!("{app}{LINK}"), &[SESSION]).await;
    assert_eq!(old.0, StatusCode::NOT_FOUND);

    // The publish deleted the old link id: the other project can have it.
    install.links(new, of_finance);
    let fourth = drafts(&install, "copy", "fourth", Some(&main)).await;
    assert_eq!(publish(&install, fourth).await, (true, json!(null)));
    assert_eq!(install.props(LINK).await["address"], "copy");
}

#[tokio::test(flavor = "multi_thread")]
async fn one_of_two_builds_with_one_link_id_gets_it() {
    let mut install = Install::with(
        limits(10),
        git_build::Limits { builds_at_once: 2.try_into().unwrap(), ..git_limits() },
    )
    .await;
    assert!(
        install
            .server
            .create_project(
                &install.server.acme().await,
                &address("copy"),
                "copy",
                Actor::web(&ana())
            )
            .await
            .unwrap()
    );
    // The two builds run at the same time.
    let (_, finance) = push_draft(&install, "finance", "first", None).await;
    install.fakes.files.insert("README.md".to_owned(), "A copy".to_owned());
    let (_, copy) = push_draft(&install, "copy", "first", None).await;
    let mut ends = [install.ended(finance).await, install.ended(copy).await];
    ends.sort();
    let taken =
        "one [link-id-taken]: another project of the organization has the linkId of this video";
    assert_eq!(
        ends,
        [("Failed", taken), ("Passed", "")]
            .map(|(state, error)| (state.to_owned(), error.to_owned()))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn new_names_are_a_reset_and_the_old_names_have_the_old_videos() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let commit = install.push().await;
    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");
    let draft = json!({ "address": "finance", "branch": "draft", "commit": commit });
    assert_eq!(install.act("draft/publish", draft).await.0, StatusCode::SEE_OTHER);
    let main = install.main().await;

    install.reset("053").await;
    assert!(
        install.server.unarchived_projects(&install.server.acme().await).await.unwrap().is_empty()
    );

    // Back to the old names, and the volume `builds` is lost: the version plays with no new build.
    install.stop().await;
    fs::remove_dir_all(&install.git_build.config.builds_folder).unwrap();
    install.start("052").await;
    assert_eq!(install.main().await, main);
    let id = install.build(&main, 1).await;
    assert_eq!(install.ended(id).await.0, "Passed");
    let app = install.server.config.app_url.url.clone();
    let person = [("cookie", "aula-session=ana")];
    let page = async |path: &str| install.get(&format!("{app}{path}"), &person).await;
    for path in ["/acme", "/acme/projects/finance", "/acme/projects/finance/drafts/draft", LINK] {
        assert_eq!(page(path).await.0, StatusCode::OK, "{path}");
    }
    let build = build_of(&install.server, id).await;
    let frame = format!("{app}/acme/s/{}/one/", build.site.unwrap());
    let player = install.get(&frame, &[SESSION]).await;
    assert_eq!(player.0, StatusCode::OK);

    // A new build makes the speech again.
    install.stopped(&main).await;
    let again = json!({ "run": id });
    assert_eq!(install.act("run/retry", again).await.0, StatusCode::SEE_OTHER);
    assert_eq!(install.ended(install.build(&main, 2).await).await.0, "Passed");
}

#[tokio::test(flavor = "multi_thread")]
async fn git_and_the_tools_take_an_old_address() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let app = &install.server.config.app_url.url;
    let project = install.project().await;
    let by = install.server.allowed(CHAT, Right::RenameProject).await;
    let renamed = install.server.rename_project(&project, "Money", &address("money"), &by).await;
    assert!(renamed.unwrap());

    // The tool remote gives the main address, and makes no second project.
    let (_, given) = install.tool("remote", json!({ "address": "acme/finance" })).await;
    let given = given["content"][0]["text"].as_str().unwrap().to_owned();
    assert!(given.starts_with(&format!("Git URL: {app}/acme/git/money.git\n")), "{given}");
    assert_eq!(
        install.server.unarchived_projects(&install.server.acme().await).await.unwrap().len(),
        1
    );

    // Git reads at the old address. (A push needs the program of the server as the hook of git, and this is
    // the program of the tests: `packages/web-tests/tests/cloud.spec.ts` pushes.)
    let commit = install.push().await;
    let token = given.split_once("Authorization: Bearer ").unwrap().1.split('"').next().unwrap();
    let header = format!("http.extraHeader=Authorization: Bearer {token}");
    let mut git = tokio::process::Command::new("git");
    git.args(["-c", &header, "ls-remote", &format!("{app}/acme/git/finance.git")]);
    let refs = git.output().await.unwrap();
    assert!(refs.stdout.starts_with(commit.as_bytes()), "{refs:?}");

    assert_eq!(install.ended(install.build(&commit, 1).await).await.0, "Passed");

    // Each text of a tool has the main address, also for a link and a build with the old one.
    let (_, now) =
        install.tool("draft", json!({ "address": "acme/finance", "branch": "draft" })).await;
    let link = format!("{app}/acme/projects/finance/revisions/1/videos/one/draft");
    let (_, shown) = install.tool("show", json!({ "links": [link] })).await;
    let id = install.build(&commit, 1).await;
    let (_, retried) = install.tool("retry", json!({ "run": id })).await;
    for (answer, part, refused) in [
        (now, format!(", run {id})"), false),
        (shown, format!("{app}/acme/projects/money/revisions/1/videos/one/draft"), false),
        (
            retried,
            format!("retry refused: {} has its site", install.run(id).await.task.name()),
            true,
        ),
    ] {
        let text = answer.to_string();
        assert_eq!(answer["isError"] == true, refused, "{text}");
        assert!(text.contains(&part), "{part}: {text}");
        assert!(!text.contains("finance") && !text.contains(project.id.key()), "{text}");
    }
}

/// The answer gives the correct address. It uses no token: the only one of the hour is for the call that follows.
#[tokio::test(flavor = "multi_thread")]
async fn the_tool_remote_refuses_an_address_with_capitals() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let (_, refused) = install.tool("remote", json!({ "address": "acme/Finance" })).await;
    assert_eq!(refused["isError"], true);
    let text = refused["content"][0]["text"].as_str().unwrap();
    assert!(text.starts_with("Use the address finance: "), "{text}");
    assert_eq!(
        install.server.unarchived_projects(&install.server.acme().await).await.unwrap().len(),
        1
    );
    let (_, given) = install.tool("remote", json!({ "address": "acme/finance" })).await;
    assert_ne!(given["isError"], true, "{given}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_reads_the_errors_of_a_build_with_their_fields() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    // The text of an error is from the project: it can have each character.
    let package = r#"{ "dependencies": { "b": "2\u0000" } }"#;
    install.fakes.files.insert("package.json".to_owned(), package.to_owned());
    let commit = install.push().await;
    let id = install.build(&commit, 1).await;
    let why = "package-lock.json does not have b 2\0 of package.json: run `npm install` and commit package-lock.json";
    assert_eq!(install.ended(id).await, ("Failed".to_owned(), why.replace('\0', "")));
    let text_of = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let draft = async || {
        let input = json!({ "address": "acme/finance", "branch": "draft" });
        text_of(&install.tool("draft", input).await.1)
    };
    let errors =
        async |input: Value| install.tool("errors", input).await.1["structuredContent"].clone();

    // An error of another step has the step and its text.
    let now = draft().await;
    let name = install.run(id).await.task.name();
    assert!(now.contains(&format!("\n  failed ({name}, run {id}) at npm ci: ")), "{now}");
    assert!(now.contains(&format!("\n    {why}\n  draft page: ")), "{now}");
    let first = errors(json!({ "run": id })).await;
    assert_eq!((&first["run"], &first["step"]), (&json!(id), &json!("npm ci")));
    assert_eq!(first["errors"]["items"], json!([{ "message": why }]));

    // The result of a check with 61 errors: the tool draft has the first ones, and the tool errors has them all.
    let all: Vec<Value> = (1..=61)
        .map(|line| {
            json!({
                "video": "one", "chapterNumber": 1, "message": "say: empty text", "fix": "delete the say",
                "rule": "empty-say", "file": "chapter.ts", "line": line,
            })
        })
        .collect();
    install.sets(id, "errors", &all).await;
    let now = draft().await;
    let tenth = "    one, chapter 1 (chapter.ts:10) [empty-say]: say: empty text\n      fix: delete the say\n    51 more errors: call errors with run ";
    assert!(now.contains(tenth), "{now}");
    let first = errors(json!({ "run": id })).await;
    assert_eq!(first["errors"]["items"], json!(all[..50]));
    let last = errors(json!({ "run": id, "cursor": first["errors"]["nextCursor"] })).await;
    assert_eq!(
        (&last["errors"]["items"], &last["errors"]["total"]),
        (&json!(all[50..]), &json!(61))
    );
    // The page of the run has them too.
    let props = install.props(&run_page(id.key())).await;
    assert_eq!(props["run"]["errors"], json!(all));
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
    // The output of git push gives the number that the tools take.
    let told = install.pushed("ana", &commit).await.unwrap();
    let id = install.build(&commit, 1).await;
    let line = format!(
        "{}, run {id}. For the videos or the errors, call draft with acme/finance and draft.",
        install.run(id).await.task.name()
    );
    assert_eq!(told[0], line);
    assert_eq!(install.ended(id).await.0, "Passed");
    // The result of a check with 61 warnings: one is of the project.
    let warning = |video: &str, chapter: u32, rule: &str| json!({ "video": video, "chapterNumber": chapter, "message": "it is small", "fix": "make it larger", "rule": rule });
    let mut warnings: Vec<Value> = (1..=55).map(|n| warning("bonds", n, "layout-tiny")).collect();
    warnings.extend((1..=3).map(|n| warning("one", n, "slow-move")));
    warnings.extend((4..=5).map(|n| warning("one", n, "layout-tiny")));
    warnings.push(json!({
        "message": "it is old", "rule": "old-voice",
    }));
    install.sets(id, "warnings", &warnings).await;

    let call = async |name: &str, arguments: Value| {
        // The test makes more calls than the limit of an hour.
        sqlx::query("DELETE FROM starts").execute(&install.server.store.database).await.unwrap();
        install.tool(name, arguments).await.1
    };
    let text_of = |answer: &Value| answer["content"][0]["text"].as_str().unwrap().to_owned();
    let now =
        text_of(&call("draft", json!({ "address": "acme/finance", "branch": "draft" })).await);
    let count = format!(
        "\n  61 warnings: call warnings with run {id}, correct those that are right, and push again\n"
    );
    assert!(now.contains(&count) && !now.contains("it is small"), "{now}");

    let (_, tools) = install.mcp("tools/list", json!({})).await;
    let tool = tools["tools"].as_array().unwrap().iter().find(|tool| tool["name"] == "warnings");
    let schema = &tool.unwrap()["outputSchema"];
    assert_eq!(schema["required"], json!(["run", "summary", "warnings"]));
    let page = schema["properties"]["warnings"]["$ref"].as_str().unwrap();
    let page = schema.pointer(page.strip_prefix('#').unwrap()).unwrap();
    let fields = json!(["items", "total", "start", "size", "previousCursor", "nextCursor"]);
    assert_eq!(page["required"], fields);

    // The first page, as a whole.
    let first = call("warnings", json!({ "run": id })).await;
    let of = |video: &str, rule: &str, count: u32| json!({ "video": video, "rule": rule, "count": count });
    let summary = json!([
        of("bonds", "layout-tiny", 55),
        of("one", "slow-move", 3),
        of("one", "layout-tiny", 2),
        { "video": null, "rule": "old-voice", "count": 1 },
    ]);
    let expected = json!({
        "run": id,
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

    // The page of the run has the same groups. With an open group, it has one page of it.
    let props = install.props(&run_page(id.key())).await;
    let shown = |props: &Value| {
        let shown = &props["warnings"];
        json!([shown["page"]["items"], shown["page"]["total"]])
    };
    assert_eq!(props["warnings"]["groups"], summary);
    assert_eq!(props["warnings"]["page"], json!(null));
    let show =
        async |query: &str| shown(&install.props(&format!("{}?{query}", run_page(id.key()))).await);
    assert_eq!(show("group=0").await, json!([warnings[..10], 55]));
    assert_eq!(show("group=0&cursor=50").await, json!([warnings[50..55], 55]));
    assert_eq!(show("group=1").await, json!([warnings[55..58], 3]));

    // Each warning one time, to the end.
    let mut read = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let answer = call("warnings", json!({ "run": id, "cursor": cursor })).await;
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
    let tiny = call("warnings", json!({ "run": id, "rule": "layout-tiny" })).await;
    let tiny = &tiny["structuredContent"];
    assert_eq!((&tiny["warnings"]["total"], &tiny["summary"]), (&json!(57), &summary));
    let none = call("warnings", json!({ "run": id, "video": "one", "rule": "no-such-rule" })).await;
    let empty = json!({
        "items": [], "total": 0, "start": 0, "size": 50, "previousCursor": null, "nextCursor": null,
    });
    assert_eq!((&none["structuredContent"]["warnings"], &none["isError"]), (&empty, &json!(false)));

    for cursor in ["7", "100", "next"] {
        let wrong = call("warnings", json!({ "run": id, "cursor": cursor })).await;
        let why = format!("the cursor \"{cursor}\" is not of this list");
        assert!(wrong["isError"] == true && text_of(&wrong).contains(&why), "{wrong}");
    }
    let unknown = call("warnings", json!({ "run": 7000 })).await;
    assert_eq!(unknown["isError"], true);
    assert_eq!(
        text_of(&unknown),
        "warnings refused:\nthere is no run 7000 in the projects that you can read"
    );
}
