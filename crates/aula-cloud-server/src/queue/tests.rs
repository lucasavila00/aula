//! The queue with real builds. `builds/tests.rs` has the install.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use serde_json::json;
use tokio::time::sleep;
use url::Url;

use super::{Lock, hold, move_to_top, pause, resume, show, start};
use crate::activity::Actor;
use crate::builds::tests::support::{processes, until, video};
use crate::builds::tests::{Install, settings, web_app};
use crate::builds::{restart, stop};
use crate::log::Log;
use crate::pages::tests::ana;
use crate::records::{Build, BuildId};
use crate::serve;
use crate::server::Server;

/// The variable that gives `a_server_to_stop` its install.
const INSTALL: &str = "AULA_CLOUD_TEST_INSTALL";
/// The code of a video whose build runs for some minutes.
const SLOW: &str = "const end = Date.now() + 200000; while (Date.now() < end);";

/// A second process on the volumes of an install: its server, at the same port.
struct Other(Child);

impl Other {
    /// `SIGTERM`, two times, and the end of the process.
    async fn terminate(&mut self) {
        for _ in 0..2 {
            let id = self.0.id().to_string();
            assert!(Command::new("kill").arg("-TERM").arg(id).status().unwrap().success());
            sleep(Duration::from_millis(100)).await;
        }
        while self.0.try_wait().unwrap().is_none() {
            sleep(Duration::from_millis(20)).await;
        }
        assert!(self.0.wait().unwrap().success());
    }
}

impl Drop for Other {
    fn drop(&mut self) {
        let _ = self.0.kill();
    }
}

impl Install {
    /// The server of the test gives it its port and the lock of `data`, and then only reads the rows.
    async fn other_server(&mut self) -> Other {
        self.close().await;
        self.server._data_lock.unlock().unwrap();
        let port = self.server.settings.app.root.port().unwrap();
        let database = self.databases.url("052");
        let fakes = &self.fakes.install.app;
        let install = (self.fakes.at(""), fakes, port, database, &self.bucket.0);
        let mut other = Command::new(env::current_exe().unwrap());
        other.args(["--exact", "queue::tests::a_server_to_stop", "--ignored", "--nocapture"]);
        other.env(INSTALL, serde_json::to_string(&install).unwrap());
        Other(other.spawn().unwrap())
    }

    /// Ends a server with `SIGTERM`: how long it takes. The server of the test gets the lock of `data` and the port again.
    async fn terminate(&mut self, mut other: Other) -> Duration {
        let start = Instant::now();
        other.terminate().await;
        let time = start.elapsed();
        until(async || processes(&self.work()).is_empty()).await;
        self.server._data_lock.try_lock().unwrap();
        self.listen().await;
        time
    }

    /// How many sentences the store has.
    fn stored(&self) -> usize {
        let stored = self.server.settings.builds.join("files/aula-speech");
        fs::read_dir(stored).map_or(0, Iterator::count)
    }

    /// The requests for speech from now on, after those that are taken.
    fn asked(&self) -> usize {
        let requests = self.fakes.shared.requests.lock().unwrap();
        requests.iter().filter(|one| one.starts_with("POST /speech")).count()
    }

    /// A site of `count` sentences: those of the chapter, its heading and the title of the video.
    fn sentences(&mut self, count: usize) {
        let says = "    say`Vello draws a square.`,\n";
        let one = |at: usize| format!("    say`Vello draws the square {at}.`,\n");
        let chapter = &self.fakes.files["chapter.ts"];
        assert!(chapter.contains(says));
        let chapter = chapter.replace(says, &(1..=count - 2).map(one).collect::<String>());
        self.fakes.files.insert("chapter.ts".to_owned(), chapter);
    }

    /// `SIGKILL` of a server: the system ends each process of its container. The server of the test gets the lock of
    /// `data` and the port again.
    async fn kill(&mut self, mut other: Other) {
        other.0.kill().unwrap();
        assert!(!other.0.wait().unwrap().success());
        let left = processes(&self.work());
        assert!(!left.is_empty());
        assert!(Command::new("kill").arg("-9").args(left).status().unwrap().success());
        self.server._data_lock.try_lock().unwrap();
        self.listen().await;
    }

    /// The folder of the work folders.
    fn work(&self) -> PathBuf {
        self.server.settings.builds.join("tmp").canonicalize().unwrap()
    }

    /// Waits until the build `n` of `commit` runs the code of its video.
    async fn runs(&self, commit: &str, n: i64) {
        let id = self.build(commit, n).await;
        until(async || {
            let build = self.server.build(&id).await.unwrap();
            build.is_some_and(|build| build.step.as_deref() == Some("aula build"))
                && !processes(&self.work()).is_empty()
        })
        .await;
    }

    /// The row of the build `n` of `commit`.
    async fn build_row(&self, commit: &str, n: i64) -> Build {
        self.server.build(&self.build(commit, n).await).await.unwrap().unwrap()
    }

    async fn stop_queue(&mut self) {
        self.queue.abort();
        assert!((&mut self.queue).await.unwrap_err().is_cancelled());
    }

    /// Each build in the order of the rows: its commit, its number and its state.
    async fn states(&self) -> Vec<(String, i64, String)> {
        let rows = r#"SELECT "commit", n, state FROM builds ORDER BY created_at"#;
        sqlx::query_as(rows).fetch_all(&self.server.database).await.unwrap()
    }
}

const EXPIRE: &str = "UPDATE builds SET lock_until = '2026-01-01' WHERE state = 'running'";

/// The process that `other_server` starts.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "other_server starts it"]
async fn a_server_to_stop() {
    let install = env::var(INSTALL).expect("the test that starts it gives the install");
    let (folder, fakes, port, database, bucket): (PathBuf, Url, u16, Url, String) =
        serde_json::from_str(&install).unwrap();
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap();
    let server =
        Server::open(settings(&folder, &fakes, 4, "052", port, database, &bucket), web_app())
            .await
            .unwrap();
    serve(&server, listener).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_killed_server_loses_no_build() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    // One place and three builds. The first one runs for some minutes, and the others fail at once.
    let index = install.fakes.files.insert("index.ts".to_owned(), video(SLOW)).unwrap();
    let first = install.push().await;
    install.fakes.files.insert("index.ts".to_owned(), index);
    install.narrator("phonon/debora");
    let second = install.push().await;
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let third = install.push().await;
    let row = |commit: &str, n: i64, state: &str| (commit.to_owned(), n, state.to_owned());
    let waiting = [row(&second, 1, "queued"), row(&third, 1, "queued")];

    let other = install.other_server().await;
    install.runs(&first, 1).await;
    install.kill(other).await;

    // The next server waits for the lock of the first one.
    install.queue = start(&install.server);
    sleep(Duration::from_millis(500)).await;
    let [b, c] = waiting.clone();
    assert_eq!(install.states().await, [row(&first, 1, "running"), b, c]);
    install.stop_queue().await;

    // After the lock expired, the first build ends, and its next one is before the two others.
    install.sql(EXPIRE).await;
    let other = install.other_server().await;
    install.runs(&first, 2).await;
    let (state, error) = install.ended(&install.build(&first, 1).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Build 2 of the commit starts by itself."), "{error}");
    let [b, c] = waiting;
    let expected = [row(&first, 1, "stopped"), b, c, row(&first, 2, "running")];
    assert_eq!(install.states().await, expected);

    // It is lost too: there is no third one, and the others run in their order.
    install.kill(other).await;
    install.sql(EXPIRE).await;
    install.queue = start(&install.server);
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
    let order = r#"SELECT "commit" FROM builds WHERE n = 1 ORDER BY started_at"#;
    let order: Vec<String> =
        sqlx::query_scalar(order).fetch_all(&install.server.database).await.unwrap();
    assert_eq!(order, [first.clone(), second, third]);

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
        let other = install.other_server().await;
        install.runs(&first, n).await;
        let time = install.terminate(other).await;
        assert!(time < Duration::from_secs(5), "{time:?}");
        let (state, error) = install.ended(&install.build(&first, n).await).await;
        assert_eq!(state, "Stopped");
        let next = format!("Build {} of the commit starts by itself.", n + 1);
        assert!(error.ends_with(&next), "{error}");
        let waiting = install.server.queue().await.unwrap().into_iter();
        let waiting: Vec<_> = waiting.map(|one| (one.commit, one.n, one.place)).collect();
        assert_eq!(waiting, [(first.clone(), n + 1, Some(1)), (second.clone(), 1, Some(2))]);
    }
    install.queue = start(&install.server);
    install.runs(&first, 4).await;
    // The builds of the queue do not count for the limit of the person.
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let third = install.push().await;
    assert_eq!(install.states().await.pop(), Some((third, 1, "queued".to_owned())));
}

/// The narration of `count` sentences by `voice`, which `during` waits for, in a server that gets `SIGTERM`: how many
/// sentences the store has. The next build makes only the others.
async fn stopped_narration(voice: &str, count: usize, during: impl AsyncFn(&Install)) -> usize {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    install.narrator(voice);
    install.sentences(count);
    let commit = install.push().await;
    let other = install.other_server().await;
    during(&install).await;
    let time = install.terminate(other).await;
    assert!(time < Duration::from_secs(15), "{time:?}");
    let (stored, asked) = (install.stored(), install.asked());
    assert_eq!(install.ended(&install.build(&commit, 1).await).await.0, "Stopped");
    install.queue = start(&install.server);
    let next = install.build(&commit, 2).await;
    let (state, error) = install.ended(&next).await;
    let log = install.log(&next).await;
    assert_eq!(state, "Passed", "{error}\n{log}");
    let new = count - stored;
    assert!(
        log.contains(&format!("{count} sentences: {new} to make, {stored} on the server")),
        "{log}"
    );
    assert_eq!(install.stored(), count);
    if asked > 0 {
        assert_eq!((asked, install.asked()), (stored, count));
    }
    stored
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_keeps_the_sentences_that_the_speech_server_makes() {
    let stored = stopped_narration("phonon/zoey", 10, async |install| {
        let unspoken = install.fakes.shared.unspoken.clone();
        unspoken.send_replace(Some(("", None)));
        // The program asks for 8 sentences at the same time.
        until(async || install.asked() == 8).await;
        tokio::spawn(async move {
            sleep(Duration::from_secs(1)).await;
            unspoken.send_replace(None);
        });
    });
    assert_eq!(stored.await, 8);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_keeps_the_sentences_that_the_engine_makes() {
    const COUNT: usize = 20;
    let stored = stopped_narration("aula/george", COUNT, async |install| {
        // The first file with the name of a hash.
        until(async || {
            let folders = fs::read_dir(install.work()).unwrap().flatten();
            let files = folders.filter_map(|folder| fs::read_dir(folder.path()).ok()).flatten();
            files.flatten().any(|file| file.file_name().len() == 64)
        })
        .await;
    });
    let stored = stored.await;
    assert!((1..COUNT).contains(&stored), "{stored}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_waits_20_seconds_for_a_speech_server() {
    let mut install = Install::new(4).await;
    install.stop_queue().await;
    install.fakes.shared.unspoken.send_replace(Some(("", None)));
    let commit = install.push().await;
    let other = install.other_server().await;
    // The program asks for the 3 sentences at the same time.
    until(async || install.asked() == 3).await;
    let time = install.terminate(other).await.as_secs();
    // Kubernetes gives 30 seconds.
    assert!((20..30).contains(&time), "{time}");
    let states = [(commit.clone(), 1, "stopped".to_owned()), (commit, 2, "queued".to_owned())];
    assert_eq!(install.states().await, states);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_server_answers_a_call_that_waits_for_a_build() {
    let mut install = Install::new(4).await;
    install.sign_in().await;
    install.stop_queue().await;
    let commit = install.push().await;
    install.sql("UPDATE builds SET state = 'stopped'").await;
    // The other server has one place.
    install.fakes.files.insert("index.ts".to_owned(), video(SLOW));
    let slow = install.push().await;
    let other = install.other_server().await;
    install.runs(&slow, 1).await;
    let retry = install.tool("retry", json!({ "build": format!("finance@{commit}/1") }));
    let next = install.build(&commit, 2).await;
    let (mut other, start) = (other, Instant::now());
    let stop = async {
        until(async || install.server.build(&next).await.unwrap().is_some()).await;
        other.terminate().await;
    };
    let ((status, answer), ()) = tokio::join!(retry, stop);
    let time = start.elapsed();
    assert_eq!(status, 200, "{answer}");
    let says = format!("the build finance@{commit}/2 waits: the app stops");
    assert!(answer["content"][0]["text"].as_str().unwrap().starts_with(&says), "{answer}");
    assert!(time < Duration::from_secs(5), "{time:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_builds_start_in_the_order_of_their_places() {
    let mut install = Install::new(10).await;
    install.occupy().await;
    // Each build fails at once.
    install.narrator("phonon/debora");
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
    let expected = |builds: [(&String, i64); 3]| -> Vec<_> {
        (1..).zip(builds).map(|(place, (commit, n))| (place, commit.clone(), n)).collect()
    };
    assert_eq!(waiting().await, expected([(one, 1), (two, 1), (three, 1)]));

    // The second one ran and lost its lock: its next build is at the top.
    let lost = r#"UPDATE builds SET state = 'running', lock_token = 'lost', lock_until = '2026-01-01' WHERE "commit" = $1"#;
    sqlx::query(lost).bind(two).execute(&install.server.database).await.unwrap();
    install.server.queue.notify_one();
    install.ended(&install.build(two, 1).await).await;
    let places = expected([(two, 2), (one, 1), (three, 1)]);
    assert_eq!(waiting().await, places);

    install.free().await;
    for (_, commit, n) in &places {
        assert_eq!(install.ended(&install.build(commit, *n).await).await.0, "Failed");
    }
    let started =
        r#"SELECT "commit", n FROM builds WHERE started_at IS NOT NULL ORDER BY started_at"#;
    let started: Vec<(String, i64)> =
        sqlx::query_as(started).fetch_all(&install.server.database).await.unwrap();
    let places: Vec<_> = places.into_iter().map(|(_, commit, n)| (commit, n)).collect();
    assert_eq!(started, places);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_whose_lock_another_queue_took_ends_with_no_write() {
    let mut install = Install::new(10).await;
    install.fakes.files.insert("index.ts".to_owned(), video(SLOW));
    let commit = install.push().await;
    install.runs(&commit, 1).await;
    install.sql("UPDATE builds SET lock_token = 'other', lock_until = 'infinity'").await;
    install.server.queue.notify_one();
    until(async || {
        processes(&install.work()).is_empty() && fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    // The end of the queue waits for the task of the build.
    let id = install.build(&commit, 1).await;
    let row: (String, String, String, Option<String>) =
        sqlx::query_as("SELECT state, lock_token, lock_until::TEXT, ended_at::TEXT FROM builds")
            .fetch_one(&install.server.database)
            .await
            .unwrap();
    assert_eq!(row, ("running".to_owned(), "other".to_owned(), "infinity".to_owned(), None));
    assert!(install.result(&id).await.is_none());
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
    install.narrator("phonon/debora");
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
    until(async || {
        processes(&install.work()).is_empty() && fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    // An ended build stays as it is.
    let failed = install.build_row(&last, 1).await;
    stop(&install.server, &failed, by).await.unwrap();
    let why = restart(&install.server, &project, &failed, by).await.unwrap().unwrap_err();
    assert_eq!(why, "this build ended: load its page again");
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

#[tokio::test(flavor = "multi_thread")]
async fn a_paused_queue_starts_no_build() {
    let mut install = Install::new(3).await;
    install.sign_in().await;
    let person = ana();
    let by = Actor::web(&person);
    for _ in 0..2 {
        pause(&install.server, by).await.unwrap();
    }
    // Each build fails at once.
    install.narrator("phonon/debora");
    let first = install.push().await;
    install.fakes.files.insert("more.txt".to_owned(), String::new());
    let second = install.push().await;
    // The pause stays through a start of the queue.
    install.stop_queue().await;
    install.queue = start(&install.server);
    sleep(Duration::from_millis(500)).await;
    let row = |commit: &str, n: i64, state: &str| (commit.to_owned(), n, state.to_owned());
    let waiting = vec![row(&first, 1, "queued"), row(&second, 1, "queued")];
    assert_eq!(install.states().await, waiting);

    // A retry has its answer at once.
    install.sql("UPDATE builds SET state = 'failed' WHERE moved_at IS NULL AND n = 1").await;
    let build = json!({ "build": format!("finance@{first}/1") });
    let (_, answer) = install.tool("retry", build).await;
    let says = format!("the build finance@{first}/2 waits: ana@acme.com paused the queue.");
    assert!(answer["content"][0]["text"].as_str().unwrap().starts_with(&says), "{answer}");
    install.sql("UPDATE builds SET state = 'queued' WHERE n = 1").await;

    // The newest move is the first one. A build that the queue made does not count for the hour, also after a move.
    install.sql("UPDATE builds SET by_queue = TRUE WHERE n = 1").await;
    for commit in [&first, &second] {
        let build = install.build_row(commit, 1).await;
        move_to_top(&install.server, &build, by).await.unwrap();
    }
    let places = install.server.queue().await.unwrap().into_iter();
    let places: Vec<_> = places.map(|build| (build.commit, build.n)).collect();
    assert_eq!(places, [(second.clone(), 1), (first.clone(), 1), (first.clone(), 2)]);
    install.fakes.files.insert("more.txt".to_owned(), "3".to_owned());
    let third = install.push().await;
    assert_eq!(install.states().await.pop(), Some(row(&third, 1, "queued")));

    for _ in 0..2 {
        resume(&install.server, by).await.unwrap();
    }
    for (commit, n) in [(&second, 1), (&first, 1), (&first, 2), (&third, 1)] {
        assert_eq!(install.ended(&install.build(commit, n).await).await.0, "Failed");
    }
    let order = r#"SELECT "commit", n FROM builds ORDER BY started_at"#;
    let order: Vec<(String, i64)> =
        sqlx::query_as(order).fetch_all(&install.server.database).await.unwrap();
    assert_eq!(order, [(second, 1), (first.clone(), 1), (first.clone(), 2), (third, 1)]);

    // A build that does not wait does not move.
    let ended = install.build_row(&first, 2).await;
    move_to_top(&install.server, &ended, by).await.unwrap();
    let kinds: Vec<_> = install.activity().await.into_iter().map(|(_, _, kind)| kind).collect();
    let expected = [
        "queuePaused",
        "draftCreated",
        "draftPushed",
        "buildRetried",
        "buildMovedToTop",
        "buildMovedToTop",
        "draftPushed",
        "queueContinued",
    ];
    assert_eq!(kinds, expected);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lock_is_renewed_until_another_queue_takes_it() {
    let install = Install::new(10).await;
    install.occupy().await;
    let database = &install.server.database;
    let id: BuildId =
        sqlx::query_scalar("SELECT id FROM builds").fetch_one(database).await.unwrap();
    let row = async || -> (Option<String>, String) {
        sqlx::query_as("SELECT step, lock_until::TEXT FROM builds")
            .fetch_one(database)
            .await
            .unwrap()
    };
    let lock = Lock { id, token: "other".to_owned() };
    let mut log = Log::new();
    let news = log.news();
    let test = async {
        // Each renewal gives a later time.
        until(async || row().await.1 != "infinity").await;
        let first = row().await.1;
        until(async || row().await.1 > first).await;
        log.step("npm ci");
        log.line("one");
        until(async || row().await.0.as_deref() == Some("npm ci")).await;
        assert_eq!(install.log(&lock.id).await, "one");
        log.line("two");
        install.sql("UPDATE builds SET lock_token = 'a third one', lock_until = 'infinity'").await;
    };
    tokio::join!(hold(&install.server, &lock, &news), test);
    assert_eq!(row().await.1, "infinity");
    // With no lock, it writes nothing.
    log.line("three");
    assert!(!show(&install.server, &lock, &news).await.unwrap());
    assert!(!install.log(&lock.id).await.contains("three"));
}
