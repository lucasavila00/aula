//! The side of git and of the builds: the repositories, what comes after a push, the queue, and the steps of a build.
//!
//! The other side is the pages, the tools of the agent and the sign-in: all the other files. The two share the rows and
//! the bucket (`aula-cloud-store`), and neither calls the other, but for these calls of the pages:
//!
//! | Call | What it does |
//! | --- | --- |
//! | The functions of [`ProjectGit`] | A read of git, and the repository of a new project |
//! | [`GitBuild::publish`] | Checks the draft, publishes it in git, and writes the rows of the version |
//! | [`GitBuild::close_draft`] | Closes the draft in git and in its row |
//! | [`GitBuild::build_head`] | The first build of a commit that has none |
//! | [`GitBuild::heads`], [`GitBuild::pushed`] | What a push asks, and what comes after it |
//!
//! Each other action on a build is only its row. The queue reads the rows each second.

use std::fs::{self, File, TryLockError};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use aula_cloud_build::{Install, Limits};
use aula_cloud_store::{Failure, Store};
use aula_git_server::Repositories;
use reqwest::redirect::Policy;
use tokio::sync::{Mutex, watch};

use crate::settings::Settings;

pub mod drafts;
mod files;
mod making;
mod players;
pub mod project_git;
mod pushes;
pub mod queue;
mod sites;
mod speech;
mod starts;
mod steps;
pub mod versions;

use files::Files;
use project_git::ProjectGit;

/// What git and the builds need of the install.
pub struct GitBuild {
    pub settings: Arc<Settings>,
    pub store: Store,
    /// The files that the builds keep for themselves.
    files: Files,
    /// The git repositories of the projects, for the git server and for a build.
    pub repositories: Repositories,
    /// What all else asks of git.
    pub git: ProjectGit,
    /// The network.
    http: reqwest::Client,
    /// What is the same for each build.
    pub install: Install,
    /// The lock of the threads: a message and a publish take it, so a new thread cannot miss the publish.
    pub threads: Arc<Mutex<()>>,
    /// Whether the server stops: the queue starts no build.
    pub stopping: watch::Sender<bool>,
    /// The lock of the folder `data`. Each task that uses the server keeps it.
    pub _data_lock: File,
}

/// The most memory of a run of the aula program.
const MEMORY: u64 = 4 << 30;
/// The most time of a run of the aula program.
const TIME: Duration = Duration::from_secs(15 * 60);

impl GitBuild {
    /// The git and the builds of `settings`, with their folders. `queue::start` starts the builds.
    pub async fn open(settings: Arc<Settings>) -> Result<Arc<Self>, Failure> {
        fs::create_dir_all(&settings.data)?;
        let data_lock = lock(&settings.data)?;
        let store = Store::open(
            &settings.database,
            &settings.database_password,
            &settings.s3,
            &settings.s3_key,
        )
        .await?;
        let files = Files::open(&settings.builds)?;
        fs::create_dir_all(&settings.repositories)?;
        let repositories = Repositories::open(&settings.repositories, settings.app.root.clone())?;
        let programs = settings.builds.join("programs");
        fs::create_dir_all(&programs)?;
        let install = Install {
            // The release of a program redirects.
            http: aula_cloud_build::client().build()?,
            registry: settings.sources.npm.clone(),
            releases: settings.sources.releases.clone(),
            programs,
            app: settings.app.root.clone(),
            language: settings.language.clone(),
            limits: Limits { memory: MEMORY, time: TIME },
        };
        Ok(Arc::new(Self {
            settings,
            store,
            files,
            git: ProjectGit::new(repositories.clone()),
            repositories,
            http: aula_cloud_build::client().redirect(Policy::none()).build()?,
            install,
            threads: Arc::default(),
            stopping: watch::Sender::default(),
            _data_lock: data_lock,
        }))
    }
}

/// Takes the lock of the folder `data`, for one server at a time. The system frees it when the process ends, also
/// after a `SIGKILL`. A child process does not get the open file, so it cannot keep the lock.
fn lock(data: &Path) -> Result<File, Failure> {
    let file = File::create(data.join("aula-cloud.lock"))?;
    match file.try_lock() {
        Err(TryLockError::WouldBlock) => Err(format!(
            "another server of aula-cloud uses the folder {}: stop it first, then start this one. In Kubernetes, \
             set `strategy.type: Recreate` in the Deployment",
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
