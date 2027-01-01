//! The queue with real builds. `builds/tests.rs` has the install.

use std::env;
use std::ffi::OsStr;
use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt as _;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use aula_cloud_contract::LogLevel;
use aula_cloud_git_build::{GitBuild, serve};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::log;
use aula_cloud_store::records::Build;
use aula_cloud_store::runs::Run;
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::time::sleep;
use url::Url;

use super::support::{BUILT, SOON, processes, until, video_theme};
use aula_cloud_store::settings::Settings;

use super::{ANA, Install, build_of, copy_urls, git_build, git_config, git_limits, limits};
use crate::pages::tests::ana;

/// The variable that gives `a_server_to_stop` its install.
const INSTALL: &str = "AULA_CLOUD_TEST_INSTALL";
/// The code of a video that has no end.
pub const SLOW: &str = "let count = 0; while (count >= 0) count++;";

/// The end of the error of a run that the queue makes again.
const AGAIN: &str = "A new run starts by itself.";

/// An `ffmpeg` that starts, and then hangs with a program that it started.
const HANGS: &str = "#!/bin/sh
[ \"$1\" = -version ] && exit
sleep 60 &
wait
";

/// A second process on the volumes of an install: its git + build server.
pub struct Other(Child);

impl Other {
    /// `SIGTERM`, two times, and the end of the process.
    async fn terminate(&mut self) {
        for _ in 0..2 {
            let id = self.0.id().to_string();
            assert!(Command::new("kill").arg("-TERM").arg(id).status().unwrap().success());
            sleep(Duration::from_millis(100)).await;
        }
        let child = Mutex::new(&mut self.0);
        let ended = async || child.lock().unwrap().try_wait().unwrap().is_some();
        until(BUILT, "the end of the server", ended).await;
        assert!(self.0.wait().unwrap().success());
    }
}

impl Drop for Other {
    fn drop(&mut self) {
        let _ = self.0.kill();
    }
}

impl Install {
    /// Another git + build server. The one of the test gives it the lock of `data`, and then its queue must not run.
    pub fn other_server(&self) -> Other {
        self.other_server_with(&env::var_os("PATH").unwrap())
    }

    /// `other_server` with the variable `PATH` `path`.
    fn other_server_with(&self, path: &OsStr) -> Other {
        self.git_build._data_lock.unlock().unwrap();
        let database = self.databases.url("052");
        let install = (self.fakes.at(""), &self.fakes.app, database);
        let mut other = Command::new(env::current_exe().unwrap());
        let test = "builds::tests::of_queue::a_server_to_stop";
        other.args(["--exact", test, "--ignored", "--nocapture"]);
        other.env("PATH", path).env(INSTALL, serde_json::to_string(&install).unwrap());
        Other(other.spawn().unwrap())
    }

    /// Ends a server with `SIGTERM`: how long it takes. The server of the test gets the lock of `data` again.
    pub async fn terminate(&self, mut other: Other) -> Duration {
        let start = Instant::now();
        other.terminate().await;
        let time = start.elapsed();
        until(SOON, "the end of the processes", async || processes(&self.work()).is_empty()).await;
        self.git_build._data_lock.try_lock().unwrap();
        time
    }

    /// The requests for speech from now on, after those that are taken.
    fn asked(&self) -> usize {
        let requests = self.fakes.shared.requests.lock().unwrap();
        requests.iter().filter(|one| one.starts_with("POST /speech")).count()
    }

    /// `SIGKILL` of a server: the system ends each process of its container. The server of the test gets the lock of
    /// `data` again.
    fn kill(&self, mut other: Other) {
        other.0.kill().unwrap();
        assert!(!other.0.wait().unwrap().success());
        let left = processes(&self.work());
        assert!(!left.is_empty());
        assert!(Command::new("kill").arg("-9").args(left).status().unwrap().success());
        self.git_build._data_lock.try_lock().unwrap();
    }

    /// The folder of the work folders. A server that starts removes it and makes it again: with no folder, no process runs in it.
    fn work(&self) -> PathBuf {
        self.git_build.config.builds_folder.canonicalize().unwrap().join("tmp")
    }

    /// Waits until the build `n` of `commit` runs the code of its video.
    async fn runs(&self, commit: &str, n: i64) {
        let id = self.build(commit, n).await;
        until(BUILT, "a build that runs the code of its video", async || {
            self.run(id).await.step.as_deref() == Some("build")
                && !processes(&self.work()).is_empty()
        })
        .await;
    }

    /// The agent of Ana calls the tool `name`: the text of the answer.
    async fn agent(&self, name: &str, input: Value) -> String {
        let (_, answer) = self.tool(name, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    }

    /// The run of the build `n` of `commit`.
    async fn run_at(&self, commit: &str, n: i64) -> Run {
        self.run(self.build(commit, n).await).await
    }

    /// The row of the build `n` of `commit`.
    async fn build_row(&self, commit: &str, n: i64) -> Build {
        build_of(&self.server, self.build(commit, n).await).await
    }

    /// Each run in the order of the rows: its commit, its number and its state.
    async fn states(&self) -> Vec<(String, i64, String)> {
        let rows = r#"SELECT "commit", (SELECT COUNT(*) FROM runs AS before WHERE before.task = runs.task AND before.id <= runs.id), state
               FROM builds JOIN runs USING (task) ORDER BY id"#;
        sqlx::query_as(rows).fetch_all(&self.server.store.database).await.unwrap()
    }
}

/// The process that `other_server` starts.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "other_server starts it"]
async fn a_server_to_stop() {
    let install = env::var(INSTALL).expect("the test that starts it gives the install");
    let (folder, fakes, database): (PathBuf, Url, Url) = serde_json::from_str(&install).unwrap();
    // The test asks it nothing. Its builds ask it for the speech.
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let config = git_config(&folder, &fakes, git_limits(), "052", database);
    let server = GitBuild::open(config, listener.local_addr().unwrap().port(), copy_urls(&folder))
        .await
        .unwrap();
    let checked = server.follow_git(None).await.unwrap();
    serve(&server, checked, listener).await.unwrap();
}

/// `a_killed_server_loses_no_build` has the start of the next server after a `SIGKILL`.
#[tokio::test(flavor = "multi_thread")]
async fn a_second_server_on_the_same_data_does_not_start() {
    let install = Install::new(4).await;
    let config = &install.server.config;
    let (folder, fakes) = (&install.fakes.at(""), &install.fakes.app);
    let second = git_config(folder, fakes, git_limits(), "052", config.database_url.clone());
    let data = second.data_folder.display().to_string();
    let error = GitBuild::open(second, 0, copy_urls(folder)).await.err().unwrap().to_string();
    let says = format!("another server of aula-cloud uses the folder {data}: stop it first");
    assert!(error.starts_with(&says), "{error}");
    let health = config.git_build_url.join("/health").unwrap();
    assert_eq!(install.http.get(health).send().await.unwrap().status(), 200);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_killed_server_loses_no_build() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    // One place and three builds. The first one has no end, and the others fail at once.
    let theme = install.fakes.files.insert("video-theme.ts".to_owned(), video_theme(SLOW)).unwrap();
    let first = install.push().await;
    install.fakes.files.insert("video-theme.ts".to_owned(), theme);
    install.narrator("aula/dora-pt");
    let second = install.push().await;
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let third = install.push().await;
    let row = |commit: &str, n: i64, state: &str| (commit.to_owned(), n, state.to_owned());
    let waiting = [row(&second, 1, "queued"), row(&third, 1, "queued")];

    let other = install.other_server();
    install.runs(&first, 1).await;
    // The log of a killed server can miss the lines of its last second.
    let id = install.build(&first, 1).await;
    let line = format!("commit {first} One");
    until(SOON, "the line of the commit in the log", async || {
        install.log(id).await.contains(&line)
    })
    .await;
    install.kill(other);

    // The next server ends the first build when it starts, and the next build is before the two others.
    let other = install.other_server();
    install.runs(&first, 2).await;
    let (state, error) = install.ended(id).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with(AGAIN), "{error}");
    let [b, c] = waiting;
    let expected = [row(&first, 1, "stopped"), b, c, row(&first, 2, "running")];
    assert_eq!(install.states().await, expected);

    // It is lost too: there is no third one, and the others run in their order.
    install.kill(other);
    install.start_queue();
    for commit in [&second, &third] {
        assert_eq!(install.ended(install.build(commit, 1).await).await.0, "Failed");
    }
    let (state, error) = install.ended(install.build(&first, 2).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Retry the run."), "{error}");
    let expected = [
        row(&first, 1, "stopped"),
        row(&second, 1, "failed"),
        row(&third, 1, "failed"),
        row(&first, 2, "stopped"),
    ];
    assert_eq!(install.states().await, expected);
    let order = r#"SELECT "commit" FROM builds JOIN runs USING (task) WHERE NOT by_server ORDER BY started_at"#;
    let order: Vec<String> =
        sqlx::query_scalar(order).fetch_all(&install.server.store.database).await.unwrap();
    assert_eq!(order, [first.clone(), second, third]);
    // The log of the first build has the lines from before the end of its server, then why it ended.
    install.kept_logs().await;
    let lines = install.server.log(id, 0).await.unwrap().0;
    let texts: Vec<_> = lines.iter().filter_map(|line| line.text.as_deref()).collect();
    let start = ["the run has a place to run", &line];
    assert!(texts.windows(2).any(|two| two == start), "{texts:?}");
    let last = lines.last().unwrap();
    assert_eq!(last.level, Some(LogLevel::Error));
    assert!(last.text.as_deref().unwrap().contains("the server stopped"));

    // The person has the fourth build of the hour: the one that the queue made does not count, and has no activity.
    install.stop_queue().await;
    assert_eq!(install.activity().await.len(), 3);
    install.retry(&first).await.unwrap();
    assert_eq!(install.states().await.pop(), Some(row(&first, 3, "queued")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_leaves_its_build_at_the_top_of_the_queue() {
    let mut install = Install::new(3).await;
    install.stop_queue().await;
    let theme = install.fakes.files.insert("video-theme.ts".to_owned(), video_theme(SLOW)).unwrap();
    let first = install.push().await;
    install.fakes.files.insert("video-theme.ts".to_owned(), theme);
    let second = install.push().await;
    for n in 1..=3 {
        let other = install.other_server();
        install.runs(&first, n).await;
        let time = install.terminate(other).await;
        assert!(time < Duration::from_secs(5), "{time:?}");
        let id = install.build(&first, n).await;
        let (state, error) = install.ended(id).await;
        assert_eq!(state, "Stopped");
        // It keeps the time of each step that ran.
        let steps = install.report(id).await.unwrap().steps.into_iter();
        let steps: Vec<_> = steps.map(|time| time.step).collect();
        assert_eq!(steps, ["queue", "git checkout", "npm ci", "aula program", "build"]);
        assert!(error.ends_with(AGAIN), "{error}");
        let waiting = install.server.queue().await.unwrap().into_iter();
        let waiting: Vec<_> = waiting.map(|one| (one.id, one.place)).collect();
        let next = [install.build(&first, n + 1).await, install.build(&second, 1).await];
        assert_eq!(waiting, [(next[0], Some(1)), (next[1], Some(2))]);
    }
    install.start_queue();
    install.runs(&first, 4).await;
    // The builds of the queue do not count for the limit of the person.
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let third = install.push().await;
    assert_eq!(install.states().await.pop(), Some((third, 1, "queued".to_owned())));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_does_not_wait_for_a_speech_server() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    install.fakes.shared.unspoken.send_replace(Some(("", None)));
    let commit = install.push().await;
    let other = install.other_server();
    // The program asks for the 3 sentences at the same time.
    until(BUILT, "3 requests for speech", async || install.asked() == 3).await;
    let time = install.terminate(other).await;
    assert!(time < SOON, "{time:?}");
    let states = [(commit.clone(), 1, "stopped".to_owned()), (commit, 2, "queued".to_owned())];
    assert_eq!(install.states().await, states);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_stops_starts_no_run() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    let commit = install.push().await;
    install.git_build.stopping.send_replace(true);
    install.start_queue();
    (&mut install.queue).await.unwrap();
    assert_eq!(install.states().await, [(commit, 1, "queued".to_owned())]);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_builds_start_in_the_order_of_their_places() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    // Each build fails at once.
    install.narrator("aula/dora-pt");
    let mut commits = Vec::new();
    for at in 0..3 {
        install.fakes.files.insert("push.txt".to_owned(), at.to_string());
        commits.push(install.push().await);
    }
    let [one, two, three] = &commits[..] else { unreachable!() };
    // The builds that wait, as the pages give them.
    let waiting = async || -> Vec<_> {
        let builds = install.server.queue().await.unwrap().into_iter();
        builds.filter_map(|build| Some((build.place?, build.commit.to_string()))).collect()
    };
    let expected = |builds: &[&String]| -> Vec<_> {
        (1..).zip(builds).map(|(place, commit)| (place, (*commit).clone())).collect()
    };
    assert_eq!(waiting().await, expected(&[one, two, three]));

    // A server that stopped in the second one left it so: its next build is at the top.
    let stopped = "UPDATE runs SET state = 'stopped', ended_at = now() WHERE id = $1";
    let next = "INSERT INTO runs (task, asked_by, platform, state, created_at, queued_at, moved_at, by_server)
                SELECT task, asked_by, platform, 'queued', now(), now(), now(), TRUE FROM runs WHERE id = $1";
    let first = install.build(two, 1).await;
    let database = &install.server.store.database;
    for change in [stopped, next] {
        sqlx::query(change).bind(first.key()).execute(database).await.unwrap();
    }
    assert_eq!(waiting().await, expected(&[two, one, three]));

    // A person moves two builds to the top: the newest move is the first one.
    let person = ana();
    let by = Actor::web(&person);
    for (commit, n) in [(two, 2), (three, 1)] {
        let run = install.run_at(commit, n).await;
        install.server.store.move_to_top(&run, by).await.unwrap();
    }
    // The build that the queue made does not count for the hour, also after the move: the person has one more.
    install.fakes.files.insert("push.txt".to_owned(), "3".to_owned());
    let four = &install.push().await;
    let places = expected(&[three, two, one, four]);
    assert_eq!(waiting().await, places);

    install.start_queue();
    for (commit, n) in [(three, 1), (two, 2), (one, 1), (four, 1)] {
        assert_eq!(install.ended(install.build(commit, n).await).await.0, "Failed");
    }
    let started = r#"SELECT "commit" FROM builds JOIN runs USING (task) WHERE started_at IS NOT NULL ORDER BY started_at"#;
    let started: Vec<String> =
        sqlx::query_scalar(started).fetch_all(&install.server.store.database).await.unwrap();
    let places: Vec<_> = places.into_iter().map(|(_, commit)| commit).collect();
    assert_eq!(started, places);

    // A build that does not wait does not move.
    let ended = install.run_at(one, 1).await;
    install.server.store.move_to_top(&ended, by).await.unwrap();
    let kinds = install.activity().await.into_iter().map(|(_, _, kind)| kind);
    assert_eq!(kinds.filter(|kind| kind == "runMovedToTop").count(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_whose_task_cannot_write_its_end_starts_again() {
    let mut install = Install::new(10).await;
    install.stop_queue().await;
    // Each build fails at once.
    install.narrator("aula/dora-pt");
    let commit = install.push().await;
    // The queue starts the build, and then its task cannot open the log.
    install.sql("ALTER TABLE run_log RENAME TO away").await;
    install.start_queue();
    let row = |n: i64, state: &str| (commit.clone(), n, state.to_owned());
    until(SOON, "the start of the build", async || install.states().await == [row(1, "running")])
        .await;
    sleep(Duration::from_secs(2)).await;
    assert_eq!(install.states().await, [row(1, "running")]);

    // The same server ends it when the database works again.
    install.sql("ALTER TABLE away RENAME TO run_log").await;
    let (state, error) = install.ended(install.build(&commit, 1).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with(AGAIN), "{error}");
    assert_eq!(install.ended(install.build(&commit, 2).await).await.0, "Failed");
    assert_eq!(install.states().await, [row(1, "stopped"), row(2, "failed")]);
}

/// The work passes, and its end cannot be written: the run gives nothing, and the next one makes the build.
#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_passed_and_has_no_end_starts_again() {
    let mut install = Install::new(10).await;
    install.fakes.shared.unspoken.send_replace(Some(("", None)));
    let commit = install.push().await;
    let first = install.build(&commit, 1).await;
    until(BUILT, "a request for speech", async || install.asked() > 0).await;
    install.fakes.files.insert("push.txt".to_owned(), "the next one".to_owned());
    let waits = install.push().await;
    install.sql("ALTER TABLE run_log RENAME TO away").await;
    install.fakes.shared.unspoken.send_replace(None);
    // The end of the work removes its folder.
    until(BUILT, "the end of the work", async || {
        fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    sleep(Duration::from_secs(2)).await;
    let row = |commit: &str, n: i64, state: &str| (commit.to_owned(), n, state.to_owned());
    // It keeps the one place.
    assert_eq!(install.states().await, [row(&commit, 1, "running"), row(&waits, 1, "queued")]);
    let sites = sqlx::query_scalar("SELECT COUNT(*) FROM builds WHERE site IS NOT NULL");
    let sites: i64 = sites.fetch_one(&install.server.store.database).await.unwrap();
    assert_eq!(sites, 0);

    install.sql("ALTER TABLE away RENAME TO run_log").await;
    let (state, error) = install.ended(first).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with(AGAIN), "{error}");
    assert_eq!(install.ended(install.build(&commit, 2).await).await.0, "Passed");
    assert_eq!(install.ended(install.build(&waits, 1).await).await.0, "Passed");
    let states = [row(&commit, 1, "stopped"), row(&waits, 1, "passed"), row(&commit, 2, "passed")];
    assert_eq!(install.states().await, states);
}

/// The server stops after a log is in the bucket and before its rows are gone.
#[tokio::test(flavor = "multi_thread")]
async fn a_log_that_moved_with_no_end_moves_again() {
    let mut install = Install::new(10).await;
    // The build fails at once.
    install.narrator("aula/dora-pt");
    let id = install.build(&install.push().await, 1).await;
    assert_eq!(install.ended(id).await.0, "Failed");
    install.kept_logs().await;
    install.stop_queue().await;
    let database = install.server.store.database.clone();
    let hash = async || -> Option<String> {
        let hash = sqlx::query_scalar("SELECT log FROM runs WHERE id = $1").bind(id.key());
        hash.fetch_one(&database).await.unwrap()
    };
    let (moved, text) = (hash().await, install.log(id).await);
    assert!(moved.is_some() && !text.is_empty());

    let lines = log::read(&install.server.store, id, 0).await.unwrap();
    let mut change = database.begin().await.unwrap();
    log::write(&mut change, id, lines).await.unwrap();
    sqlx::raw_sql("UPDATE runs SET log = NULL").execute(&mut *change).await.unwrap();
    change.commit().await.unwrap();
    install.start_queue();
    install.kept_logs().await;
    assert_eq!((hash().await, install.log(id).await), (moved, text));
}

/// The lines of one run cannot be written. The other runs start, show their lines and end.
#[tokio::test(flavor = "multi_thread")]
async fn a_run_with_an_error_at_each_look_does_not_stop_the_queue() {
    let two = 2.try_into().unwrap();
    let mut install =
        Install::with(limits(10), git_build::Limits { builds_at_once: two, ..git_limits() }).await;
    install.stop_queue().await;
    let good = install.fakes.files.insert("video-theme.ts".to_owned(), video_theme(SLOW)).unwrap();
    let bad = install.push().await;
    // From its first look, the queue can write no line of this run. `NOT VALID`: the row of the push stays.
    let run = install.build(&bad, 1).await.key();
    let check = format!("ALTER TABLE run_log ADD CHECK (run <> {run}) NOT VALID");
    let database = &install.server.store.database;
    sqlx::raw_sql(sqlx::AssertSqlSafe(check)).execute(database).await.unwrap();
    install.start_queue();
    until(BUILT, "the code of the video", async || !processes(&install.work()).is_empty()).await;

    install.fakes.shared.unspoken.send_replace(Some(("", None)));
    install.fakes.files.insert("video-theme.ts".to_owned(), good);
    let good = install.push().await;
    let id = install.build(&good, 1).await;
    until(BUILT, "the lines of the other build", async || {
        install.log(id).await.contains("spoke 0/3 sentences")
    })
    .await;
    install.fakes.shared.unspoken.send_replace(None);
    assert_eq!(install.ended(id).await, ("Passed".to_owned(), String::new()));
    install.kept_logs().await;
    let row = |commit: &str, state: &str| (commit.to_owned(), 1, state.to_owned());
    assert_eq!(install.states().await, [row(&bad, "running"), row(&good, "passed")]);
    // Its programs run, and no look wrote its step.
    assert!(!processes(&install.work()).is_empty());
    assert_eq!(install.build_row(&bad, 1).await.step, None);
}

/// Four builds wait, and two have a place.
#[tokio::test(flavor = "multi_thread")]
async fn a_build_that_waits_starts_when_another_one_ends() {
    let two = 2.try_into().unwrap();
    let mut install =
        Install::with(limits(10), git_build::Limits { builds_at_once: two, ..git_limits() }).await;
    install.stop_queue().await;
    let mut commits = Vec::new();
    for at in 0..4 {
        install.fakes.files.insert("push.txt".to_owned(), at.to_string());
        commits.push(install.push().await);
    }
    install.start_queue();
    for commit in &commits {
        assert_eq!(install.ended(install.build(commit, 1).await).await.0, "Passed");
    }
    // For each build, in the order of the starts: its commit, and how many ran at its start, with itself.
    let rows = r#"SELECT "commit", (SELECT COUNT(*) FROM runs AS other
                    WHERE other.started_at <= runs.started_at AND other.ended_at > runs.started_at)
                  FROM builds JOIN runs USING (task) ORDER BY started_at"#;
    let rows: Vec<(String, i64)> =
        sqlx::query_as(rows).fetch_all(&install.server.store.database).await.unwrap();
    let (started, at_once): (Vec<_>, Vec<_>) = rows.into_iter().unzip();
    assert_eq!((started, at_once), (commits, vec![1, 2, 2, 2]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_stops_and_retries_a_build() {
    // The person has four builds in the hour.
    let mut install = Install::new(4).await;
    install.sign_in().await;
    let theme = install.fakes.files.insert("video-theme.ts".to_owned(), video_theme(SLOW)).unwrap();
    let slow = install.push().await;
    install.runs(&slow, 1).await;
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let waits = install.push().await;

    let person = ana();
    let by = Actor::web(&person);
    let row = |commit: &str, n: i64, state: &str| (commit.to_owned(), n, state.to_owned());

    // A build that waits leaves the queue. The second stop does nothing.
    let one = install.build_row(&waits, 1).await;
    assert_eq!(one.place, Some(1));
    let run = install.run(one.run).await;
    for stopped in [true, false] {
        assert_eq!(install.server.store.stop(&run, by).await.unwrap(), stopped);
    }
    let stopped = install.build_row(&waits, 1).await;
    assert_eq!((stopped.place, stopped.stopped_by.as_deref()), (None, Some("ana@acme.com")));
    assert!(install.log(stopped.run).await.ends_with("a person stopped the run"));
    // The agent hears who stopped it.
    let (_, now) =
        install.tool("draft", json!({ "address": "acme/finance", "branch": "draft" })).await;
    let says = format!(
        "\n  stopped by ana@acme.com: do not call retry with run {} unless the person asks\n",
        stopped.run
    );
    assert!(now["content"][0]["text"].as_str().unwrap().contains(&says), "{now}");

    // It fails at once.
    install.fakes.files.insert("video-theme.ts".to_owned(), theme);
    install.narrator("aula/dora-pt");
    let last = install.push().await;

    // Stop, then Retry: the next run of the build is the last one of the queue.
    let before = processes(&install.work());
    let one = install.run_at(&slow, 1).await;
    let store = &install.server.store;
    assert!(store.stop(&one, by).await.unwrap());
    let next = install.retry(&slow).await.unwrap();
    assert_eq!(next, install.build(&slow, 2).await);
    assert_eq!(install.ended(install.build(&last, 1).await).await.0, "Failed");
    install.runs(&slow, 2).await;
    assert!(processes(&install.work()).iter().all(|process| !before.contains(process)));

    let two = install.run(next).await;
    // The stop of a build that runs leaves no process and no work folder.
    assert!(store.stop(&two, by).await.unwrap());
    until(SOON, "the end of the work of the build", async || {
        processes(&install.work()).is_empty() && fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    // An ended build stays as it is.
    let failed = install.run_at(&last, 1).await;
    assert!(!store.stop(&failed, by).await.unwrap());
    install.kept_logs().await;
    assert!(install.log(two.id).await.ends_with("a person stopped the run"));
    let expected = [
        row(&slow, 1, "stopped"),
        row(&waits, 1, "stopped"),
        row(&last, 1, "failed"),
        row(&slow, 2, "stopped"),
    ];
    assert_eq!(install.states().await, expected);
    let kinds: Vec<_> = install.activity().await.into_iter().map(|(_, _, kind)| kind).collect();
    let expected = [
        "draftCreated",
        "draftPushed",
        "runStopped",
        "draftPushed",
        "runStopped",
        "taskRetried",
        "runStopped",
    ];
    assert_eq!(kinds, expected);
}

/// Stop ends the programs of a run, also those that a program of it started, and the next run starts.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_stops_a_run_that_hangs_and_retries_it() {
    let calls = 20.try_into().unwrap();
    let mut install = Install::with(
        |settings: &mut Settings| {
            limits(4)(settings);
            settings.mcp_tool_calls_per_person_per_hour = calls;
        },
        git_limits(),
    )
    .await;
    install.sign_in().await;
    let good = install.push().await;
    let (state, error) = install.ended(install.build(&good, 1).await).await;
    assert_eq!(state, "Passed", "{error}");
    install.stop_queue().await;

    let programs = install.fakes.at("hangs");
    fs::create_dir(&programs).unwrap();
    fs::write(programs.join("ffmpeg"), HANGS).unwrap();
    fs::set_permissions(programs.join("ffmpeg"), Permissions::from_mode(0o755)).unwrap();
    let path = env::var_os("PATH").unwrap();
    let path = env::join_paths([programs].into_iter().chain(env::split_paths(&path))).unwrap();
    let other = install.other_server_with(&path);

    // The export: `aula`, its `ffmpeg`, and the program that `ffmpeg` started.
    let app = &install.server.config.app_url.url;
    let link = format!("{app}/acme/projects/finance/revisions/1/videos/one/draft");
    let options = json!({ "link": link });
    let asked = install.agent("export", options.clone()).await;
    let number = |text: &str, before: &str| -> i64 {
        text.split_once(before).unwrap().1.split([' ', '.']).next().unwrap().parse().unwrap()
    };
    let file = number(&asked, "), run ");
    let program = |process: &String| fs::read_to_string(format!("/proc/{process}/comm"));
    let hangs = async |install: &Install| {
        until(BUILT, "an ffmpeg that hangs", async || {
            let names: Vec<_> =
                processes(&install.work()).iter().filter_map(|one| program(one).ok()).collect();
            ["aula\n", "ffmpeg\n", "sleep\n"].iter().all(|one| names.iter().any(|name| name == one))
        })
        .await;
    };
    hangs(&install).await;
    let of_export = processes(&install.work());
    install.fakes.files.insert("video-theme.ts".to_owned(), video_theme(SLOW));
    let slow = install.push().await;
    let said = install.agent("stop", json!({ "run": file })).await;
    let title = "MP4 of The first video, One, Zoey, 1080p, 60 fps";
    let download = number(&asked, "download ");
    assert!(asked.starts_with(&format!("download {download} ({title}), run {file}. ")), "{asked}");
    assert_eq!(
        said,
        format!(
            "stopped: run {file} (download {download}). To do it again, call retry with {file}."
        )
    );

    // The next run starts: a build, whose code has no end.
    install.runs(&slow, 1).await;
    assert!(of_export.iter().all(|process| !fs::exists(format!("/proc/{process}")).unwrap()));
    let first = install.build(&slow, 1).await;
    let task = install.run(first).await.task;
    let name = task.name();
    let input = json!({ "run": first });
    let said = install.agent("retry", input.clone()).await;
    let why = format!("retry refused: run {first} makes {name} now");
    assert_eq!(said, why);
    let said = install.agent("stop", input.clone()).await;
    let again = format!("To do it again, call retry with {first}.");
    assert_eq!(said, format!("stopped: run {first} ({name}). {again}"));
    let said = install.agent("stop", input.clone()).await;
    let ended = format!("run {first} ended before: stopped, stopped by {ANA}. Nothing changed.");
    assert_eq!(said, ended);

    // Retry of the build and of the file answers at once, with the new run.
    let said = install.agent("retry", input).await;
    let next = number(&said, ", run ");
    let call = "For the videos or the errors, call draft with acme/finance and draft.";
    let says = format!("{task}, run {next}. {call}");
    assert!(next != first.key() && said == says, "{said}");
    install.runs(&slow, 2).await;
    let said = install.agent("stop", json!({ "run": next })).await;
    assert!(said.starts_with(&format!("stopped: run {next} (")), "{said}");
    until(SOON, "the end of the processes", async || processes(&install.work()).is_empty()).await;
    install.terminate(other).await;
    let said = install.agent("retry", json!({ "run": file })).await;
    let new = number(&said, ", run ");
    assert!(said.ends_with(&format!("For the link, call download with {download}.")), "{said}");
    // An equal request finds it.
    let asked = install.agent("export", options).await;
    assert!(asked.starts_with(&format!("download {download} ({title}), run {new}. ")), "{asked}");
    // A server that stops in the middle of the work starts a new run by itself, and it makes the same download.
    let other = install.other_server_with(&path);
    hangs(&install).await;
    install.terminate(other).await;
    let said = install.agent("run", json!({ "run": new })).await;
    assert!(said.contains(AGAIN), "{said}");
    let next = number(&said, "\nRun ");
    let said = install.agent("download", json!({ "id": download })).await;
    let waits = format!("download {download} is not ready: run {next} is queued. ");
    assert!(next > new && said.starts_with(&waits), "{said}");
    let activity = install.activity().await;
    let kinds =
        activity.iter().filter(|(_, _, kind)| kind.starts_with("run") || kind == "taskRetried");
    let kinds = kinds.map(|(person, platform, kind)| [&**person, platform, kind]);
    let of = |kind: &'static str| ["ana", "mcp", kind];
    let expected = [
        of("runStopped"),
        of("runStopped"),
        of("taskRetried"),
        of("runStopped"),
        of("taskRetried"),
    ];
    assert_eq!(kinds.collect::<Vec<_>>(), expected);
}
