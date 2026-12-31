//! The contract `docs/contracts/git.md`, with the real git client over HTTP.
//!
//! This program is the server and also its `pre-receive` hook, as the server of aula-cloud is.

use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Read as _, Write as _};
use std::net::TcpStream;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::sync::{Arc, Barrier, Condvar, Mutex};
use std::thread;
use std::time::Duration;

use aula_cloud_git::{FileLimit, GitHttp, Head, Host, Person, Publish, Push, Repositories};
use aula_cloud_rules::git::{CodeEntryKind, CommitId, FileDiff, FileStatus, RepositoryId, Version};
use axum::extract::Request;
use axum::{Router, routing};
use libtest_mimic::{Arguments, Trial};
use tempfile::TempDir;
use tokio::runtime::Runtime;
use url::Url;

const ANA: &str = "ana@acme.com";
const BOB: &str = "bob@acme.com";
const MAIN: &str = "refs/heads/main";
/// The header of this server with the email of the person who asks. It is also their id.
const PERSON: &str = "person";

fn main() -> ExitCode {
    if let Some(code) = aula_cloud_git::pre_receive() {
        return code;
    }
    let tests: &[(&str, fn())] = &[
        ("clone_fetch_and_push", clone_fetch_and_push),
        ("git_shows_the_lines_of_the_host", git_shows_the_lines_of_the_host),
        ("a_large_push", a_large_push),
        ("a_push_to_main_is_refused", a_push_to_main_is_refused),
        ("only_one_branch_moves", only_one_branch_moves),
        ("a_draft_only_grows", a_draft_only_grows),
        ("the_committer_is_the_person", the_committer_is_the_person),
        ("a_file_has_a_size_limit", a_file_has_a_size_limit),
        ("a_draft_is_a_commit", a_draft_is_a_commit),
        ("bad_urls", bad_urls),
        ("a_push_with_no_side_band", a_push_with_no_side_band),
        ("the_client_goes_away", the_client_goes_away),
        ("two_pushes_at_the_same_time", two_pushes_at_the_same_time),
        ("a_commit_has_one_draft", a_commit_has_one_draft),
        ("a_published_draft_takes_no_more_commits", a_published_draft_takes_no_more_commits),
        ("a_new_draft_when_a_rebase_is_wrong", a_new_draft_when_a_rebase_is_wrong),
        ("publish_makes_versions", publish_makes_versions),
        ("publish_refusals", publish_refusals),
        ("publish_of_a_draft_with_no_change", publish_of_a_draft_with_no_change),
        ("publish_of_texts_with_odd_spaces", publish_of_texts_with_odd_spaces),
        ("publish_after_a_merge_by_hand", publish_after_a_merge_by_hand),
        ("a_new_version_in_a_draft", a_new_version_in_a_draft),
        ("a_new_version_and_a_push_at_the_same_time", a_new_version_and_a_push_at_the_same_time),
        ("a_draft_from_a_published_draft", a_draft_from_a_published_draft),
        ("a_draft_from_the_draft_of_version_1", a_draft_from_the_draft_of_version_1),
        ("a_version_with_one_parent", a_version_with_one_parent),
        ("two_publishes_at_the_same_time", two_publishes_at_the_same_time),
        ("close_archives_a_draft", close_archives_a_draft),
        ("the_pages_read_a_repository", the_pages_read_a_repository),
        ("a_commit_of_main_with_a_wrong_message", a_commit_of_main_with_a_wrong_message),
    ];
    let trials = tests
        .iter()
        .map(|&(name, test)| {
            Trial::test(name, move || {
                test();
                Ok(())
            })
        })
        .collect();
    libtest_mimic::run(&Arguments::from_args(), trials).exit_code()
}

/// What the server asked and told.
#[derive(Default)]
struct Pushes {
    /// The number of pushes that started.
    started: Mutex<usize>,
    starts: Condvar,
    /// The pushes that moved a draft.
    all: Mutex<Vec<Push>>,
    added: Condvar,
}

struct Drafts(Arc<Pushes>);

impl Host for Drafts {
    /// The name of a draft is its branch in capital letters.
    async fn heads(&self, repository: &RepositoryId) -> io::Result<Vec<Head>> {
        *self.0.started.lock().unwrap() += 1;
        self.0.starts.notify_all();
        let pushes = self.0.all.lock().unwrap();
        let of = pushes.iter().filter(|push| push.repository == *repository);
        let head = |push: &Push| {
            let (draft, name) = (push.draft.clone(), push.draft.to_uppercase());
            Head { commit: push.commit.clone(), draft, name }
        };
        Ok(of.map(head).collect())
    }

    async fn pushed(&self, push: Push) -> Vec<String> {
        let told = vec![format!("Got {}.", push.commit), "  The next line".to_owned()];
        self.0.all.lock().unwrap().push(push);
        self.0.added.notify_all();
        told
    }

    fn file_limit(&self) -> FileLimit {
        FileLimit { megabytes: 45.try_into().unwrap(), place: "Ask Ana for more.".to_owned() }
    }
}

/// A server with the repository `finance`, and a folder for the clones.
struct Site {
    temp: TempDir,
    app: String,
    repositories: Repositories,
    pushes: Arc<Pushes>,
    _runtime: Runtime,
}

fn finance() -> RepositoryId {
    RepositoryId::parse("finance").unwrap()
}

impl Site {
    fn new() -> Self {
        let temp = TempDir::new().unwrap();
        let folder = temp.path().join("repositories");
        fs::create_dir(&folder).unwrap();
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .unwrap();
        let listener = runtime.block_on(tokio::net::TcpListener::bind("127.0.0.1:0")).unwrap();
        let app = format!("http://{}", listener.local_addr().unwrap());
        let repositories = Repositories::open(&folder, Url::parse(&app).unwrap()).unwrap();
        repositories.create(&finance()).unwrap();
        let pushes = Arc::default();
        let git = GitHttp::new(repositories.clone(), Drafts(Arc::clone(&pushes))).unwrap();
        let git = Arc::new(git);
        let answer = async move |request: Request| {
            let email = request.headers()[PERSON].to_str().unwrap().to_owned();
            git.answer(Person { id: email.clone(), email }, request).await
        };
        let router = Router::new().route("/git/{*path}", routing::any(answer));
        runtime.spawn(async move { axum::serve(listener, router).await });
        Self { temp, app, repositories, pushes, _runtime: runtime }
    }

    fn bare(&self) -> PathBuf {
        self.temp.path().join("repositories/finance.git")
    }

    /// A clone of `finance` of a person, as the frontend server sends its requests.
    fn clone(&self, folder: &str, person: &str) -> Checkout {
        let clone = Checkout(self.temp.path().join(folder));
        let key = format!("http.{}/git/.extraHeader", self.app);
        let output = git(self.temp.path())
            .args(["clone", "-q"])
            .args(
                headers(person)
                    .iter()
                    .flat_map(|header| ["-c".to_owned(), format!("{key}={header}")]),
            )
            .args(["-c", &format!("user.name={person}")])
            // `git fsck` of a clone fails when the maintenance packs its objects at the same time.
            .args(["-c", "maintenance.auto=false"])
            .args(["-c", &format!("user.email={person}@acme.com")])
            .arg(format!("{}/git/finance.git", self.app))
            .arg(&clone.0)
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
        clone
    }

    /// The commit of a ref on the server.
    fn at(&self, reference: &str) -> Option<String> {
        let (ok, output) = run(git(&self.bare()).args(["rev-parse", "--verify", "-q", reference]));
        ok.then(|| output.trim().to_owned())
    }

    /// Each ref and each object of the repository on the server, and each folder where git keeps the
    /// objects of a push apart. The maintenance that git starts after a push packs the objects and has
    /// its own files at any time: they are not here.
    fn state(&self) -> (String, BTreeSet<String>) {
        let server = Checkout(self.bare());
        let refs = server.git(&["for-each-ref"]);
        let objects =
            server.git(&["cat-file", "--batch-all-objects", "--batch-check=%(objectname)"]);
        let apart = fs::read_dir(self.bare().join("objects"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.starts_with("tmp_objdir-"));
        (refs, objects.lines().map(str::to_owned).chain(apart).collect())
    }

    /// Runs a push that must fail with `message`, and checks that nothing stays on the server.
    fn refused(&self, clone: &Checkout, args: &[&str], message: &str) {
        let before = self.state();
        let events = self.pushes.all.lock().unwrap().len();
        let (ok, output) = clone.try_git(&[&["push", "origin"], args].concat());
        assert!(!ok, "git push {args:?} passed");
        assert!(output.contains(message), "{output}\ndoes not have\n{message}");
        assert_eq!(self.state(), before, "git push {args:?} left something");
        assert_eq!(self.pushes.all.lock().unwrap().len(), events);
        assert_eq!(told(&output), [""; 0], "{output}");
    }

    /// Publishes a draft, and gives the newest version.
    fn publish(&self, draft: &str, commit: &str) -> Result<Version, String> {
        self.repositories
            .publish(
                &finance(),
                &Publish {
                    draft,
                    commit: &id(commit),
                    title: "Two\ncolumns",
                    published_by: ANA,
                    aula: "0.48.0",
                },
            )
            .map(|()| self.versions().remove(0))
            .map_err(|error| error.to_string())
    }

    /// Closes a draft, and gives the time of the close.
    fn close(&self, draft: &str, commit: &str) -> Result<i64, String> {
        let commit = id(commit);
        let closed = self.repositories.close(&finance(), draft, &commit);
        closed.map_err(|error| error.to_string())?;
        let repository = self.repositories.read(&finance()).unwrap().unwrap();
        Ok(repository.refs().unwrap().closed(draft, &commit).unwrap())
    }

    /// The versions, newest first.
    fn versions(&self) -> Vec<Version> {
        let repository = self.repositories.read(&finance()).unwrap().unwrap();
        repository.versions().unwrap()
    }

    /// Merges the newest version into the draft `draft` at its head `head`.
    fn add_version(&self, draft: &str, head: &str) -> bool {
        let head = id(head);
        let repository = self.repositories.read(&finance()).unwrap().unwrap();
        let newest = repository.version_to_add(&head).unwrap().unwrap();
        let merged = self.repositories.merged(&finance(), &head, &newest).unwrap();
        merged.is_some_and(|merged| {
            let tree = &merged.tree;
            self.repositories.add_version(&finance(), draft, &head, &newest, tree).unwrap()
        })
    }

    /// The archive refs of a draft that start with `kind`.
    fn archives(&self, draft: &str, kind: &str) -> Vec<String> {
        let start = format!("refs/archive/{draft}/{kind}-");
        let (_, refs) = run(git(&self.bare()).args(["for-each-ref", "--format=%(refname)"]));
        refs.lines().filter(|name| name.starts_with(&start)).map(str::to_owned).collect()
    }
}

fn id(commit: &str) -> CommitId {
    CommitId::parse(commit).unwrap()
}

/// The header that says who asks.
fn headers(person: &str) -> [String; 1] {
    [format!("{PERSON}: {person}@acme.com")]
}

/// Git with no configuration of the machine.
fn git(folder: &Path) -> Command {
    let mut command = Command::new("/usr/bin/git");
    command
        .current_dir(folder)
        .env_clear()
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_TERMINAL_PROMPT", "0");
    command
}

/// Whether the command passed, and all of its output.
fn run(command: &mut Command) -> (bool, String) {
    let output = command.output().unwrap();
    let text = [output.stdout, output.stderr].concat();
    (output.status.success(), String::from_utf8_lossy(&text).into_owned())
}

/// The lines of the server in the output of git: it pads each one with spaces.
fn told(output: &str) -> Vec<&str> {
    output.lines().filter_map(|line| line.strip_prefix("remote: ")).map(str::trim_end).collect()
}

struct Checkout(PathBuf);

impl Checkout {
    fn try_git(&self, args: &[&str]) -> (bool, String) {
        run(git(&self.0).args(args))
    }

    /// A git command that must pass: its output.
    fn git(&self, args: &[&str]) -> String {
        let (ok, output) = self.try_git(args);
        assert!(ok, "git {args:?}\n{output}");
        output.trim().to_owned()
    }

    /// Commits a new text in `file`, and gives the commit.
    fn commit(&self, file: &str, message: &str) -> String {
        fs::write(self.0.join(file), message).unwrap();
        self.git(&["add", "."]);
        self.git(&["commit", "-q", "-m", message]);
        self.git(&["rev-parse", "HEAD"])
    }

    /// A new draft from `start` with one commit, pushed.
    fn draft(&self, name: &str, start: &[&str]) -> String {
        self.git(&[&["switch", "-q", "-c", name], start].concat());
        let commit = self.commit(&format!("{}.txt", name.replace('/', "-")), name);
        self.git(&["push", "-q", "origin", name]);
        commit
    }
}

fn clone_fetch_and_push() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let first = ana.draft("ana/columns", &[]);
    let second = ana.commit("more.txt", "more");
    ana.git(&["push", "-q", "origin", "ana/columns"]);
    assert_eq!(site.at("refs/heads/ana/columns"), Some(second.clone()));
    let moved = |commit: &str| Push {
        repository: finance(),
        draft: "ana/columns".to_owned(),
        commit: id(commit),
        by: ANA.to_owned(),
    };
    assert_eq!(*site.pushes.all.lock().unwrap(), [moved(&first), moved(&second)]);
    // A push with nothing new moves nothing.
    ana.git(&["push", "-q", "origin", "ana/columns"]);
    assert_eq!(site.pushes.all.lock().unwrap().len(), 2);

    let bob = site.clone("bob", "bob");
    bob.git(&["switch", "-q", "ana/columns"]);
    assert_eq!(bob.git(&["rev-parse", "HEAD"]), second);
    let third = ana.commit("third.txt", "third");
    ana.git(&["push", "-q", "origin", "ana/columns"]);
    // A fetch with each version of the protocol.
    for version in ["0", "1", "2"] {
        let protocol = format!("protocol.version={version}");
        bob.git(&["-c", &protocol, "fetch", "-q", "origin"]);
        assert_eq!(bob.git(&["rev-parse", "origin/ana/columns"]), third);
        bob.git(&["update-ref", "refs/remotes/origin/ana/columns", &second]);
    }
    // The commits of another person that the repository has are not new.
    bob.git(&["fetch", "-q", "origin"]);
    let onward = bob.draft("bob/columns", &["origin/ana/columns"]);
    assert_eq!(site.at("refs/heads/bob/columns"), Some(onward));
    assert_eq!(site.pushes.all.lock().unwrap().last().unwrap().repository, finance());
    // A fetch of many commits has a gzip body.
    for number in 0..40 {
        let commit = bob.commit("many.txt", &format!("many {number}"));
        bob.git(&["push", "-q", "origin", "HEAD:refs/heads/many"]);
        let copy = format!("refs/heads/many-{number}");
        Checkout(site.bare()).git(&["update-ref", &copy, &commit]);
    }
    let (ok, trace) = run(git(&ana.0).args(["fetch", "-q", "origin"]).env("GIT_CURL_VERBOSE", "1"));
    assert!(ok && trace.contains("Content-Encoding: gzip"), "{trace}");
    assert_eq!(ana.git(&["rev-parse", "origin/many-39"]), bob.git(&["rev-parse", "HEAD"]));
    bob.git(&["fsck", "--strict"]);
}

fn git_shows_the_lines_of_the_host() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.git(&["switch", "-q", "-c", "ana/columns"]);
    // A new branch, then a second push to it.
    for message in ["one", "two"] {
        let commit = ana.commit("text.txt", message);
        let output = ana.git(&["push", "origin", "ana/columns"]);
        assert_eq!(told(&output), [&format!("Got {commit}."), "  The next line"], "{output}");
    }
    // A push with nothing new.
    let output = ana.git(&["push", "origin", "ana/columns"]);
    assert_eq!(told(&output), [""; 0], "{output}");
}

fn a_large_push() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.git(&["switch", "-q", "-c", "recording"]);
    // Bytes that do not compress: more than the 1 MB that git sends with a length, so this push
    // comes in chunks.
    let mut random = fs::File::open("/dev/urandom").unwrap().take(40_000_000);
    let file = ana.0.join("recording.bin");
    std::io::copy(&mut random, &mut fs::File::create(&file).unwrap()).unwrap();
    let commit = ana.commit("text.txt", "a recording");
    let (ok, output) = ana.try_git(&["push", "origin", "recording"]);
    assert!(ok, "{output}");
    assert_eq!(site.at("refs/heads/recording"), Some(commit));
    let bob = site.clone("bob", "bob");
    bob.git(&["switch", "-q", "recording"]);
    assert!(fs::read(&file).unwrap() == fs::read(bob.0.join("recording.bin")).unwrap());
    // The same size again, refused: git deletes the objects.
    ana.git(&["config", "user.email", BOB]);
    let mut random = fs::File::open("/dev/urandom").unwrap().take(40_000_000);
    std::io::copy(&mut random, &mut fs::File::create(&file).unwrap()).unwrap();
    ana.commit("text.txt", "another recording");
    site.refused(&ana, &["recording"], "has the committer bob@acme.com");
}

const PROTECTED: &str =
    "(main is protected: push a draft, and a person publishes it in the web app)";

fn a_push_to_main_is_refused() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    let to_main = format!("! [remote rejected] HEAD -> main {PROTECTED}");
    // Before the first publish and after it.
    site.refused(&ana, &["HEAD:main"], &to_main);
    site.refused(&ana, &["HEAD:refs/heads/main/x"], PROTECTED);
    site.publish("base", &base).unwrap();
    ana.commit("rates.txt", "rates");
    site.refused(&ana, &["--force", "HEAD:main"], &to_main);
    let deleted = format!("! [remote rejected] main {PROTECTED}");
    site.refused(&ana, &[":main"], &deleted);
}

fn only_one_branch_moves() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.draft("base", &[]);
    ana.git(&["switch", "-q", "-c", "one"]);
    ana.commit("one.txt", "one");
    ana.git(&["switch", "-q", "-c", "two"]);
    ana.commit("two.txt", "two");
    let one_draft = "(push one draft at a time: git push origin <draft>)";
    site.refused(&ana, &["one", "two"], one_draft);
    site.refused(&ana, &["one", "HEAD:main"], one_draft);
    let a_branch = "(push a draft: a ref of refs/heads/)";
    site.refused(&ana, &["HEAD:refs/tags/v1"], a_branch);
    site.refused(&ana, &["HEAD:refs/archive/base/published-1"], a_branch);
    site.refused(
        &ana,
        &[":base"],
        "! [remote rejected] base (a draft is never deleted: close it in the app)",
    );
}

fn a_draft_only_grows() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let head = ana.draft("rates", &[]);
    let taken = "rates (the draft rates has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example rates-2)";
    ana.git(&["commit", "-q", "--amend", "-m", "rewritten"]);
    let forced = format!("! [remote rejected] rates -> {taken}");
    site.refused(&ana, &["--force", "rates"], &forced);
    // Another history on a name that is taken.
    ana.git(&["switch", "-q", "--orphan", "other"]);
    ana.commit("other.txt", "another draft");
    let other = format!("! [remote rejected] HEAD -> {taken}");
    site.refused(&ana, &["--force", "HEAD:refs/heads/rates"], &other);
    // Git cannot have a branch and a branch below it.
    let both = "(git cannot have the draft rates/x and the draft rates: push to a new name, for example rates-x)";
    site.refused(&ana, &["HEAD:refs/heads/rates/x"], both);
    // After a merge the push has the head of the draft, as a second parent.
    ana.git(&["merge", "-q", "--allow-unrelated-histories", "--no-edit", &head]);
    ana.git(&["push", "-q", "origin", "HEAD:refs/heads/rates"]);
    assert_eq!(site.at("refs/heads/rates"), Some(ana.git(&["rev-parse", "HEAD"])));
}

fn the_committer_is_the_person() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.draft("base", &[]);
    ana.git(&["switch", "-q", "-c", "mail"]);
    ana.git(&["config", "user.email", BOB]);
    let wrong = ana.commit("bob.txt", "committed by bob");
    ana.git(&["config", "user.email", ANA]);
    // The wrong commit is not the head of the push.
    ana.commit("ana.txt", "committed by ana");
    let message = format!(
        "commit {} has the committer {BOB}, but this token is for {ANA}.\nRun: git config user.email {ANA}, then amend the commit and push again.",
        &wrong[..7]
    );
    site.refused(&ana, &["mail"], &message);
    // The author is not checked.
    ana.git(&["reset", "-q", "--hard", &wrong]);
    let author = format!("Bob <{BOB}>");
    ana.git(&["commit", "-q", "--amend", "--no-edit", "--author", &author]);
    ana.git(&["push", "-q", "origin", "mail"]);
}

fn a_file_has_a_size_limit() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let file = "mídia/vídeo de abertura.mp4";
    let commit = |size: u64| {
        fs::create_dir_all(ana.0.join("mídia")).unwrap();
        fs::File::create(ana.0.join(file)).unwrap().set_len(size).unwrap();
        ana.git(&["add", "."]);
        ana.git(&["commit", "-q", "-m", "a video"]);
    };
    let message = format!(
        "`{file}` has more than 45 MB: make it smaller, and take it out of each commit of this push. Ask Ana for more."
    );
    ana.git(&["switch", "-q", "-c", "large"]);
    commit(45_000_001);
    site.refused(&ana, &["large"], &message);
    // The history still has a file that a later commit deletes.
    ana.git(&["rm", "-q", file]);
    ana.git(&["commit", "-q", "-m", "no video"]);
    site.refused(&ana, &["large"], &message);

    ana.git(&["switch", "-q", "--orphan", "small"]);
    commit(45_000_000);
    ana.git(&["push", "-q", "origin", "small"]);
}

fn a_draft_is_a_commit() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.draft("base", &[]);
    fs::write(ana.0.join("blob.txt"), "only a file").unwrap();
    let blob = ana.git(&["hash-object", "-w", "blob.txt"]);
    ana.git(&["tag", "-a", "-m", "a tag", "v1"]);
    let tag = ana.git(&["rev-parse", "v1"]);
    // The git client refuses to send them to a branch, so this test sends the request.
    for object in [blob, tag] {
        let before = site.state();
        let pack = Command::new("sh")
            .current_dir(&ana.0)
            .arg("-c")
            .arg(format!("echo {object} | /usr/bin/git pack-objects --stdout -q"))
            .output()
            .unwrap()
            .stdout;
        let answer = raw_push(&site, &object, "report-status", &pack);
        let reason = format!("ng refs/heads/raw commit {} of this push", &object[..7]);
        assert!(answer.contains(&reason), "{answer}");
        assert_eq!(site.state(), before);
    }
}

const RECEIVE_PACK: &str = "/git/finance.git/git-receive-pack";

/// The answer to a push of a new draft `raw` at `object`.
fn raw_push(site: &Site, object: &str, features: &str, pack: &[u8]) -> String {
    let body = push_body(object, features, pack);
    request(site, "POST", RECEIVE_PACK, &headers("ana"), &body)
}

/// The body of a push of a new draft `raw` at `object`.
fn push_body(object: &str, features: &str, pack: &[u8]) -> Vec<u8> {
    let zero = "0".repeat(40);
    let command = format!("{zero} {object} refs/heads/raw\0{features}");
    let mut body = format!("{:04x}{command}0000", command.len() + 4).into_bytes();
    body.extend_from_slice(pack);
    body
}

/// The whole answer to an HTTP request, as text.
fn request(site: &Site, method: &str, path: &str, headers: &[String], body: &[u8]) -> String {
    let mut answer = Vec::new();
    send(site, method, path, headers, body).read_to_end(&mut answer).unwrap();
    String::from_utf8_lossy(&answer).into_owned()
}

/// Sends a whole HTTP request, and gives the connection with its answer.
fn send(site: &Site, method: &str, path: &str, headers: &[String], body: &[u8]) -> TcpStream {
    let host = site.app.strip_prefix("http://").unwrap();
    let mut stream = TcpStream::connect(host).unwrap();
    let mut head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\nContent-Length: {}\r\n",
        body.len()
    );
    for header in headers {
        head.push_str(header);
        head.push_str("\r\n");
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).unwrap();
    stream.write_all(body).unwrap();
    stream
}

fn a_push_with_no_side_band() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.git(&["switch", "-q", "-c", "base"]);
    let commit = ana.commit("one.txt", "one");
    ana.commit("two.txt", "two");
    ana.git(&["push", "-q", "origin", "base"]);
    // A pack with no object: the repository has the commit.
    let empty = ana.0.join("empty.sh");
    fs::write(&empty, "/usr/bin/git pack-objects --stdout -q </dev/null").unwrap();
    let pack = Command::new("sh").current_dir(&ana.0).arg(&empty).output().unwrap().stdout;
    let answer = raw_push(&site, &commit, "report-status", &pack);
    assert!(answer.contains("unpack ok\n") && answer.contains("ok refs/heads/raw\n"), "{answer}");
    assert!(!answer.contains("Got "), "{answer}");
    assert_eq!(site.at("refs/heads/raw"), Some(commit));
    assert_eq!(site.pushes.all.lock().unwrap().len(), 2);
}

fn bad_urls() {
    let site = Site::new();
    let long = "a".repeat(64);
    for name in ["", ".", "..", "-x", "_x", "a.b", "a b", "a/b", "--upload-pack=x", "é", &long] {
        assert_eq!(RepositoryId::parse(name), None, "{name}");
    }
    assert!(RepositoryId::parse(&"a".repeat(63)).is_some());
    fs::create_dir(site.temp.path().join("outside.git")).unwrap();
    let get = |path: &str| request(&site, "GET", path, &headers("ana"), b"");
    let service = "info/refs?service=git-upload-pack";
    for path in [
        format!("/git/../outside.git/{service}"),
        format!("/git/%2e%2e%2foutside.git/{service}"),
        format!("/git/-x.git/{service}"),
        format!("/git/{long}.git/{service}"),
        format!("/git/finance/{service}"),
        "/git/finance.git/info/refs".to_owned(),
        "/git/finance.git/info/refs?service=git-upload-archive".to_owned(),
        "/git/finance.git/HEAD".to_owned(),
        "/git/finance.git/git-upload-pack".to_owned(),
    ] {
        let answer = get(&path);
        assert!(answer.starts_with("HTTP/1.1 404"), "{path}\n{answer}");
        assert!(answer.ends_with("not a git URL of aula-cloud"), "{path}\n{answer}");
    }
    let answer = get(&format!("/git/safety.git/{service}"));
    assert!(answer.starts_with("HTTP/1.1 500"), "{answer}");
    assert!(answer.ends_with("git failed"), "{answer}");
}

fn the_client_goes_away() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.git(&["switch", "-q", "-c", "raw"]);
    let commit = ana.commit("raw.txt", "raw");
    let pack = Command::new("sh")
        .current_dir(&ana.0)
        .args(["-c", "echo HEAD | /usr/bin/git pack-objects --revs --stdout -q"])
        .output()
        .unwrap()
        .stdout;
    let body = push_body(&commit, "report-status side-band-64k", &pack);
    let most = Duration::from_secs(5);
    let connection = send(&site, "POST", RECEIVE_PACK, &headers("ana"), &body);
    // A server that did not start the request can drop it with its connection. From here it runs.
    let started = site.pushes.started.lock().unwrap();
    let (started, _) =
        site.pushes.starts.wait_timeout_while(started, most, |started| *started == 0).unwrap();
    assert_eq!(*started, 1, "the server did not start the push");
    drop(started);
    // Nothing reads the answer.
    drop(connection);
    let pushes = site.pushes.all.lock().unwrap();
    let (pushes, _) =
        site.pushes.added.wait_timeout_while(pushes, most, |all| all.is_empty()).unwrap();
    assert_eq!(pushes.len(), 1, "the server told of no push");
    drop(pushes);
    assert_eq!(site.at("refs/heads/raw"), Some(commit.clone()));
    // After another push, the first one still has one event.
    let next = ana.draft("next", &[]);
    let pushes = site.pushes.all.lock().unwrap();
    let moved: Vec<&str> = pushes.iter().map(|push| push.commit.as_str()).collect();
    assert_eq!(moved, [&commit, &next]);
}

/// Runs the two at the same time.
fn together<T: Send>(one: impl FnOnce() -> T + Send, two: impl FnOnce() -> T + Send) -> [T; 2] {
    let barrier = Barrier::new(2);
    thread::scope(|scope| {
        let first = scope.spawn(|| {
            barrier.wait();
            one()
        });
        barrier.wait();
        let second = two();
        [first.join().unwrap(), second]
    })
}

fn two_pushes_at_the_same_time() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.draft("base", &[]);
    let bob = site.clone("bob", "bob");
    bob.git(&["switch", "-q", "base"]);
    for round in 0..8 {
        let clones = [&ana, &bob];
        let commits =
            clones.map(|clone| clone.commit("round.txt", &format!("{round} {:?}", clone.0)));
        let events = site.pushes.all.lock().unwrap().len();
        let pushed = together(
            || ana.try_git(&["push", "origin", "base"]),
            || bob.try_git(&["push", "origin", "base"]),
        );
        let winners: Vec<usize> = (0..2).filter(|&at| pushed[at].0).collect();
        let [winner] = winners[..] else {
            panic!("one push must win: {pushed:?}");
        };
        // The server refuses it, or the client does when it already sees the other push.
        let loser = &pushed[1 - winner].1;
        assert!(loser.contains("rejected]") && loser.contains(" base -> base ("), "{pushed:?}");
        assert_eq!(site.at("refs/heads/base"), Some(commits[winner].clone()));
        assert_eq!(site.pushes.all.lock().unwrap().len(), events + 1);
        for clone in clones {
            clone.git(&["fetch", "-q", "origin"]);
            clone.git(&["reset", "-q", "--hard", "origin/base"]);
        }
    }
}

/// A commit is the head of one draft or one version, also when it is not the newest one any more.
fn a_commit_has_one_draft() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let again = "Make a commit first, then push the new draft.";
    let taken = |draft: &str| {
        let name = draft.to_uppercase();
        format!("(This commit is already in the draft \"{name}\" ({draft}).\n{again})")
    };
    ana.git(&["switch", "-q", "-c", "ana/homework"]);
    let middle = ana.commit("one.txt", "one");
    ana.commit("two.txt", "two");
    ana.git(&["push", "-q", "origin", "ana/homework"]);
    // The head of another draft, for a new draft and for one that moves forward to it.
    ana.git(&["push", "-q", "origin", &format!("{middle}:refs/heads/middle")]);
    ana.git(&["switch", "-q", "-c", "music"]);
    site.refused(&ana, &["music"], &taken("ana/homework"));
    site.refused(&ana, &["ana/homework:middle"], &taken("ana/homework"));
    // A commit that was its head before, and the head of a closed draft.
    ana.git(&["switch", "-q", "ana/homework"]);
    let head = ana.commit("three.txt", "three");
    ana.git(&["push", "-q", "origin", "ana/homework"]);
    site.refused(&ana, &["music"], &taken("ana/homework"));
    site.close("ana/homework", &head).unwrap();
    site.refused(&ana, &["music", "--force"], &taken("ana/homework"));
    // After one new commit, the push passes. Its draft pushes the same commit again with no error.
    ana.git(&["switch", "-q", "music"]);
    let music = ana.commit("music.txt", "music");
    ana.git(&["push", "-q", "origin", "music"]);
    ana.git(&["push", "-q", "origin", "music"]);
    assert_eq!(site.at("refs/heads/music"), Some(music.clone()));

    // The commit of a version, and the commit of the draft that it came from.
    site.publish("music", &music).unwrap();
    let next = ana.draft("next", &["music"]);
    site.publish("next", &next).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    for (version, commit) in [(1, "origin/main~1"), (2, "origin/main")] {
        let published =
            format!("(This commit is already published as version {version}.\n{again})");
        site.refused(&ana, &[&format!("{commit}:refs/heads/copy")], &published);
    }
    site.refused(&ana, &[&format!("{music}:refs/heads/copy")], &taken("music"));
    assert_eq!(site.at("refs/heads/ana/homework"), Some(head));

    // A published draft can get a commit during its publish. The commit stays in that draft, and the
    // commands of the next refusal make a new draft that has it.
    let head = ana.draft("late", &["origin/main"]);
    site.publish("late", &head).unwrap();
    let late = ana.commit("during.txt", "during the publish");
    let server = Checkout(site.bare());
    server.git(&["fetch", "-q", &ana.0.display().to_string(), "late:late"]);
    site.pushes.all.lock().unwrap().push(Push {
        repository: finance(),
        draft: "late".to_owned(),
        commit: id(&late),
        by: ANA.to_owned(),
    });
    site.refused(&ana, &["late:copy"], &taken("late"));
    ana.commit("after.txt", "after the publish");
    let (ok, output) = ana.try_git(&["push", "origin", "late"]);
    assert!(!ok && output.contains("so it takes no more commits"), "{output}");
    shell(&ana, &commands(&output));
    let new = server.git(&["log", "--format=%s", "main..late-2"]);
    assert_eq!(new, "after the publish\nduring the publish");

    // Two new drafts with one commit at the same time: one passes.
    let bob = site.clone("bob", "bob");
    ana.git(&["switch", "-q", "next"]);
    for round in 0..8 {
        let commit = ana.commit("round.txt", &format!("{round}"));
        bob.git(&["fetch", "-q", &ana.0.display().to_string(), "next"]);
        // The repository has the commit, so the committer is not checked.
        ana.commit("more.txt", &format!("{round}"));
        ana.git(&["push", "-q", "origin", &format!("HEAD:refs/heads/has-{round}")]);
        let names = ["left", "right"].map(|side| format!("{side}-{round}"));
        let target = |name: &str| format!("{commit}:refs/heads/{name}");
        let pushed = together(
            || ana.try_git(&["push", "origin", &target(&names[0])]),
            || bob.try_git(&["push", "origin", &target(&names[1])]),
        );
        let winners: Vec<usize> = (0..2).filter(|&at| pushed[at].0).collect();
        let [winner] = winners[..] else { panic!("one push must win: {pushed:?}") };
        assert!(pushed[1 - winner].1.contains(&taken(&names[winner])), "{pushed:?}");
        assert_eq!(site.at(&format!("refs/heads/{}", names[1 - winner])), None);
    }
}

/// The commands of a refusal, as a person or an agent copies them.
fn commands(output: &str) -> String {
    let lines: Vec<&str> = output.lines().filter(|line| line.starts_with("git ")).collect();
    lines.join("\n")
}

/// Runs lines of the shell that must pass, with git as the tests run it.
fn shell(clone: &Checkout, lines: &str) {
    let mut shell = Command::new("sh");
    shell.current_dir(&clone.0).args(["-ec", lines]);
    shell.envs(git(&clone.0).get_envs().filter_map(|(name, value)| Some((name, value?))));
    let (ok, output) = run(&mut shell);
    assert!(ok, "{lines}\n{output}");
}

fn a_published_draft_takes_no_more_commits() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    // The first two names for the new draft are taken: one is closed, and one is a folder.
    let closed = ana.draft("ana/$bonds-2", &["origin/main"]);
    site.close("ana/$bonds-2", &closed).unwrap();
    ana.draft("ana/$bonds-3/fix", &["origin/main"]);
    let head = ana.draft("ana/$bonds", &["origin/main"]);
    site.publish("ana/$bonds", &head).unwrap();
    // Another version, which this clone does not have: its `origin/main` is old.
    let bob = site.clone("bob", "bob");
    let other = bob.draft("other", &["origin/main"]);
    site.publish("other", &other).unwrap();

    // A push with no new commit is no push.
    ana.git(&["push", "-q", "origin", "ana/$bonds"]);
    ana.commit("rates.txt", "rates");
    let new = ana.commit("fees.txt", "fees");
    // The checkout is on another branch.
    ana.git(&["switch", "-q", "ana/$bonds-3/fix"]);
    let short = |commit: &str| ana.git(&["rev-parse", "--short", commit]);
    let message = format!(
        "! [remote rejected] ana/$bonds -> ana/$bonds (the draft ana/$bonds is published as version 2, so it takes no more commits. Put your new commits in a new draft:
git fetch origin
git switch -c 'ana/$bonds-4' {}
git rebase --onto origin/main {}
git push origin 'ana/$bonds-4'
)
",
        short(&new),
        short(&head)
    );
    site.refused(&ana, &["ana/$bonds"], &message);
    shell(&ana, &commands(&message));
    let made = site.at("refs/heads/ana/$bonds-4").unwrap();
    let new = Checkout(site.bare()).git(&["log", "--format=%s", &format!("{MAIN}..{made}")]);
    assert_eq!(new, "fees\nrates");
    assert_eq!(site.publish("ana/$bonds-4", &made).unwrap().number, 4);
}

/// The rebase of the message is only for new commits in a line after the published head.
fn a_new_draft_when_a_rebase_is_wrong() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let head = ana.draft("bonds", &[]);
    site.publish("bonds", &head).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    let finished = "is published as version 1, so it takes no more commits.";
    // The clone merged main.
    ana.commit("rates.txt", "rates");
    ana.git(&["merge", "-q", "-m", "merge main", "--allow-unrelated-histories", "origin/main"]);
    let merged = ana.git(&["rev-parse", "HEAD"]);
    let short = |commit: &str| ana.git(&["rev-parse", "--short", commit]);
    let new_draft = |name: &str, commit: &str| {
        format!(
            "{finished} Put your new commits in a new draft:\ngit switch -c {name} {}\ngit push origin {name}\n)\n",
            short(commit)
        )
    };
    let message = new_draft("bonds-2", &merged);
    site.refused(&ana, &["bonds"], &message);
    shell(&ana, &commands(&message));
    assert_eq!(site.at("refs/heads/bonds-2"), Some(merged.clone()));
    // The clone started again from main, so the push does not have the published head.
    ana.git(&["switch", "-q", "-C", "bonds", "origin/main"]);
    let restarted = ana.commit("fees.txt", "fees");
    let message = new_draft("bonds-3", &restarted);
    site.refused(&ana, &["--force", "bonds"], &message);
    shell(&ana, &commands(&message));
    assert_eq!(site.at("refs/heads/bonds-3"), Some(restarted));
    site.publish("bonds-2", &merged).unwrap();
}

fn publish_makes_versions() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let first = ana.draft("ana/columns", &[]);
    ana.git(&["commit", "-q", "--allow-empty", "--allow-empty-message", "-m", ""]);
    let empty = ana.git(&["rev-parse", "HEAD"]);
    ana.git(&["push", "-q", "origin", "ana/columns"]);
    let one = site.publish("ana/columns", &empty).unwrap();
    assert_eq!(one.number, 1);
    let one = one.commit.to_string();
    assert_eq!(site.at(MAIN), Some(one.clone()));
    assert_eq!(site.at("refs/heads/ana/columns"), Some(empty.clone()));
    assert_eq!(site.at("refs/archive/ana/columns/published-1"), Some(empty.clone()));
    let server = Checkout(site.bare());
    let message = |commit: &str| {
        let object = server.git(&["cat-file", "commit", commit]);
        object.split_once("\n\n").unwrap().1.to_owned()
    };
    assert_eq!(
        message(&one),
        format!(
            "Two columns\n\nDraft: ana/columns\nSource: {empty}\nBase: none\nPublished-by: {ANA}\nAula: 0.48.0\nSquashed: {first} ana/columns\nSquashed: {empty}"
        )
    );
    let show = |format: &str, commit: &str| {
        server.git(&["show", "-s", &format!("--format={format}"), commit])
    };
    assert_eq!(show("%P|%T", &one), format!("{empty}|{}", show("%T", &empty)));
    assert_eq!(
        show("%an <%ae> %cn <%ce>", &one),
        format!("{ANA} <{ANA}> aula-cloud <aula-cloud@127.0.0.1>")
    );
    assert_eq!(show("%at %ai", &one), show("%ct %ci", &one));

    // A draft that starts from the source of version 1. Its base is version 1: they have the same tree.
    ana.git(&["switch", "-q", "-c", "ana/third"]);
    let third = ana.commit("third.txt", "third\nline\n\nbody");
    ana.git(&["push", "-q", "origin", "ana/third"]);
    let two = site.publish("ana/third", &third).unwrap();
    assert_eq!(two.number, 2);
    let two = two.commit.to_string();
    assert_eq!(show("%P", &two), format!("{one} {third}"));
    assert!(
        message(&two).ends_with(&format!(
            "Source: {third}\nBase: {one}\nPublished-by: {ANA}\nAula: 0.48.0\nSquashed: {third} third"
        )),
        "{}",
        message(&two)
    );
    assert_eq!(site.at("refs/archive/ana/third/published-2"), Some(third));

    ana.git(&["fetch", "-q", "origin"]);
    ana.git(&["fsck", "--strict"]);
}

fn publish_refusals() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let first = ana.draft("one", &[]);
    let other = ana.draft("two", &["one"]);
    let before = site.state();
    let refused = |draft: &str, commit: &str, message: &str| {
        assert_eq!(site.publish(draft, commit), Err(message.to_owned()));
    };
    let none = "the project has no such draft";
    refused("three", &first, none);
    refused("--all", &first, none);
    let moved = "the draft has a new revision: review it, then publish it";
    refused("two", &first, moved);
    assert_eq!(site.state(), before);

    let one = site.publish("one", &first).unwrap().commit.to_string();
    let before = site.state();
    refused("main", &one, none);
    let not_in_draft = "version 1 is not in this draft: ask your agent to update the draft, then review its changes again";
    refused("one", &first, "the draft is published as version 1");
    // A draft with no version in its history.
    ana.git(&["switch", "-q", "--orphan", "alone"]);
    let alone = ana.commit("alone.txt", "alone");
    ana.git(&["push", "-q", "origin", "alone"]);
    refused("alone", &alone, not_in_draft);
    assert_eq!(site.at(MAIN), Some(one.clone()));
    assert_ne!(site.state(), before);

    // This draft has the commits of the other one, and its page was open before that one was published. The version has the
    // files that the person saw, and it is after the newest version.
    let two = site.publish("two", &other).unwrap();
    assert_eq!(two.number, 2);
    let server = Checkout(site.bare());
    let two = server.git(&["show", "-s", "--format=%P %T%n%B", two.commit.as_str()]);
    let tree = server.git(&["show", "-s", "--format=%T", &other]);
    assert!(two.starts_with(&format!("{one} {other} {tree}\n")), "{two}");
    assert!(two.contains(&format!("\nBase: {one}\n")), "{two}");
    let squashed: Vec<_> = two.lines().filter(|line| line.starts_with("Squashed: ")).collect();
    assert_eq!(squashed, [format!("Squashed: {other} two")]);

    let missing = RepositoryId::parse("safety").unwrap();
    let error = site.repositories.close(&missing, "one", &id(&first)).unwrap_err();
    assert_eq!(error.to_string(), "the repository of this project is missing");
}

fn publish_of_a_draft_with_no_change() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let source = ana.draft("one", &[]);
    let one = site.publish("one", &source).unwrap().commit.to_string();
    let server = Checkout(site.bare());
    let why =
        "the draft has no change since version 1: ask your agent to change it, then publish it";
    for (draft, commit) in [("at-the-source", &source), ("at-main", &one)] {
        // A push of this commit is refused, so the test makes the branch on the server.
        server.git(&["branch", draft, commit]);
        let before = site.state();
        assert_eq!(site.publish(draft, commit), Err(why.to_owned()));
        assert_eq!(site.state(), before);
    }
    let repository = site.repositories.read(&finance()).unwrap().unwrap();
    let versions = repository.versions().unwrap();
    assert_eq!(versions.len(), 1);
    // The draft can be published after a commit.
    let next = ana.commit("next.txt", "next");
    ana.git(&["push", "-q", "origin", "one:at-the-source"]);
    assert_eq!(site.publish("at-the-source", &next).unwrap().number, 2);
}

/// The reader takes each message that a publish writes.
fn publish_of_texts_with_odd_spaces() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let draft = "\u{a0}ana/\u{3000}rates\u{2003}\u{85}";
    ana.git(&["switch", "-q", "-c", draft]);
    let subjects = [
        (" \t two  spaces \u{3000}\t", "two  spaces"),
        ("\u{a0}", ""),
        ("\r\n\n below", ""),
        ("return\rin it\u{b}", "return in it"),
        ("\u{2028}line\u{2028}end\u{85}", "line\u{2028}end"),
    ];
    for (subject, _) in subjects {
        let args = ["commit", "-q", "--allow-empty", "--allow-empty-message", "--cleanup=verbatim"];
        ana.git(&[&args[..], &["-m", subject]].concat());
    }
    let head = ana.git(&["rev-parse", "HEAD"]);
    ana.git(&["push", "-q", "origin", draft]);
    let publish = Publish {
        draft,
        commit: &id(&head),
        title: "\u{3000}\t Two \r\n\n\u{a0}columns\u{85} ",
        published_by: "\n ana@acme.com\u{2003}",
        aula: "\u{a0}0.48.0\r",
    };
    site.repositories.publish(&finance(), &publish).unwrap();
    let repository = site.repositories.read(&finance()).unwrap().unwrap();
    let versions = repository.versions().unwrap();
    let [version] = &versions[..] else { panic!("{versions:?}") };
    assert_eq!((version.title.as_str(), version.draft.as_str()), ("Two columns", draft));
    assert_eq!((version.published_by.as_str(), version.aula.as_str()), (ANA, "0.48.0"));
    let read: Vec<_> = version.squashed.iter().map(|commit| commit.subject.as_str()).collect();
    assert_eq!(read, subjects.map(|(_, subject)| subject));
}

fn publish_after_a_merge_by_hand() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    // Two drafts from the source of version 1.
    let left = ana.draft("left", &["base"]);
    let right = ana.draft("right", &["base"]);
    site.publish("left", &left).unwrap();
    let moved = site.publish("right", &right);
    assert!(moved.unwrap_err().starts_with("version 2 is not in this draft: "));
    ana.git(&["fetch", "-q", "origin"]);
    ana.git(&["merge", "-q", "-m", "merge main", "--allow-unrelated-histories", "origin/main"]);
    let merge = ana.git(&["rev-parse", "HEAD"]);
    ana.git(&["push", "-q", "origin", "right"]);
    let three = site.publish("right", &merge).unwrap();
    assert_eq!(three.number, 3);
    let (_, message) = run(git(&site.bare()).args(["log", "-1", "--format=%B", "main"]));
    let squashed: Vec<&str> =
        message.lines().filter(|line| line.starts_with("Squashed: ")).collect();
    assert_eq!(
        squashed,
        [format!("Squashed: {right} right"), format!("Squashed: {merge} merge main")]
    );
}

fn a_new_version_in_a_draft() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    let base_text = || fs::read_to_string(ana.0.join("base.txt")).unwrap();

    // The draft `next` has version 2 by its source, not by the commit of `main`.
    ana.git(&["switch", "-q", "-c", "two", "origin/main"]);
    let two = ana.commit("base.txt", "of version 2");
    ana.git(&["push", "-q", "origin", "two"]);
    let next = ana.draft("next", &["two"]);
    ana.git(&["switch", "-q", "-c", "other", "origin/main"]);
    let other = ana.commit("base.txt", "of the other draft");
    ana.git(&["push", "-q", "origin", "other"]);
    let closed = ana.draft("closed", &["origin/main"]);
    site.close("closed", &closed).unwrap();
    site.publish("two", &two).unwrap();
    // A conflict.
    assert!(!site.add_version("other", &other));
    assert_eq!(site.at("refs/heads/other"), Some(other));
    // Version 3 gives the file its text of version 1 again.
    ana.git(&["fetch", "-q", "origin"]);
    ana.git(&["switch", "-q", "-c", "three", "origin/main"]);
    let three = ana.commit("base.txt", "base");
    ana.git(&["push", "-q", "origin", "three"]);
    let main = site.publish("three", &three).unwrap().commit.to_string();

    // A head that moved, a closed draft and a published one.
    assert!(!site.add_version("next", &two));
    assert!(!site.add_version("closed", &closed));
    assert!(!site.add_version("two", &two));
    assert_eq!(site.at("refs/heads/next"), Some(next.clone()));

    assert!(site.add_version("next", &next));
    ana.git(&["switch", "-q", "next"]);
    ana.git(&["pull", "-q", "--no-rebase", "origin", "next"]);
    // The draft did not change the file, so it has the text of version 3.
    assert_eq!(base_text(), "base");
    assert!(ana.0.join("next.txt").exists());
    let shown = ana.git(&["log", "-1", "--format=%P|%an|%ae|%cn|%ce|%B"]);
    assert_eq!(shown, format!("{next} {main}|ana|{ANA}|ana|{ANA}|Version 3 added"));
    // The next push and the publish take the merge.
    let head = ana.commit("more.txt", "more");
    ana.git(&["push", "-q", "origin", "next"]);
    assert_eq!(site.publish("next", &head).unwrap().number, 4);
}

fn a_new_version_and_a_push_at_the_same_time() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    let two = ana.draft("two", &["origin/main"]);
    let heads: Vec<_> =
        (0..8).map(|round| ana.draft(&format!("race-{round}"), &["origin/main"])).collect();
    site.publish("two", &two).unwrap();
    for (round, head) in heads.iter().enumerate() {
        let draft = format!("race-{round}");
        ana.git(&["switch", "-q", &draft]);
        let next = ana.commit("next.txt", &draft);
        let [merged, pushed] = together(
            || site.add_version(&draft, head),
            || ana.try_git(&["push", "-q", "origin", &draft]).0,
        );
        assert_ne!(merged, pushed, "only one moves the draft");
        if merged {
            ana.git(&["pull", "-q", "--no-rebase", "origin", &draft]);
            ana.git(&["merge-base", "--is-ancestor", &next, "HEAD"]);
            ana.git(&["push", "-q", "origin", &draft]);
        } else {
            assert_eq!(site.at(&format!("refs/heads/{draft}")), Some(next));
        }
    }
}

/// The draft has the commits of version 2 by its source. git knows that `main` has them too.
fn a_draft_from_a_published_draft() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    ana.git(&["switch", "-q", "-c", "a", "origin/main"]);
    let middle = ana.commit("base.txt", "of a");
    let a = ana.commit("a.txt", "a");
    ana.git(&["push", "-q", "origin", "a"]);
    let b = ana.draft("b", &["a"]);
    let early = ana.draft("early", &[&middle]);
    site.publish("a", &a).unwrap();
    // The draft has the version: there is nothing to merge.
    let repository = site.repositories.read(&finance()).unwrap().unwrap();
    let versions = site.versions();
    assert_eq!(repository.base(&id(&b)).unwrap().as_ref(), versions.first());
    // A commit of a published draft that was no newest commit of a push has no draft and is no version.
    ana.git(&["push", "-q", "origin", &format!("{middle}:refs/heads/middle")]);

    // Version 3 gives the file its text of version 1 again.
    ana.git(&["fetch", "-q", "origin"]);
    ana.git(&["switch", "-q", "-c", "back", "origin/main"]);
    let back = ana.commit("base.txt", "base");
    ana.git(&["push", "-q", "origin", "back"]);
    site.publish("back", &back).unwrap();
    let clone = site.clone("bob", "bob");
    for (draft, head) in [("b", &b), ("early", &early)] {
        clone.git(&["switch", "-q", draft]);
        clone.git(&["merge", "-q", "-m", "merge main", "origin/main"]);
        assert_eq!(fs::read_to_string(clone.0.join("base.txt")).unwrap(), "base");
        assert!(site.add_version(draft, head));
        let server = Checkout(site.bare());
        assert_eq!(server.git(&["show", &format!("{draft}:base.txt")]), "base");
    }
}

/// `main` and the draft have a common commit, also when the project had no version at the start of the draft.
fn a_draft_from_the_draft_of_version_1() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let a = ana.draft("a", &[]);
    ana.draft("b", &["a"]);
    // This draft starts from an earlier commit than the head that is version 1: it has no version.
    ana.git(&["switch", "-q", "a"]);
    let head = ana.commit("more.txt", "more");
    ana.git(&["push", "-q", "origin", "a"]);
    let early = ana.draft("early", &[&a]);
    // This one has no common commit with `main`.
    ana.git(&["switch", "-q", "--orphan", "alone"]);
    let alone = ana.commit("alone.txt", "alone");
    ana.git(&["push", "-q", "origin", "alone"]);
    site.publish("a", &head).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    let other = ana.draft("other", &["origin/main"]);
    site.publish("other", &other).unwrap();

    let bob = site.clone("bob", "bob");
    bob.git(&["switch", "-q", "b"]);
    bob.git(&["merge", "-q", "-m", "merge main", "origin/main"]);
    assert!(bob.0.join("other.txt").exists());
    assert!(site.add_version("early", &early));
    assert!(!site.add_version("alone", &alone));

    assert_eq!(site.versions().len(), 2);
    let repository = site.repositories.read(&finance()).unwrap().unwrap();
    assert_eq!(repository.log("main").unwrap().len(), 2);
}

/// The commit of version 2 has only the version before it as a parent. git takes version 1 as the base of a draft that has
/// version 2 by its source, so the merge is not right.
fn a_version_with_one_parent() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    ana.git(&["fetch", "-q", "origin"]);
    let a = ana.draft("a", &["origin/main"]);
    let b = ana.draft("b", &["a"]);
    let two = site.publish("a", &a).unwrap().commit.to_string();
    let server = Checkout(site.bare());
    let object = server.git(&["cat-file", "commit", &two]);
    let file = site.temp.path().join("commit");
    fs::write(&file, format!("{}\n", object.replace(&format!("parent {a}\n"), ""))).unwrap();
    let file = file.to_str().unwrap();
    let two = server.git(&["hash-object", "-t", "commit", "-w", file]);
    server.git(&["update-ref", MAIN, &two]);
    ana.git(&["fetch", "-q", "--force", "origin"]);
    let by_commit = ana.draft("by-commit", &["origin/main"]);
    let three = ana.draft("three", &["origin/main"]);
    site.publish("three", &three).unwrap();
    assert!(!site.add_version("b", &b));
    assert!(site.add_version("by-commit", &by_commit));
}

fn two_publishes_at_the_same_time() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let base = ana.draft("base", &[]);
    site.publish("base", &base).unwrap();
    for round in 0..8 {
        let start = ["origin/main"];
        ana.git(&["fetch", "-q", "origin"]);
        let drafts = ["left", "right"].map(|side| format!("{side}-{round}"));
        let commits = [ana.draft(&drafts[0], &start), ana.draft(&drafts[1], &start)];
        let results = together(
            || site.publish(&drafts[0], &commits[0]),
            || site.publish(&drafts[1], &commits[1]),
        );
        let moved = Err(format!(
            "version {} is not in this draft: ask your agent to update the draft, then review its changes again",
            round + 2
        ));
        let winner = usize::from(results[0] == moved);
        assert_eq!(results[1 - winner], moved, "{results:?}");
        let published = results[winner].clone().unwrap();
        assert_eq!(published.number, round + 2);
        assert_eq!(site.at(MAIN), Some(published.commit.to_string()));
        assert!(site.archives(&drafts[1 - winner], "published").is_empty());
    }
    // A publish and a push of its draft: main never has a commit that is not the reviewed one.
    ana.git(&["fetch", "-q", "origin"]);
    for round in 0..8 {
        let draft = format!("race-{round}");
        let reviewed = ana.draft(&draft, &["origin/main"]);
        let next = ana.commit("next.txt", &draft);
        let results = together(
            || site.publish(&draft, &reviewed).map(|_| ()),
            || {
                let (ok, output) = ana.try_git(&["push", "origin", &draft]);
                if ok { Ok(()) } else { Err(output) }
            },
        );
        if results[0].is_ok() {
            let [archive] = &site.archives(&draft, "published")[..] else {
                panic!("one archive ref of {draft}");
            };
            assert_eq!(site.at(archive), Some(reviewed.clone()));
        } else {
            let moved = "the draft has a new revision: review it, then publish it";
            assert_eq!(results[0], Err(moved.to_owned()));
            assert!(site.archives(&draft, "published").is_empty());
            assert_eq!(results[1], Ok(()));
        }
        let head = if let Err(output) = &results[1] {
            assert!(output.contains("so it takes no more commits"), "{output}");
            reviewed
        } else {
            next
        };
        assert_eq!(site.at(&format!("refs/heads/{draft}")), Some(head));
        ana.git(&["fetch", "-q", "origin"]);
    }
}

fn close_archives_a_draft() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let first = ana.draft("ana/rates", &[]);
    let moved = "the draft has a new revision: load its page again".to_owned();
    assert_eq!(site.close("ana/rates", &"1".repeat(40)), Err(moved));
    let none = "the project has no such draft".to_owned();
    assert_eq!(site.close("rates", &first), Err(none));
    let time = site.close("ana/rates", &first).unwrap();
    // A second close of the same head changes nothing.
    let closed = site.state();
    assert_eq!(site.close("ana/rates", &first), Ok(time));
    assert_eq!(site.state(), closed);
    let archives = site.archives("ana/rates", "closed");
    let [archive] = &archives[..] else {
        panic!("one archive ref: {archives:?}");
    };
    assert_eq!(archive.rsplit_once('-').unwrap().1, time.to_string());
    assert!(time > 1_700_000_000);
    assert_eq!(site.at(archive), Some(first.clone()));
    assert_eq!(site.at("refs/heads/ana/rates"), Some(first.clone()));
    let refused = site.publish("ana/rates", &first).unwrap_err();
    assert_eq!(refused, "the draft is closed: it opens again when your agent changes it");
    // A later push opens the draft again, and it can be published.
    let next = ana.commit("next.txt", "next");
    ana.git(&["push", "-q", "origin", "ana/rates"]);
    site.publish("ana/rates", &next).unwrap();
    // A published draft is not closed.
    let published = "the draft is published as version 1".to_owned();
    assert_eq!(site.close("ana/rates", &next), Err(published));
    assert_eq!(site.archives("ana/rates", "closed").len(), 1);
    assert_eq!(site.archives("ana/rates", "published").len(), 1);
}

fn the_pages_read_a_repository() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    ana.git(&["switch", "-q", "-c", "ana/columns"]);
    fs::create_dir(ana.0.join("videos")).unwrap();
    fs::write(ana.0.join("videos/index.ts"), [0, 159, 146, 150]).unwrap();
    std::os::unix::fs::symlink("videos/index.ts", ana.0.join("link")).unwrap();
    let first = ana.commit("a.txt", "columns\n\nMore text.");
    let second = ana.commit("a.txt", "more");
    ana.git(&["push", "-q", "origin", "ana/columns"]);
    let read = || site.repositories.read(&finance()).unwrap().unwrap();
    let is_closed = |draft: &str| {
        let refs = read().refs().unwrap();
        refs.closed(draft, refs.draft(draft).unwrap()).is_some()
    };
    assert_eq!(read().refs().unwrap().main(), None);
    assert_eq!(read().squashed(&id(&second)).unwrap().len(), 2);

    let one = site.publish("ana/columns", &second).unwrap().commit;
    ana.git(&["switch", "-q", "-c", "ana/third"]);
    let third = ana.commit("a.txt", "third");
    ana.git(&["push", "-q", "origin", "ana/third"]);
    let two = site.publish("ana/third", &third).unwrap().commit;
    ana.git(&["switch", "-q", "-c", "ana/fourth"]);
    let closed = ana.commit("a.txt", "closed");
    ana.git(&["push", "-q", "origin", "ana/fourth"]);
    site.close("ana/fourth", &closed).unwrap();
    assert!(is_closed("ana/fourth"));
    let fourth = ana.commit("a.txt", "fourth");
    ana.git(&["push", "-q", "origin", "ana/fourth"]);
    assert!(!is_closed("ana/fourth"));
    // Also in the second of the first close: each close has its own ref.
    site.close("ana/fourth", &fourth).unwrap();
    let mut heads: Vec<_> =
        site.archives("ana/fourth", "closed").iter().filter_map(|name| site.at(name)).collect();
    heads.sort();
    let mut both = [closed, fourth.clone()];
    both.sort();
    assert_eq!(heads, both);

    // The maintenance of git packs the refs and the objects: the reads give the same.
    for packed in [false, true] {
        if packed {
            Checkout(site.bare()).git(&["gc", "-q"]);
        }
        assert!(!is_closed("ana/columns") && is_closed("ana/fourth"));
        let repository = read();
        let refs = repository.refs().unwrap();
        assert_eq!(refs.main(), Some(&two));
        let drafts: Vec<_> = refs.drafts().map(|(name, _)| name).collect();
        assert_eq!(drafts, ["ana/columns", "ana/fourth", "ana/third"]);
        assert_eq!(refs.draft("main"), None);

        let versions = repository.versions().unwrap();
        let [newest, oldest] = &versions[..] else { panic!("{versions:?}") };
        assert_eq!((newest.number, &newest.commit, &newest.base), (2, &two, &Some(one.clone())));
        assert_eq!((oldest.number, &oldest.commit, &oldest.base), (1, &one, &None));
        assert_eq!((oldest.title.as_str(), oldest.draft.as_str()), ("Two columns", "ana/columns"));
        assert_eq!((oldest.published_by.as_str(), oldest.aula.as_str()), (ANA, "0.48.0"));
        assert_eq!(oldest.source.as_str(), second);
        let squashed: Vec<_> = oldest
            .squashed
            .iter()
            .map(|commit| (commit.commit.as_str(), commit.subject.as_str()))
            .collect();
        assert_eq!(squashed, [(first.as_str(), "columns"), (second.as_str(), "more")]);
        assert_eq!(repository.base(&id(&fourth)).unwrap().as_ref(), Some(newest));
        assert_eq!(repository.squashed(&id(&fourth)).unwrap().len(), 2);

        let log = |at: &str| -> Vec<String> {
            let commits = repository.log(at).unwrap();
            commits.iter().map(|commit| commit.id.to_string()).collect()
        };
        assert_eq!(log("ana/third")[1..], [second.clone(), first.clone()]);
        assert_eq!(log(&second), [second.clone(), first.clone()]);
        assert_eq!(log("main"), [two.to_string(), one.to_string()]);
        assert!(log("none").is_empty());
        let commit = repository.commit(&id(&first)).unwrap().unwrap();
        assert_eq!(commit.message, "columns\n\nMore text.");
        assert_eq!((commit.author.name.as_str(), commit.author.email.as_str()), ("ana", ANA));
        assert_eq!(repository.commit(&id(&commit.tree)).unwrap(), None);

        let entries = |id: &str| -> Vec<_> {
            let tree = repository.tree(id).unwrap().unwrap();
            tree.into_iter().map(|entry| (entry.name, entry.kind.mode(), entry.kind)).collect()
        };
        let root = [
            ("a.txt".to_owned(), "100644", CodeEntryKind::Blob),
            ("link".to_owned(), "120000", CodeEntryKind::Symlink),
            ("videos".to_owned(), "40000", CodeEntryKind::Tree),
        ];
        assert_eq!(entries(&commit.tree), root);
        assert_eq!(entries(&first), root);
        let id_of = |tree: &str, name: &str| {
            let tree = repository.tree(tree).unwrap().unwrap();
            tree.into_iter().find(|entry| entry.name == name).unwrap().id
        };
        let videos = id_of(&first, "videos");
        assert_eq!(entries(&videos).len(), 1);
        let file = |id: &str| repository.blob(id).unwrap();
        let main = id_of(two.as_str(), "videos");
        let bytes = file(&id_of(&main, "index.ts"));
        assert_eq!(bytes.as_deref(), Some(&[0, 159, 146, 150][..]));
        let link = file(&id_of(two.as_str(), "link"));
        assert_eq!(link.as_deref(), Some(&b"videos/index.ts"[..]));
        assert_eq!(file(&videos), None);
        assert_eq!(repository.tree(&id_of(&first, "a.txt")).unwrap(), None);
    }

    // The changes between two commits: a binary file that is now a folder, a new mode, and a file with no last newline.
    let after = ana.0.join("videos/index.ts");
    fs::remove_file(&after).unwrap();
    fs::create_dir(&after).unwrap();
    for n in 0..300 {
        fs::write(after.join(format!("{n:03}.txt")), n.to_string()).unwrap();
    }
    fs::set_permissions(ana.0.join("a.txt"), fs::Permissions::from_mode(0o755)).unwrap();
    let last = ana.draft("ana/fifth", &[]);
    let changes = read().changes(Some(&id(&fourth)), &id(&last)).unwrap();
    assert_eq!((changes.files.len(), changes.omitted), (300, 3));
    let shown = |at: usize| {
        let file = &changes.files[at];
        let modes = (file.old_mode.as_deref(), file.new_mode.as_deref());
        (&*file.path, file.status, modes)
    };
    let (old, exec) = (Some("100644"), Some("100755"));
    assert_eq!(shown(0), ("a.txt", FileStatus::Modified, (old, exec)));
    assert_eq!(shown(1), ("ana-fifth.txt", FileStatus::Added, (None, old)));
    assert_eq!(shown(2), ("videos/index.ts", FileStatus::Deleted, (old, None)));
    assert_eq!(shown(3), ("videos/index.ts/000.txt", FileStatus::Added, (None, old)));
    assert_eq!(changes.files[2].diff, FileDiff::Binary);
    let added = FileDiff::Text {
        additions: 1,
        deletions: 0,
        patch: "@@ -0,0 +1 @@\n+0\n\\ No newline at end of file\n".to_owned(),
        old: String::new(),
        new: "0".to_owned(),
    };
    assert_eq!(changes.files[3].diff, added);
    assert_eq!(read().changes(None, &id(&first)).unwrap().files.len(), 3);
}

fn a_commit_of_main_with_a_wrong_message() {
    let site = Site::new();
    let ana = site.clone("ana", "ana");
    let head = ana.draft("rates", &[]);
    let one = site.publish("rates", &head).unwrap().commit.to_string();
    let server = Checkout(site.bare());
    let object = server.git(&["cat-file", "commit", &one]);
    let (header, message) = object.split_once("\n\n").unwrap();
    // The versions of `main` when its one commit has this message.
    let versions = |message: &str| {
        let file = site.temp.path().join("commit");
        fs::write(&file, format!("{header}\n\n{message}\n")).unwrap();
        let file = file.to_str().unwrap();
        let commit = server.git(&["hash-object", "-t", "commit", "-w", file]);
        server.git(&["update-ref", MAIN, &commit]);
        let repository = site.repositories.read(&finance()).unwrap().unwrap();
        repository.versions().map_err(|error| {
            assert_eq!(error.to_string(), format!("the commit {commit} of main is not a version"));
        })
    };
    let title = message.lines().next().unwrap();
    let squashed = format!("Squashed: {head} rates");
    let with = |line: &str, other: &str| {
        assert!(message.contains(line), "{message}");
        versions(&message.replacen(line, other, 1))
    };
    assert_eq!(versions(message).unwrap().len(), 1);
    assert_eq!(versions(&format!("{message}\n\n")).unwrap().len(), 1);
    let no_subject = with(&squashed, &format!("Squashed: {head}")).unwrap();
    assert_eq!(no_subject[0].squashed[0].subject, "");
    for (line, wrong) in [
        (title, ""),
        (title, " A title"),
        (title, "A title "),
        ("Draft: rates", "Draft: "),
        ("Draft: rates", "Draft:  rates"),
        ("Draft: rates\n", ""),
        (&format!("Published-by: {ANA}"), "Published-by: "),
        ("Aula: 0.48.0", "Aula: "),
        ("Aula: 0.48.0", "Aula: 0.48.0\nOther: 1"),
        (&format!("\n{squashed}"), ""),
        (&squashed, &format!("Squashed: {head} ")),
    ] {
        assert!(with(line, wrong).is_err(), "{line:?} as {wrong:?}");
    }
}
