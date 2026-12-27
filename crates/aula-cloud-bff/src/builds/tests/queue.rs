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
use aula_cloud_git_build::queue::start;
use aula_cloud_git_build::{GitBuild, serve};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::records::Build;
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::time::sleep;
use url::Url;

use super::support::{BUILT, SOON, processes, until, video};
use super::{Install, Limits, git_settings, limits};
use crate::builds::{move_to_top, restart, stop};
use crate::pages::tests::ana;

/// The variable that gives `a_server_to_stop` its install.
const INSTALL: &str = "AULA_CLOUD_TEST_INSTALL";
/// The code of a video that has no end.
pub const SLOW: &str = "let count = 0; while (count >= 0) count++;";

/// An `ffmpeg` that starts, and then hangs with a program that it started.
const HANGS: &str = "#!/bin/sh
[ \"$1\" = -version ] && exit
sleep 60 &
wait
";

/// A second process on the volumes of an install: its git + build server.
struct Other(Child);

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
    fn other_server(&self) -> Other {
        self.other_server_with(&env::var_os("PATH").unwrap())
    }

    /// `other_server` with the variable `PATH` `path`.
    fn other_server_with(&self, path: &OsStr) -> Other {
        self.git_build._data_lock.unlock().unwrap();
        let port = self.server.settings.app_url.root.port().unwrap();
        let database = self.databases.url("052");
        let fakes = &self.fakes.install.app;
        let install = (self.fakes.at(""), fakes, port, database, &self.bucket.0);
        let mut other = Command::new(env::current_exe().unwrap());
        let test = "builds::tests::of_queue::a_server_to_stop";
        other.args(["--exact", test, "--ignored", "--nocapture"]);
        other.env("PATH", path).env(INSTALL, serde_json::to_string(&install).unwrap());
        Other(other.spawn().unwrap())
    }

    /// Ends a server with `SIGTERM`: how long it takes. The server of the test gets the lock of `data` again.
    async fn terminate(&self, mut other: Other) -> Duration {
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

    /// The folder of the work folders.
    fn work(&self) -> PathBuf {
        self.git_build.settings.builds_folder.join("tmp").canonicalize().unwrap()
    }

    /// Waits until the build `n` of `commit` runs the code of its video.
    async fn runs(&self, commit: &str, n: i64) {
        let id = self.build(commit, n).await;
        until(BUILT, "a build that runs the code of its video", async || {
            let build = self.server.store.build(&id).await.unwrap();
            build.is_some_and(|build| build.step.as_deref() == Some("check"))
                && !processes(&self.work()).is_empty()
        })
        .await;
    }

    /// The agent of Ana calls the tool `name`: the text of the answer.
    async fn agent(&self, name: &str, input: Value) -> String {
        let (_, answer) = self.tool(name, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    }

    /// The row of the build `n` of `commit`.
    async fn build_row(&self, commit: &str, n: i64) -> Build {
        self.server.store.build(&self.build(commit, n).await).await.unwrap().unwrap()
    }

    pub async fn stop_queue(&mut self) {
        self.queue.abort();
        assert!((&mut self.queue).await.unwrap_err().is_cancelled());
    }

    /// Each build in the order of the rows: its commit, its number and its state.
    async fn states(&self) -> Vec<(String, i64, String)> {
        let rows =
            r#"SELECT "commit", n, state FROM builds JOIN jobs ON id = job ORDER BY created_at"#;
        sqlx::query_as(rows).fetch_all(&self.server.store.database).await.unwrap()
    }
}

/// The process that `other_server` starts.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "other_server starts it"]
async fn a_server_to_stop() {
    let install = env::var(INSTALL).expect("the test that starts it gives the install");
    let (folder, fakes, port, database, bucket): (PathBuf, Url, u16, Url, String) =
        serde_json::from_str(&install).unwrap();
    // The test asks it nothing. Its builds ask it for the speech.
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let settings = git_settings(&folder, &fakes, limits(4), "052", port, database, &bucket);
    let server = GitBuild::open(settings, listener.local_addr().unwrap().port()).await.unwrap();
    let checked = server.follow_git(None).await.unwrap();
    serve(&server, checked, listener).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_killed_server_loses_no_build() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    // One place and three builds. The first one has no end, and the others fail at once.
    let index = install.fakes.files.insert("index.ts".to_owned(), video(SLOW)).unwrap();
    let first = install.push().await;
    install.fakes.files.insert("index.ts".to_owned(), index);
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
        install.log(&id).await.contains(&line)
    })
    .await;
    install.kill(other);

    // The next server ends the first build when it starts, and the next build is before the two others.
    let other = install.other_server();
    install.runs(&first, 2).await;
    let (state, error) = install.ended(&id).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Build 2 of the commit starts by itself."), "{error}");
    let [b, c] = waiting;
    let expected = [row(&first, 1, "stopped"), b, c, row(&first, 2, "running")];
    assert_eq!(install.states().await, expected);

    // It is lost too: there is no third one, and the others run in their order.
    install.kill(other);
    install.queue = start(&install.git_build).await;
    for commit in [&second, &third] {
        assert_eq!(install.ended(&install.build(commit, 1).await).await.0, "Failed");
    }
    let (state, error) = install.ended(&install.build(&first, 2).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Retry the build."), "{error}");
    let expected = [
        row(&first, 1, "stopped"),
        row(&second, 1, "failed"),
        row(&third, 1, "failed"),
        row(&first, 2, "stopped"),
    ];
    assert_eq!(install.states().await, expected);
    let order =
        r#"SELECT "commit" FROM builds JOIN jobs ON id = job WHERE n = 1 ORDER BY started_at"#;
    let order: Vec<String> =
        sqlx::query_scalar(order).fetch_all(&install.server.store.database).await.unwrap();
    assert_eq!(order, [first.clone(), second, third]);
    // The log of the first build has the lines from before the end of its server, then why it ended.
    install.kept_logs().await;
    let lines = install.server.log(&id, 0).await.unwrap().0;
    let texts: Vec<_> = lines.iter().filter_map(|line| line.text.as_deref()).collect();
    let start = ["the build has a place to run", &line];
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
    let index = install.fakes.files.insert("index.ts".to_owned(), video(SLOW)).unwrap();
    let first = install.push().await;
    install.fakes.files.insert("index.ts".to_owned(), index);
    let second = install.push().await;
    for n in 1..=3 {
        let other = install.other_server();
        install.runs(&first, n).await;
        let time = install.terminate(other).await;
        assert!(time < Duration::from_secs(5), "{time:?}");
        let id = install.build(&first, n).await;
        let (state, error) = install.ended(&id).await;
        assert_eq!(state, "Stopped");
        // It keeps the time of each step that ran.
        let steps = install.result(&id).await.unwrap().steps.into_iter();
        let steps: Vec<_> = steps.map(|time| time.step).collect();
        assert_eq!(steps, ["queue", "git checkout", "npm ci", "aula program", "check"]);
        let next = format!("Build {} of the commit starts by itself.", n + 1);
        assert!(error.ends_with(&next), "{error}");
        let waiting = install.server.queue().await.unwrap().into_iter();
        let waiting: Vec<_> = waiting.map(|one| (one.commit, one.n, one.place)).collect();
        assert_eq!(waiting, [(first.clone(), n + 1, Some(1)), (second.clone(), 1, Some(2))]);
    }
    install.queue = start(&install.git_build).await;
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
async fn a_stopped_server_answers_a_call_that_waits_for_a_build() {
    let mut install = Install::new(4).await;
    install.sign_in().await;
    install.stop_queue().await;
    let commit = install.push().await;
    install
        .sql("UPDATE jobs SET state = 'stopped', ended_at = now(); UPDATE builds SET result = 'none'")
        .await;
    let retry = install.tool("retry", json!({ "build": format!("acme/finance@{commit}/1") }));
    let next = install.build(&commit, 2).await;
    let stop = async {
        until(SOON, "the row of the next build", async || {
            install.server.store.build(&next).await.unwrap().is_some()
        })
        .await;
        install.server.stopping.send_replace(true);
        Instant::now()
    };
    let ((status, answer), stopped) = tokio::join!(retry, stop);
    let time = stopped.elapsed();
    assert_eq!(status, 200, "{answer}");
    let says = format!("the build acme/finance@{commit}/2 did not end, and this app stops");
    assert!(answer["content"][0]["text"].as_str().unwrap().starts_with(&says), "{answer}");
    assert!(time < Duration::from_secs(5), "{time:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_builds_start_in_the_order_of_their_places() {
    let mut install = Install::new(4).await;
    install.occupy().await;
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
        builds.filter_map(|build| Some((build.place?, build.commit, build.n))).collect()
    };
    let expected = |builds: &[(&String, i64)]| -> Vec<_> {
        (1..).zip(builds).map(|(place, (commit, n))| (place, (*commit).clone(), *n)).collect()
    };
    assert_eq!(waiting().await, expected(&[(one, 1), (two, 1), (three, 1)]));

    // A server that stopped in the second one left it so: its next build is at the top.
    let stopped = "UPDATE jobs SET state = 'stopped', ended_at = now() WHERE id = $1";
    let next = r#"WITH next AS (
                    INSERT INTO jobs (id, kind, project, asked_by, platform, state, created_at, queued_at, moved_at, by_queue)
                    SELECT $2, kind, project, asked_by, platform, 'queued', now(), now(), now(), TRUE FROM jobs WHERE id = $1
                  )
                  INSERT INTO builds (job, branch, "commit", subject, n)
                  SELECT $2, branch, "commit", subject, 2 FROM builds WHERE job = $1"#;
    let first = install.build(two, 1).await;
    let database = &install.server.store.database;
    sqlx::query(stopped).bind(first.key()).execute(database).await.unwrap();
    let id = install.build(two, 2).await;
    sqlx::query(next).bind(first.key()).bind(id.key()).execute(database).await.unwrap();
    assert_eq!(waiting().await, expected(&[(two, 2), (one, 1), (three, 1)]));

    // A person moves two builds to the top: the newest move is the first one.
    let person = ana();
    let by = Actor::web(&person);
    for (commit, n) in [(two, 2), (three, 1)] {
        let build = install.build_row(commit, n).await;
        move_to_top(&install.server, &build, by).await.unwrap();
    }
    // The build that the queue made does not count for the hour, also after the move: the person has one more.
    install.fakes.files.insert("push.txt".to_owned(), "3".to_owned());
    let four = &install.push().await;
    let places = expected(&[(three, 1), (two, 2), (one, 1), (four, 1)]);
    assert_eq!(waiting().await, places);

    install.free().await;
    for (_, commit, n) in &places {
        assert_eq!(install.ended(&install.build(commit, *n).await).await.0, "Failed");
    }
    let started = r#"SELECT "commit", n FROM builds JOIN jobs ON id = job WHERE started_at IS NOT NULL ORDER BY started_at"#;
    let started: Vec<(String, i64)> =
        sqlx::query_as(started).fetch_all(&install.server.store.database).await.unwrap();
    let places: Vec<_> = places.into_iter().map(|(_, commit, n)| (commit, n)).collect();
    assert_eq!(started, places);

    // A build that does not wait does not move.
    let ended = install.build_row(one, 1).await;
    move_to_top(&install.server, &ended, by).await.unwrap();
    let kinds = install.activity().await.into_iter().map(|(_, _, kind)| kind);
    assert_eq!(kinds.filter(|kind| kind == "buildMovedToTop").count(), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_whose_task_cannot_write_its_end_starts_again() {
    let mut install = Install::new(10).await;
    install.occupy().await;
    // Each build fails at once.
    install.narrator("aula/dora-pt");
    let commit = install.push().await;
    // The queue starts the build, and then its task cannot open the log.
    install.sql("ALTER TABLE job_log RENAME TO away").await;
    install.free().await;
    let row = |n: i64, state: &str| (commit.clone(), n, state.to_owned());
    until(SOON, "the start of the build", async || install.states().await == [row(1, "running")])
        .await;
    sleep(Duration::from_secs(2)).await;
    assert_eq!(install.states().await, [row(1, "running")]);

    // The same server ends it when the database works again.
    install.sql("ALTER TABLE away RENAME TO job_log").await;
    let (state, error) = install.ended(&install.build(&commit, 1).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Build 2 of the commit starts by itself."), "{error}");
    assert_eq!(install.ended(&install.build(&commit, 2).await).await.0, "Failed");
    assert_eq!(install.states().await, [row(1, "stopped"), row(2, "failed")]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_person_stops_and_restarts_a_build() {
    // The person has four builds in the hour.
    let mut install = Install::new(4).await;
    install.sign_in().await;
    let index = install.fakes.files.insert("index.ts".to_owned(), video(SLOW)).unwrap();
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
    for _ in 0..2 {
        stop(&install.server, &one, by).await.unwrap();
    }
    let stopped = install.build_row(&waits, 1).await;
    assert_eq!((stopped.place, stopped.stopped_by.as_deref()), (None, Some("ana@acme.com")));
    assert!(install.log(&stopped.id).await.ends_with("a person stopped the build"));
    // The agent hears who stopped it.
    let (_, list) = install.tool("list", json!({})).await;
    let says = "the build was stopped by ana@acme.com: do not retry it unless the person asks";
    assert!(list["content"][0]["text"].as_str().unwrap().contains(says), "{list}");

    // It fails at once.
    install.fakes.files.insert("index.ts".to_owned(), index);
    install.narrator("aula/dora-pt");
    let last = install.push().await;

    // A restart stops the build that runs, and its next build is the last one of the queue.
    let before = processes(&install.work());
    let one = install.build_row(&slow, 1).await;
    let project = install.project().await;
    let next = restart(&install.server, &project, &one, by).await.unwrap().unwrap();
    assert_eq!(next, install.build(&slow, 2).await);
    assert_eq!(install.ended(&install.build(&last, 1).await).await.0, "Failed");
    install.runs(&slow, 2).await;
    assert!(processes(&install.work()).iter().all(|process| !before.contains(process)));

    // The hour of the person is full: the build that runs continues.
    let two = install.build_row(&slow, 2).await;
    let why = restart(&install.server, &project, &two, by).await.unwrap().unwrap_err();
    assert!(why.starts_with("Build limit reached: 4 builds"), "{why}");
    assert!(why.ends_with("Build 2 continues."), "{why}");
    assert_eq!(install.states().await.pop(), Some(row(&slow, 2, "running")));

    // The stop of a build that runs leaves no process and no work folder.
    stop(&install.server, &two, by).await.unwrap();
    until(SOON, "the end of the work of the build", async || {
        processes(&install.work()).is_empty() && fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    // An ended build stays as it is.
    let failed = install.build_row(&last, 1).await;
    stop(&install.server, &failed, by).await.unwrap();
    let why = restart(&install.server, &project, &failed, by).await.unwrap().unwrap_err();
    assert_eq!(why, "this build ended: load its page again");
    install.kept_logs().await;
    assert!(install.log(&two.id).await.ends_with("a person stopped the build"));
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
        "buildStopped",
        "draftPushed",
        "buildStopped",
        "buildRetried",
        "buildStopped",
    ];
    assert_eq!(kinds, expected);
}

/// Stop ends the programs of a job, also those that a program of it started, and the next job starts.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_stops_a_job_that_hangs_and_retries_it() {
    let calls = 20.try_into().unwrap();
    let mut install =
        Install::with(Limits { mcp_tool_calls_per_person_per_hour: calls, ..limits(4) }).await;
    install.sign_in().await;
    let good = install.push().await;
    let (state, error) = install.ended(&install.build(&good, 1).await).await;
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
    let options = json!({ "address": "acme/finance", "video": "one", "commit": good });
    let asked = install.agent("export", options.clone()).await;
    let file = asked.split_once("the file ").unwrap().1.split(' ').next().unwrap().to_owned();
    let name = |process: &String| fs::read_to_string(format!("/proc/{process}/comm"));
    until(BUILT, "an ffmpeg that hangs", async || {
        let names: Vec<_> =
            processes(&install.work()).iter().filter_map(|one| name(one).ok()).collect();
        ["aula\n", "ffmpeg\n", "sleep\n"].iter().all(|one| names.iter().any(|name| name == one))
    })
    .await;
    let of_export = processes(&install.work());
    install.fakes.files.insert("index.ts".to_owned(), video(SLOW));
    let slow = install.push().await;
    let said = install.agent("stop", json!({ "id": file })).await;
    assert!(said.starts_with(&format!("stopped: the file {file} (")), "{said}");

    // The next job starts: a build, whose code has no end.
    install.runs(&slow, 1).await;
    assert!(of_export.iter().all(|process| !fs::exists(format!("/proc/{process}")).unwrap()));
    let build = |n: i64| json!({ "id": format!("acme/finance@{slow}/{n}") });
    let said = install.agent("stop", build(1)).await;
    assert!(said.starts_with(&format!("stopped: the build acme/finance@{slow}/1.")), "{said}");
    let said = install.agent("stop", build(1)).await;
    let ended = "ended before, with the state stopped by ana@acme.com";
    assert_eq!(said, format!("nothing changed: the build acme/finance@{slow}/1 {ended}"));

    // Retry works after the stop, and so does a new request for the file. Retry answers at the end of the build.
    let retry = install.agent("retry", json!({ "build": format!("acme/finance@{slow}/1") }));
    let stop = async {
        until(SOON, "the row of the next build", async || install.states().await.len() == 3).await;
        install.runs(&slow, 2).await;
        install.agent("stop", build(2)).await
    };
    let (retried, _) = tokio::join!(retry, stop);
    assert!(retried.contains("was stopped by ana@acme.com"), "{retried}");
    until(SOON, "the end of the processes", async || processes(&install.work()).is_empty()).await;
    install.terminate(other).await;
    let asked = install.agent("export", options).await;
    assert!(asked.starts_with("waits: the file ") && !asked.contains(&file), "{asked}");
    let activity = install.activity().await;
    let stops = activity.iter().filter(|(_, _, kind)| kind == "buildStopped");
    let by_agent = stops.map(|(person, platform, _)| (&**person, &**platform)).collect::<Vec<_>>();
    assert_eq!(by_agent, [("ana", "mcp"); 2]);
}
