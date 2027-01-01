//! # What it is
//!
//! The git + build server of aula-cloud: a program that keeps the git repositories of the projects on its disk and makes
//! the videos, as a git host with its own build runner. After a push, it writes the revision in the database and starts a
//! build. It also makes the MP4 files, and asks the speech servers for each new sentence. `docs/adr/46-cloud-server.md` has
//! its design.
//!
//! It knows all the words of aula-cloud. An install has one copy of it, because the repositories are on one disk.
//!
//! # What it refuses
//!
//! - **What a person or an agent asks for directly.** The narration URL of a person looks right here, because this server makes the
//!   speech. But the frontend server (`aula-cloud-bff`) checks who asks, and calls this server.
//! - **What must work while this server is down:** a video, a list, a sign-in. They need only Postgres and the bucket.
//! - **An export for its own tests.** The tests of the build runner are in this crate, so the runner is private.
//!
//! Its API has no page, tool, role or session.
//!
//! # What it exports
//!
//! Its API is its HTTP paths, on the port 8080:
//!
//! | Path | Who calls it | What it does |
//! | --- | --- | --- |
//! | The calls of `aula_cloud_rules::s2s` that read git, for example `/log`, `/tree`, `/squashed` and `/file` | `aula-cloud-bff`, for the pages of the code, of the commits and of the changes | Only this server has the repositories |
//! | `/make-repository`, `/publish`, `/close-draft` | `aula-cloud-bff`, for a person or an agent | They change git and the rows together |
//! | `/make-copy`, `/remove-copy` | `aula-cloud-bff`, for an organization admin | They change the key file of a copy on GitHub or GitLab and its row together |
//! | `/git/<repository>.git/…` | `aula-cloud-bff`, which passes on each clone, fetch and push | `aula-cloud-git` answers it |
//! | `/ask-speech` | `aula-cloud-bff`, for the voices, and for a sentence of a narration URL | One server keeps each sentence, so nobody pays for it two times |
//! | `/narrator/<secret>/voices`, `/narrator/<secret>/speech` | The `aula` program of a build, on the same computer | A build runs the code of other people and gets no token. The secret works until the end of the build |
//! | `/health` | The probe of the operator | It says if the database answers |
//!
//! The paths of `aula-cloud-bff` need the token and the hash of `s2s`. The other two need none.
//!
//! A build, a retry and a stop are no calls: each one is a row of the database, which the queue reads. So a person can also ask
//! for one while this server is down.
//!
//! A test of `aula-cloud-bff` uses the two servers together in one process, so the program is a small `main.rs` over a library:
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `config` | The config file. A test makes one, and compares the example with that of the other server |
//! | `CopyUrls` | Where GitHub and GitLab are. A test gives folders of bare repositories |
//! | `GitBuild`, `router`, `serve`, `serve_until` | The server, its paths, and its life from the start to a signal |
//! | `GitBuild::follow_git`, `follow`, `pushed`, `follow_settings`, `By`, `push_copies`, `checks`, `queue`, `cleaning`, `take_link_ids` | The parts that the server starts by itself. A test does one of them at a known moment |
//! | `test_support`, only with its feature | A small project, with a false npm and a false speech server |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Check who a person is, and what the person can do | `aula-cloud-bff` |
//! | Read and write a repository, and check a push | `aula-cloud-git`, a part of this server |
//! | Say when a person can publish a draft, and what a site changes | `aula-cloud-rules` |
//! | The tables, the rows of the queue and the files of the bucket | `aula-cloud-store` |
//! | Say what an MP4 file, a build or a retry is, and add its row | `aula-cloud-store`. Here is only the work |
//! | Check, draw and speak a video | The `aula` program of the version that the project pins |
//! | The voices of aula | `aula-narration`: `own_voices.rs` calls it |
//!
//! # Run it
//!
//! `aula-cloud-git-build <config file>`, with the password of the database in `DATABASE_PASSWORD`, and the access key
//! of the bucket in `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. `example/aula-cloud-git-build.jsonc`
//! has each value. It listens on the port 8080. It ships only as a Docker image: `pnpm build:cloud-images`.
//!
//! The image has the `ffmpeg` of Alpine Linux for the MP4 files: a separate program with the license GPL 3.
//! `docs/cloud/install.md` has the links to its source and to the text of its license.
//!
//! # The two volumes
//!
//! `data` has what nobody can make again: back it up with the database. `builds` has what a build can make again: it
//! needs no backup. `databaseUrl` and `repositoriesFolderName` are in the config file: with new names, the server starts with no data,
//! and the old data stays.
//!
//! [`docs/contracts/stored-data.md`](../../docs/contracts/stored-data.md#the-places) has each folder of the two.
//!
//! # The code
//!
//! `s2s.rs` answers the frontend server. `project_git.rs` reads git. `follow` of `pushes.rs` does what follows a branch
//! that moved, and `copy_from_git` of `drafts.rs` writes its rows: `versions.rs` has those of `main`. `merging.rs` merges a
//! new version into the drafts of other videos. `copies.rs` pushes the repository of a project to its copies on GitHub and
//! GitLab after each of these changes, and makes and removes their keys. `checks.rs`
//! compares git with the rows at the start and then each minute, and calls `follow` for what is different. `cleaning.rs`
//! cleans the results in `cache/` every 10 minutes (`crates/cached-dag`). `queue.rs`
//! compares the rows of the runs with the tasks of the server each second, and does what is missing. `running.rs` has the
//! work of one run, and the one function that writes its end. `tasks.rs` gives the work to the code of the kind. `making.rs`
//! makes the site of a build with `runner.rs`, which has no database and no queue, and `sites.rs` puts its new files in the bucket. `downloading.rs` makes the MP4 file of a
//! download. `speech.rs` is the speech server of the builds and of the narration URLs: it asks those of
//! `speechServers` only for a new sentence, and `turns.rs` lets only `speechRequestsAtOnce` of them ask at the same time.
//! `own_voices.rs` speaks the voices of aula for them.
//!
//! # Change a query
//!
//! `src/log.rs` and the other modules of `crates/aula-cloud-store` have the queries that the two servers need, and this
//! crate has its own ones. The README of `crates/aula-cloud-store` says how to write the data of the queries again.
//!
//! # Tests
//!
//! The tests of a server are in `crates/aula-cloud-bff`: they start the two servers, and use an install as a person and an
//! agent do. `src/runner/tests.rs` tests a build with no server. The feature `test-support` gives
//! those of the frontend server the fake servers of `src/test_support.rs`. It starts `target/aula`: run `pnpm build:aula` first.

use std::fs::{self, File, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use crate::runner::{Install, Work};
pub use aula_cloud_git::CopyUrls;
use aula_cloud_git::Repositories;
use aula_cloud_store::settings::EVERY;
use aula_cloud_store::shared_config::SharedConfig;
use aula_cloud_store::{Failure, Store, open_database};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::{Mutex, watch};
use tokio::task::JoinHandle;
use tokio::time::sleep;

pub mod checks;
pub mod cleaning;
pub mod config;
mod copies;
mod downloading;
mod drafts;
mod making;
mod merging;
mod own_voices;
mod players;
mod project_git;
mod pushes;
pub mod queue;
mod runner;
mod running;
mod s2s;
mod sites;
mod speech;
mod steps;
mod tasks;
#[cfg(any(test, feature = "test-support"))]
pub mod test_support;
mod turns;
mod versions;

use checks::Round;
use config::Config;
pub use drafts::By;
use own_voices::OwnVoices;
use project_git::ProjectGit;
pub use s2s::router;
use speech::Speech;
pub use versions::take_link_ids;

/// The longest wait for the bucket. The frontend server opened it before it wrote its config, so a longer wait is for a
/// config that can be another one now: the next start reads it again.
const LONGEST_FOR_BUCKET: Duration = Duration::from_secs(30);
/// The longest stop after another config of the frontend server, as that of Docker after a signal.
const LONGEST_STOP: Duration = Duration::from_secs(30);

/// What git and the builds need of the install.
pub struct GitBuild {
    /// What its config file says.
    pub config: Config,
    /// The config of the frontend server, as it was at the start.
    shared: SharedConfig,
    /// The port where it listens: a build asks it for the speech.
    port: u16,
    /// The voices and the sentences of the speech servers.
    speech: Speech,
    /// The voices of aula.
    own_voices: Arc<OwnVoices>,
    /// The database and the bucket.
    store: Store,
    /// The contract of the calls of this server.
    contract: String,
    /// The token of the requests of the frontend server.
    token: String,
    /// The folder of the work folders of the builds.
    pending: PathBuf,
    /// The git repositories of the projects, for the git server and for a build.
    repositories: Repositories,
    /// What all else asks of git.
    git: ProjectGit,
    /// Where the copies of the repositories are.
    copy_urls: CopyUrls,
    /// One new key or one removed key of a copy at a time.
    copy_keys: Mutex<()>,
    /// What is the same for each build.
    install: Install,
    /// Whether the server stops: the queue starts no run.
    pub stopping: watch::Sender<bool>,
    /// The lock of the folder `data`. Each task that uses the server keeps it.
    pub _data_lock: File,
}

impl GitBuild {
    /// The git and the builds of `config`, with their folders, for a server that listens at `port`. `queue::start` starts the builds.
    /// `copy_urls` has the hosts of the copies.
    /// It waits for the frontend server, which gives it a part of its config.
    ///
    /// # Errors
    ///
    /// The database or the bucket does not open, no frontend server starts, or another server uses the folder `data`.
    pub async fn open(
        config: Config,
        port: u16,
        copy_urls: CopyUrls,
    ) -> Result<Arc<Self>, Failure> {
        fs::create_dir_all(&config.data_folder)?;
        let data_lock = lock(&config.data_folder)?;
        let database = open_database(&config.database_url, &config.secrets.password).await?;
        let shared = SharedConfig::wait(&database).await?;
        let store =
            Store::open(database, &shared.s3, &config.secrets.key, LONGEST_FOR_BUCKET).await?;
        let token = store.s2s_token().await?;
        let pending = config.builds_folder.join("tmp");
        // A crash leaves the folders of its builds.
        if pending.exists() {
            fs::remove_dir_all(&pending)?;
        }
        fs::create_dir_all(&pending)?;
        let repositories = config.repositories();
        fs::create_dir_all(&repositories)?;
        let repositories = Repositories::open(&repositories, shared.app_url.root.clone())?;
        let programs = config.builds_folder.join("programs");
        fs::create_dir_all(&programs)?;
        let cache = config.builds_folder.join("cache");
        fs::create_dir_all(&cache)?;
        let install = Install {
            http: crate::runner::client().build()?,
            registry: config.npm_registry_url.clone(),
            programs,
            app: shared.app_url.root.clone(),
            cache,
            max_memory: config.limits.max_memory_gigabytes,
            speech_requests_at_once: config.limits.speech_requests_at_once,
        };
        let stopping = watch::Sender::default();
        let own_voices = OwnVoices::open(&install, &config.limits, stopping.subscribe())?;
        let sounds = config.builds_folder.join("sounds");
        let at_once = config.limits.speech_requests_at_once;
        let speech = Speech::open(config.speech_servers.clone(), at_once, sounds)?;
        Ok(Arc::new(Self {
            config,
            shared,
            port,
            speech,
            own_voices: Arc::new(own_voices),
            store,
            contract: aula_cloud_rules::s2s::contract(),
            token,
            pending,
            git: ProjectGit::new(repositories.clone()),
            repositories,
            copy_urls,
            copy_keys: Mutex::default(),
            install,
            stopping,
            _data_lock: data_lock,
        }))
    }

    /// Reads the settings again, with the time `every` between two reads, until the server stops.
    pub fn follow_settings(&self, every: Duration) -> JoinHandle<()> {
        self.store.settings.follow(&self.store.database, every, self.stopping.subscribe())
    }

    /// A new empty folder for a build or a download.
    fn work(&self) -> io::Result<Work> {
        Work::new(TempDir::new_in(&self.pending)?)
    }
}

/// Runs `server` until a signal stops it. Then the queue ends its builds, and at the same time the requests that run get
/// their answers. The next signals change nothing. `checked` is the first round of the checks.
///
/// # Errors
///
/// The server cannot start, or it stopped because the frontend server has another config now: the next start reads it.
pub async fn serve(
    server: &Arc<GitBuild>,
    checked: Round,
    listener: TcpListener,
) -> Result<(), Failure> {
    let mut stop = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let signal = async move {
        tokio::select! {
            _ = stop.recv() => {}
            _ = interrupt.recv() => {}
        }
    };
    serve_until(signal, server, checked, listener, EVERY, LONGEST_STOP).await
}

/// As [`serve`], until `signal` ends. It reads the settings and the config of the frontend server with the time `every`
/// between two reads. After another config, the requests and the builds have the time `longest_stop` to end.
///
/// # Errors
///
/// As [`serve`].
pub async fn serve_until(
    signal: impl Future<Output = ()> + Send + 'static,
    server: &Arc<GitBuild>,
    checked: Round,
    listener: TcpListener,
    every: Duration,
    longest_stop: Duration,
) -> Result<(), Failure> {
    let app = router(server)?;
    let queue = queue::start(server);
    let checks = checks::start(server, checked, checks::EVERY);
    let copies = copies::start(server);
    let settings = server.follow_settings(every);
    let cleaning = cleaning::start(server, cached_dag::CLEAN_EVERY, SystemTime::now);
    let has_changed = watch::Sender::new(false);
    let (stopped, tell) = (server.clone(), has_changed.clone());
    let ends = async {
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                tokio::select! {
                    () = signal => {}
                    () = stopped.shared.changed(&stopped.store.database, every) => {
                        tell.send_replace(true);
                    }
                }
                stopped.stopping.send_replace(true);
            })
            .await?;
        queue.await?;
        checks.await?;
        copies.await?;
        cleaning.await?;
        settings.await?;
        server.store.database.close().await;
        Ok::<_, Failure>(())
    };
    // Docker and Kubernetes stop a server that is too slow after a signal. Nothing else stops it after a change.
    let too_late = async {
        let _ = has_changed.subscribe().wait_for(|changed| *changed).await;
        sleep(longest_stop).await;
    };
    tokio::select! {
        ended = ends => ended?,
        () = too_late => {}
    }
    if *has_changed.borrow() {
        return Err("aula-cloud-bff has other values of appUrl or s3 now: this server stopped, and it must \
                    start again to use them"
            .into());
    }
    Ok(())
}

/// Takes the lock of the folder `data`, for one server at a time. The system frees it when the process ends, also
/// after a `SIGKILL`. A child process does not get the open file, so it cannot keep the lock.
fn lock(data: &Path) -> Result<File, Failure> {
    let file = File::create(data.join("aula-cloud.lock"))?;
    match file.try_lock() {
        Err(TryLockError::WouldBlock) => Err(format!(
            "another server of aula-cloud uses the folder {}: stop it first, then start this one. In Kubernetes, \
             use a StatefulSet with one copy",
            data.display()
        )
        .into()),
        done => Ok(done.map(|()| file)?),
    }
}

#[cfg(test)]
mod tests {
    use std::process::Command;
    use std::thread::sleep;
    use std::time::Duration;
    use std::time::Instant;

    use super::*;

    #[test]
    fn a_child_process_does_not_keep_the_lock_of_data() {
        let data = tempfile::tempdir().unwrap();
        let first = lock(data.path()).unwrap();
        let mut child = Command::new("sleep").arg("60").spawn().unwrap();
        let error = lock(data.path()).unwrap_err().to_string();
        let says =
            format!("another server of aula-cloud uses the folder {}", data.path().display());
        assert!(error.starts_with(&says), "{error}");
        // The end of a process closes its files, as this does.
        drop(first);
        // A process that another test starts has a copy of each open file until its `exec`, some moments later.
        let start = Instant::now();
        let second = loop {
            let second = lock(data.path());
            if second.is_ok() || start.elapsed() > Duration::from_secs(10) {
                break second;
            }
            sleep(Duration::from_millis(5));
        };
        let runs = child.try_wait().unwrap().is_none();
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(runs);
        second.unwrap();
    }
}
