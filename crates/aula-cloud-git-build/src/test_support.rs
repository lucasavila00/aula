//! A server with a small project, npm's registry, the CDN files and a speech server, for the tests of this crate and of
//! `aula-cloud-bff`.

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use aula_contract::{
    MaxMemoryGigabytes, NarrationLanguage, SPEECH_COST, ServerVoices, SpeechRequest,
};
use axum::Router;
use axum::extract::State;
use axum::http::header::{CONTENT_TYPE, RETRY_AFTER};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, Uri};
use flate2::Compression;
use flate2::write::GzEncoder;
use serde_json::{Value, json};
use ssri::Integrity;
use tar::{Builder, Header};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::sync::watch;
use url::Url;

use crate::runner::{Commit, Event, Install, Report, Work, build, client};

/// The files of a server by their paths, and the requests that it got.
#[derive(Default)]
pub struct Shared {
    /// The files by their paths.
    pub files: Mutex<BTreeMap<String, Vec<u8>>>,
    /// The method, the path and the body of each request.
    pub requests: Mutex<Vec<String>>,
    /// The voices of the speech server. With none, it gives no list.
    pub voices: Mutex<Option<ServerVoices>>,
    /// The speech server does not speak the sentences that have this text, and gives this status. With no status, it
    /// gives no answer until this changes.
    pub unspoken: watch::Sender<Option<(&'static str, Option<StatusCode>)>>,
    /// While it is true, the speech server does not say the cost of a sentence.
    pub hides_cost: AtomicBool,
    /// While it is true, the registry gives no tarball: the requests wait.
    pub holds_tarballs: watch::Sender<bool>,
}

/// An install, its project and its servers.
pub struct Server {
    temp: TempDir,
    /// The install.
    pub install: Install,
    /// The URL of the speech server.
    pub speech: Url,
    /// What its servers give and got.
    pub shared: Arc<Shared>,
    /// The files of the commit.
    pub files: BTreeMap<String, String>,
}

/// The aula program of this checkout.
pub fn aula() -> PathBuf {
    let program = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/aula");
    program.canonicalize().expect("run `pnpm build:aula`")
}

/// The voices of the speech server: one.
pub fn voices() -> ServerVoices {
    let voice = json!({ "id": "acme/zoey", "name": "Zoey", "gender": "female", "locale": "en-US",
        "description": "A clear voice.", "version": "1", "provider": "Acme Voices",
        "dollarsPerMinute": 0.072 });
    serde_json::from_value(json!({ "voices": [voice] })).unwrap()
}

/// What the speech server takes for each sentence, also for one that it refuses.
pub const COST: &str = "0.0041";

/// The request for the speech of `text`, as `Shared` keeps it.
pub fn asked(text: &str) -> String {
    let body = SpeechRequest { voice: "acme/zoey".to_owned(), text: text.to_owned(), ipa: vec![] };
    format!("POST /speech {}", serde_json::to_string(&body).unwrap())
}

/// Puts `aula` in the folder `programs` of the programs, as an earlier build did.
pub fn keep_program(programs: &Path) {
    let kept = programs.join(format!("aula-{}", version()));
    fs::create_dir(&kept).unwrap();
    std::os::unix::fs::symlink(aula(), kept.join("aula")).unwrap();
}

/// The version of `aula`.
pub fn version() -> String {
    static VERSION: OnceLock<String> = OnceLock::new();
    let said = VERSION.get_or_init(|| {
        let ran = Command::new(aula()).arg("--version").output().unwrap();
        assert!(ran.status.success(), "{ran:?}");
        String::from_utf8(ran.stdout).unwrap().trim().to_owned()
    });
    said.clone()
}

/// The asset cache of this machine, with the voice files of the project of the tests in it.
pub fn assets() -> &'static Path {
    static ASSETS: OnceLock<PathBuf> = OnceLock::new();
    ASSETS.get_or_init(|| {
        let cache = env::var_os("AULA_CACHE")
            .map_or_else(|| env::home_dir().unwrap().join(".cache/aula/assets"), PathBuf::from);
        let folder = TempDir::new().unwrap();
        write(folder.path(), &project(None));
        by_hand(folder.path(), &["check"], &cache);
        cache
    })
}

/// Runs `aula <args>` in `folder`, as a person does.
pub fn by_hand(folder: &Path, args: &[&str], cache: &Path) {
    let mut aula = Command::new(aula());
    // Not the settings of the person who runs the tests.
    aula.env("AULA_CACHE", cache).env("XDG_CONFIG_HOME", "/nonexistent");
    let ran = aula.args(args).current_dir(folder).output().unwrap();
    assert!(ran.status.success(), "{ran:?}");
}

/// Writes `files` in `folder`.
pub fn write(folder: &Path, files: &BTreeMap<String, String>) {
    for (path, text) in files {
        let path = folder.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
}

const CHAPTER: &str = r#"import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "square",
  heading: say`A square`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`Vello draws a square.`,
    show`a square fades in``25%`((s) => { s.play(m.FadeIn(m.Square())); }),
  ],
});
"#;

/// The `aula.json` of a project with the videos `videos`.
pub fn aula_json(cloud: Option<&str>, videos: serde_json::Value) -> String {
    let playlists = json!([{ "id": "all", "title": "All", "videos": videos }]);
    json!({ "theme": "./theme.ts", "language": "en", "title": "All", "playlists": playlists, "cloud": cloud })
        .to_string()
}

/// A project of one video.
pub fn project(cloud: Option<&str>) -> BTreeMap<String, String> {
    let theme = r#"export default { narration: { narrator: "acme/zoey", prebuiltVoices: ["acme/zoey"] } };"#;
    [
        (
            "aula.json",
            aula_json(cloud, json!([video("one", "b25lLW9uZS1vbmUtb25lLQ", "chapter.ts")])),
        ),
        ("theme.ts", if cloud.is_some() { theme } else { "export default {};" }.to_owned()),
        (
            "thumbnail.ts",
            "import { AulaDrawing, m } from \"@beff/aula\";\nexport default AulaDrawing(() => m.Circle());"
                .to_owned(),
        ),
        ("video-theme.ts", video_theme("")),
        ("chapter.ts", CHAPTER.to_owned()),
    ]
    .into_iter()
    .map(|(path, text)| (path.to_owned(), text))
    .collect()
}

/// The video `id` of an `aula.json`, with the chapter `chapter`. Its theme is `video-theme.ts` ([`video_theme`]).
pub fn video(id: &str, link_id: &str, chapter: &str) -> serde_json::Value {
    json!({
        "localId": id, "linkId": link_id, "title": "The first video", "music": false,
        "theme": "video-theme.ts", "thumbnail": "thumbnail.ts", "chapters": [chapter],
    })
}

/// The module of the theme of the video, with the code `head` before it. Each step of a build runs it.
pub fn video_theme(head: &str) -> String {
    format!("import \"@beff/aula\";\n{head}\nexport default {{}};\n")
}

/// A `.tar.gz` file with `files`. A path can be a wrong one.
pub fn tarball(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut tar = Builder::new(GzEncoder::new(Vec::new(), Compression::none()));
    for (path, bytes) in files {
        let mut header = Header::new_gnu();
        header.as_gnu_mut().unwrap().name[..path.len()].copy_from_slice(path.as_bytes());
        header.set_size(bytes.len() as u64);
        header.set_mode(0o755);
        header.set_cksum();
        tar.append(&header, Cursor::new(bytes)).unwrap();
    }
    tar.into_inner().unwrap().finish().unwrap()
}

impl Server {
    /// A server with a project that builds, and with the program of its version.
    pub async fn start() -> Self {
        tokio::task::spawn_blocking(assets).await.unwrap();
        let shared = Arc::new(Shared { voices: Mutex::new(Some(voices())), ..Shared::default() });
        let app = serve(Arc::clone(&shared)).await;
        let temp = TempDir::new().unwrap();
        let programs = temp.path().join("programs");
        fs::create_dir(&programs).unwrap();
        let url = |path: &str| format!("{app}{path}").parse().unwrap();
        let install = Install {
            http: client().build().unwrap(),
            registry: url("/registry/"),
            programs,
            app: url("/"),
            cache: temp.path().join("cache"),
            language: NarrationLanguage::En,
            max_memory: MaxMemoryGigabytes::try_from(4.0).unwrap(),
            speech_requests_at_once: 8.try_into().unwrap(),
        };
        let mut server =
            Self { temp, install, speech: url("/"), shared, files: project(Some(&app)) };
        let program = json!({ "version": version() });
        server.package("@beff/aula-cli", &program);
        server
    }

    /// Puts the program in the folder of the programs, as an earlier build did.
    pub fn keep_program(&self) {
        keep_program(&self.install.programs);
    }

    /// Gives the program of `version` to the registry, in its package. `wrong` changes the archive after its
    /// integrity.
    pub fn publish_program(&self, version: &str, program: &[u8], wrong: bool) {
        let name = "@beff/aula-cli-linux-x64";
        let path = format!("{name}/-/aula-cli-linux-x64-{version}.tgz");
        let mut files = vec![("package/aula".to_owned(), program.to_owned())];
        for file in fs::read_dir(aula().with_file_name("typescript")).unwrap() {
            let path = file.unwrap().path();
            let name = path.file_name().unwrap().to_str().unwrap();
            files.push((format!("package/typescript/{name}"), fs::read(&path).unwrap()));
        }
        let files: Vec<(&str, &[u8])> =
            files.iter().map(|(path, bytes)| (&**path, &**bytes)).collect();
        let mut archive = tarball(&files);
        let dist = json!({
            "tarball": format!("https://registry.npmjs.org/{path}"),
            "integrity": Integrity::from(&archive).to_string(),
        });
        if wrong {
            archive.push(0);
        }
        let about = json!({ "name": name, "version": version, "dist": dist }).to_string();
        let mut files = self.shared.files.lock().unwrap();
        files.insert(format!("/registry/{name}/{version}"), about.into_bytes());
        files.insert(format!("/registry/{path}"), archive);
    }

    /// Makes `name` the one package of the project, with `package` as its package.json.
    pub fn package(&mut self, name: &str, package: &Value) {
        let archive = tarball(&[("package/package.json", package.to_string().as_bytes())]);
        self.lock(&[name], &archive, |_| ());
    }

    /// Makes `names` the packages of the project, each one with the tarball `archive`. `change` changes their entries in
    /// package-lock.json.
    pub fn lock(&mut self, names: &[&str], archive: &[u8], change: impl Fn(&mut Value)) {
        let dependencies: BTreeMap<_, _> = names.iter().map(|name| (*name, "1.0.0")).collect();
        let dependencies = json!({ "dependencies": dependencies });
        let mut packages = BTreeMap::from([(String::new(), dependencies.clone())]);
        for name in names {
            let path = format!("{name}/-/package-1.0.0.tgz");
            let mut entry = json!({
                "version": "1.0.0",
                "resolved": format!("https://registry.npmjs.org/{path}"),
                "integrity": Integrity::from(archive).to_string(),
            });
            change(&mut entry);
            self.shared.files.lock().unwrap().insert(format!("/registry/{path}"), archive.to_vec());
            packages.insert(format!("node_modules/{name}"), entry);
        }
        let lock = json!({ "lockfileVersion": 3, "packages": packages });
        self.files.insert("package.json".to_owned(), dependencies.to_string());
        self.files.insert("package-lock.json".to_owned(), lock.to_string());
    }

    /// The place of `path` in the temporary folder of the server.
    pub fn at(&self, path: &str) -> PathBuf {
        self.temp.path().join(path)
    }

    /// Commits `files` in a new repository, after `more` changed its folder: its git folder and the commit.
    pub fn commit(&self, more: impl Fn(&Path)) -> (PathBuf, String) {
        let folder = self.at("source");
        write(&folder, &self.files);
        more(&folder);
        let git = |args: &[&str]| {
            let person = ["-c", "user.name=Ana", "-c", "user.email=ana@acme.com"];
            let ran = Command::new("git").args(person).args(args).current_dir(&folder).output();
            let ran = ran.unwrap();
            assert!(ran.status.success(), "{ran:?}");
            String::from_utf8(ran.stdout).unwrap().trim().to_owned()
        };
        git(&["init", "--quiet"]);
        git(&["add", "--all", "--force"]);
        git(&["commit", "--quiet", "--message", "One"]);
        (folder.join(".git"), git(&["rev-parse", "HEAD"]))
    }

    /// Builds the commit `id` in the work folder `work`.
    pub async fn build(&self, commit: &(PathBuf, String), work: &str) -> Report {
        self.build_with(commit, work, |_| ()).await
    }

    /// Builds the commit `id` in the work folder `work`. `happens` gets its steps and its lines.
    pub async fn build_with(
        &self,
        (repository, id): &(PathBuf, String),
        work: &str,
        happens: impl FnMut(Event<'_>) + Send,
    ) -> Report {
        let work = tempfile::Builder::new().prefix(work).rand_bytes(0).tempdir_in(&self.temp);
        let work = Work::new(work.unwrap()).unwrap();
        let mut git = Command::new("git");
        git.arg("--git-dir").arg(repository);
        let speech = Some(self.speech.clone());
        let commit = Commit { git, id, subject: "a commit", speech };
        build(&self.install, commit, &work, happens).await
    }

    /// The packages that the builds asked of the registry since the last call, in the order of their names.
    pub fn asked_packages(&self) -> Vec<String> {
        let mut requests = self.shared.requests.lock().unwrap();
        let mut packages: Vec<_> = requests
            .extract_if(.., |request| request.contains("/registry/"))
            .map(|request| {
                let path = request.strip_prefix("GET /registry/").unwrap();
                path.split("/-/").next().unwrap().to_owned()
            })
            .collect();
        packages.sort();
        packages
    }

    /// The requests for a sentence, in the order of their texts.
    pub fn spoken(&self) -> Vec<String> {
        let requests = self.shared.requests.lock().unwrap();
        let mut spoken: Vec<_> =
            requests.iter().filter(|request| request.contains("/speech")).cloned().collect();
        spoken.sort();
        spoken
    }

    /// The errors of the build of `files`.
    pub async fn errors(&self) -> String {
        let report = self.build(&self.commit(|_| ()), "work").await;
        report.result.expect_err("the build fails").to_string()
    }
}

/// The processes that run in the folder `folder`, or in one of its folders.
pub fn processes(folder: &Path) -> Vec<String> {
    let all = fs::read_dir("/proc").unwrap().map(|entry| entry.unwrap());
    let inside = all.filter(|process| {
        let current = fs::read_link(process.path().join("cwd"));
        current.is_ok_and(|current| current.starts_with(folder))
    });
    inside.map(|process| process.file_name().into_string().unwrap()).collect()
}

/// The most time of a wait for a row, a file, a request or a process.
pub const SOON: Duration = Duration::from_secs(5);
/// The most time of a wait for a real build, or for one of its steps.
pub const BUILT: Duration = Duration::from_secs(10);

/// Waits for `done`, for `time` at most. `what` is what it waits for.
pub async fn until(time: Duration, what: &str, done: impl AsyncFn() -> bool) {
    let start = Instant::now();
    while !done().await {
        assert!(start.elapsed() < time, "after {time:?}, this did not come: {what}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Starts a server of `shared`: its origin.
pub async fn serve(shared: Arc<Shared>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let router = Router::new().fallback(answer).with_state(shared);
    tokio::spawn(async move { axum::serve(listener, router).await });
    origin
}

async fn answer(
    State(shared): State<Arc<Shared>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: String,
) -> (StatusCode, HeaderMap, Vec<u8>) {
    let has_cost = uri.path() == "/speech" && !shared.hides_cost.load(Ordering::Relaxed);
    let (status, body) = found(&shared, method, uri, &headers, body).await;
    let busy = status == StatusCode::TOO_MANY_REQUESTS;
    let later = busy.then(|| (RETRY_AFTER, HeaderValue::from_static("1")));
    let cost =
        has_cost.then(|| (HeaderName::from_static(SPEECH_COST), HeaderValue::from_static(COST)));
    (status, HeaderMap::from_iter(later.into_iter().chain(cost)), body)
}

async fn found(
    shared: &Shared,
    method: Method,
    uri: Uri,
    headers: &HeaderMap,
    body: String,
) -> (StatusCode, Vec<u8>) {
    shared.requests.lock().unwrap().push(format!("{method} {uri} {body}").trim().to_owned());
    if uri.path() == "/voices" {
        return match &*shared.voices.lock().unwrap() {
            Some(voices) => (StatusCode::OK, serde_json::to_vec(voices).unwrap()),
            None => (StatusCode::SERVICE_UNAVAILABLE, b"closed for today".to_vec()),
        };
    }
    if uri.path() == "/speech" {
        // As a server that a web page cannot use.
        if headers.get(CONTENT_TYPE).is_none_or(|kind| kind != "application/json") {
            return (StatusCode::UNSUPPORTED_MEDIA_TYPE, Vec::new());
        }
        let SpeechRequest { text: body, .. } = serde_json::from_str(&body).unwrap();
        let mut unspoken = shared.unspoken.subscribe();
        let held = |now: &Option<(&str, Option<StatusCode>)>| {
            now.is_some_and(|(text, status)| status.is_none() && body.contains(text))
        };
        let now = unspoken.wait_for(|now| !held(now)).await.unwrap();
        return match *now {
            Some((text, Some(status))) if body.contains(text) => {
                (status, b"closed for today".to_vec())
            }
            _ => (StatusCode::OK, tone(&body)),
        };
    }
    if uri.path().ends_with(".tgz") {
        shared.holds_tarballs.subscribe().wait_for(|holds| !holds).await.unwrap();
    }
    let kept = shared.files.lock().unwrap().get(uri.path()).cloned();
    match kept.or_else(|| cdn_file(uri.path())) {
        Some(bytes) => (StatusCode::OK, bytes),
        None => (StatusCode::NOT_FOUND, Vec::new()),
    }
}

/// The CDN file at the path `path`, from the asset cache: `cdn/<sha256>/<name>`. Its name has a hash of its bytes.
fn cdn_file(path: &str) -> Option<Vec<u8>> {
    let (_, name) = path.strip_prefix("/aula-cdn/")?.rsplit_once('/')?;
    let mut folders = fs::read_dir(assets().join("cdn")).unwrap();
    folders.find_map(|folder| fs::read(folder.unwrap().path().join(name)).ok())
}

/// A tone of 220 Hz as a WAV file, 60 ms for each character of `text`. It rises and falls with each one.
fn tone(text: &str) -> Vec<u8> {
    use std::f64::consts::TAU;
    const RATE: u32 = 24_000;
    const LETTER: u32 = RATE * 60 / 1000;
    let samples = LETTER * u32::try_from(text.len()).unwrap();
    let mut wav = Vec::new();
    wav.extend(b"RIFF");
    wav.extend((36 + samples * 2).to_le_bytes());
    wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    wav.extend(RATE.to_le_bytes());
    wav.extend((RATE * 2).to_le_bytes());
    wav.extend(b"\x02\0\x10\0data");
    wav.extend((samples * 2).to_le_bytes());
    for sample in 0..samples {
        let at = f64::from(sample);
        let loud = 0.5 - 0.5 * (TAU * at / f64::from(LETTER)).cos();
        let value = 8000.0 * loud * (TAU * 220.0 * at / f64::from(RATE)).sin();
        #[expect(clippy::cast_possible_truncation, reason = "the value is at most 8000")]
        wav.extend((value as i16).to_le_bytes());
    }
    wav
}
