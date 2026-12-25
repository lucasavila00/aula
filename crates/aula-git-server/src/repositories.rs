//! The folder of the repositories.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::{fmt, fs, io};

use url::Url;

use crate::git::{command, command_in};
use crate::ids::RepositoryId;

/// Why a repository did not change.
#[derive(Debug)]
pub enum Error {
    /// The request does not hold. The text is for the person who asked.
    Refused(String),
    /// Git or the disk failed.
    Failed(io::Error),
}

impl From<io::Error> for Error {
    fn from(error: io::Error) -> Self {
        Self::Failed(error)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Refused(reason) => f.write_str(reason),
            Self::Failed(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for Error {}

/// The bare repositories of an install, `<folder>/<repository>.git`. A clone is the same folder with
/// the same lock.
#[derive(Clone)]
pub struct Repositories {
    folder: PathBuf,
    app: Url,
    /// One create, publish or close at a time.
    lock: Arc<Mutex<()>>,
}

impl Repositories {
    /// The repositories in `folder`, which exists, of the aula-cloud at the URL `app`. No other process
    /// uses the folder: call it one time, at the start.
    pub fn open(folder: &Path, app: Url) -> io::Result<Self> {
        if app.host_str().is_none() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("the URL {app} of aula-cloud has no host"),
            ));
        }
        let repositories = Self { folder: fs::canonicalize(folder)?, app, lock: Arc::default() };
        for repository in repositories.ids()? {
            // Git leaves it when its maintenance is killed, and then never packs the repository again.
            let lock = repositories.path(&repository).join("objects/maintenance.lock");
            match fs::remove_file(lock) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
        }
        Ok(repositories)
    }

    /// Makes a repository with no commit. A repository that is there does not change. It blocks its
    /// thread.
    pub fn create(&self, repository: &RepositoryId) -> io::Result<()> {
        let _turn = self.turn();
        let output = command()
            .args(["init", "--quiet", "--bare", "--template="])
            .arg("--initial-branch=main")
            .arg(self.path(repository))
            .output()?;
        if !output.status.success() {
            return Err(io::Error::other(format!(
                "git init: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            )));
        }
        Ok(())
    }

    /// The git command in the repository, with the environment and the settings of each git of the
    /// server. `None` when there is no such repository.
    pub fn command(&self, repository: &RepositoryId) -> Option<Command> {
        self.find(repository).map(|folder| command_in(&folder))
    }

    /// The folder of the repositories.
    pub(crate) fn folder(&self) -> &Path {
        &self.folder
    }

    /// The folder of the repository, or `None` when there is no such repository.
    pub(crate) fn find(&self, repository: &RepositoryId) -> Option<PathBuf> {
        Some(self.path(repository)).filter(|path| path.is_dir())
    }

    /// The origin of the app, for example `https://videos.example.com`.
    pub(crate) fn origin(&self) -> String {
        self.app.origin().ascii_serialization()
    }

    /// The host of the app, for example `videos.example.com`.
    pub(crate) fn host(&self) -> &str {
        self.app.host_str().unwrap_or_default()
    }

    /// Waits until no other create, publish or close runs.
    pub(crate) fn turn(&self) -> MutexGuard<'_, ()> {
        // The lock guards no data: a panic of its last holder broke nothing in this process.
        self.lock.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn path(&self, repository: &RepositoryId) -> PathBuf {
        self.folder.join(format!("{repository}.git"))
    }
}
