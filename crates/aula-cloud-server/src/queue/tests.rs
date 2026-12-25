//! The queue with real builds. `builds/tests.rs` has the install.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::time::Duration;

use tokio::sync::watch;
use tokio::time::sleep;
use url::Url;

use super::{Lock, hold, start};
use crate::builds::tests::support::{processes, until, video};
use crate::builds::tests::{Install, settings, web_app};
use crate::records::BuildId;
use crate::server::Server;

/// The variable that gives `a_server_to_kill` its install.
const INSTALL: &str = "AULA_CLOUD_TEST_INSTALL";
/// The code of a video whose build runs for some minutes.
const SLOW: &str = "const end = Date.now() + 200000; while (Date.now() < end);";

/// A second process on the volumes of an install: a server that only runs the queue.
struct Other(Child);

impl Drop for Other {
    fn drop(&mut self) {
        let _ = self.0.kill();
    }
}

impl Install {
    /// The server of the test gives it the lock of `data`, and then only reads the rows.
    fn other_server(&self) -> Other {
        self.server._data_lock.unlock().unwrap();
        let install = (self.fakes.at(""), &self.fakes.install.app);
        let mut other = Command::new(env::current_exe().unwrap());
        other.args(["--exact", "queue::tests::a_server_to_kill", "--ignored", "--nocapture"]);
        other.env(INSTALL, serde_json::to_string(&install).unwrap());
        Other(other.spawn().unwrap())
    }

    /// `SIGKILL` of a server: the system ends each process of its container. The server of the test gets the lock of
    /// `data` again.
    fn kill(&self, mut other: Other) {
        other.0.kill().unwrap();
        assert!(!other.0.wait().unwrap().success());
        let left = processes(&self.work());
        assert!(!left.is_empty());
        assert!(Command::new("kill").arg("-9").args(left).status().unwrap().success());
        self.server._data_lock.try_lock().unwrap();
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

    async fn stop_queue(&mut self) {
        self.queue.abort();
        assert!((&mut self.queue).await.unwrap_err().is_cancelled());
    }

    /// Each build in the order of the rows: its commit, its number and its state.
    async fn states(&self) -> Vec<(String, i64, String)> {
        let rows = r#"SELECT "commit", n, state FROM builds ORDER BY rowid"#;
        sqlx::query_as(rows).fetch_all(&self.server.database).await.unwrap()
    }
}

const EXPIRE: &str = "UPDATE builds SET lock_until = '2026' WHERE state = 'running'";

/// The process that `other_server` starts.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "a_killed_server_loses_no_build starts it"]
async fn a_server_to_kill() {
    let install = env::var(INSTALL).expect("the test that starts it gives the install");
    let (folder, fakes): (PathBuf, Url) = serde_json::from_str(&install).unwrap();
    // It does not listen: the port is only a part of its URL.
    let server = Server::open(settings(&folder, &fakes, 4, "052", 1), web_app()).await.unwrap();
    start(&server).await.unwrap();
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

    let other = install.other_server();
    install.runs(&first, 1).await;
    install.kill(other);

    // The next server waits for the lock of the first one.
    install.queue = start(&install.server);
    sleep(Duration::from_millis(500)).await;
    let [b, c] = waiting.clone();
    assert_eq!(install.states().await, [row(&first, 1, "running"), b, c]);
    install.stop_queue().await;

    // After the lock expired, the first build ends, and its next one is before the two others.
    install.sql(EXPIRE).await;
    let other = install.other_server();
    install.runs(&first, 2).await;
    let (state, error) = install.ended(&install.build(&first, 1).await).await;
    assert_eq!(state, "Stopped");
    assert!(error.ends_with("Build 2 of the commit starts by itself."), "{error}");
    let [b, c] = waiting;
    let expected = [row(&first, 1, "stopped"), b, c, row(&first, 2, "running")];
    assert_eq!(install.states().await, expected);

    // It is lost too: there is no third one, and the others run in their order.
    install.kill(other);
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
    let lost = r#"UPDATE builds SET state = 'running', lock_token = 'lost', lock_until = '2026' WHERE "commit" = ?"#;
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
    install.sql("UPDATE builds SET lock_token = 'other', lock_until = '9999'").await;
    install.server.queue.notify_one();
    until(async || {
        processes(&install.work()).is_empty() && fs::read_dir(install.work()).unwrap().count() == 0
    })
    .await;
    // The end of the queue waits for the task of the build.
    let id = install.build(&commit, 1).await;
    let row: (String, String, String, Option<String>) =
        sqlx::query_as("SELECT state, lock_token, lock_until, ended_at FROM builds")
            .fetch_one(&install.server.database)
            .await
            .unwrap();
    assert_eq!(row, ("running".to_owned(), "other".to_owned(), "9999".to_owned(), None));
    assert!(install.server.files.result(&id).unwrap().is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lock_is_renewed_until_another_queue_takes_it() {
    let install = Install::new(10).await;
    install.occupy().await;
    let database = &install.server.database;
    let id: BuildId =
        sqlx::query_scalar("SELECT id FROM builds").fetch_one(database).await.unwrap();
    let row = async || -> (Option<String>, String) {
        sqlx::query_as("SELECT step, lock_until FROM builds").fetch_one(database).await.unwrap()
    };
    let lock = Lock { id, token: "other".to_owned() };
    let (step, shown) = watch::channel(None);
    let test = async {
        // Each renewal gives a later time.
        until(async || row().await.1 != "9999").await;
        let first = row().await.1;
        until(async || row().await.1 > first).await;
        step.send(Some("npm ci")).unwrap();
        until(async || row().await.0.as_deref() == Some("npm ci")).await;
        install.sql("UPDATE builds SET lock_token = 'a third one', lock_until = '9999'").await;
    };
    tokio::join!(hold(&install.server, &lock, shown, Duration::from_millis(50)), test);
    assert_eq!(row().await.1, "9999");
}
