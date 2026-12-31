//! The cleaning of the asset cache of the builds.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use aula_contract::asset_cache::{CacheLimit, CacheLimits};
use cached_dag::{Folder, FolderLimit, clean};
use serde::Deserialize;
use tokio::task::{JoinHandle, spawn_blocking};
use tokio::time::sleep;

use crate::GitBuild;

/// The folder of the npm packages of the projects in the asset cache. A computer does not have it: npm installs them there.
pub(crate) const PACKAGES_FOLDER: &str = "aula-packages/";

/// The limit of each folder of aula-cloud: `cache` of the settings file of the git + build server.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(from = "CloudFile")]
pub struct CloudLimits {
    /// Those of the folders that a computer has too.
    pub results: CacheLimits,
    /// The npm packages of the projects.
    pub packages: CacheLimit,
}

/// [`CloudLimits`] as the file has them, in one object. It has each name, because `deny_unknown_fields` of serde does not
/// support `flatten`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CloudFile {
    speech: CacheLimit,
    measured: CacheLimit,
    check: CacheLimit,
    draw: CacheLimit,
    mix: CacheLimit,
    render: CacheLimit,
    sound: CacheLimit,
    packages: CacheLimit,
}

impl From<CloudFile> for CloudLimits {
    fn from(file: CloudFile) -> Self {
        let CloudFile { speech, measured, check, draw, mix, render, sound, packages } = file;
        let results = CacheLimits { speech, measured, check, draw, mix, render, sound };
        Self { results, packages }
    }
}

impl CloudLimits {
    /// Looks for a number that is too small.
    ///
    /// # Errors
    ///
    /// The setting with the number, and what it must be.
    pub(crate) fn check(&self) -> Result<(), String> {
        self.results.check()?;
        self.packages.check("packages")
    }

    /// Each folder with its limit, in the asset cache `cache` of the builds.
    fn folders(&self, cache: &Path) -> Vec<Folder> {
        let folders = self.results.folders().into_iter().chain([(PACKAGES_FOLDER, self.packages)]);
        let folder = |(name, limit): (&str, CacheLimit)| Folder {
            path: cache.join(name),
            limit: FolderLimit { bytes: limit.bytes(), unused: limit.unused() },
        };
        folders.map(folder).collect()
    }
}

/// Cleans the results in the asset cache each time that `every` ends, at the time that `now` gives. It ends when the server
/// stops.
pub fn start(server: &Arc<GitBuild>, every: Duration, now: fn() -> SystemTime) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        let rounds = async {
            loop {
                sleep(every).await;
                let folders = server.config.cache.folders(&server.install.cache);
                let now = now();
                let cleaned = spawn_blocking(move || clean(&folders, now)).await;
                if let Err(error) = cleaned.unwrap_or_else(|panic| Err(panic.to_string())) {
                    eprintln!("aula-cloud error: the cleaning of the asset cache: {error}");
                }
            }
        };
        tokio::select! {
            biased;
            _ = stopping.wait_for(|stops| *stops) => {}
            () = rounds => {}
        }
    })
}
