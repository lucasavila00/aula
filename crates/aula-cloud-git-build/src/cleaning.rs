//! The cleaning of the asset cache of the builds.

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use aula_results::folders;
use cached_jobs::{Disk, clean};
use tokio::task::{JoinHandle, spawn_blocking};
use tokio::time::sleep;

use crate::GitBuild;

/// Cleans the results in the asset cache each time that `every` ends, at the time that `now` gives. It ends when the server
/// stops.
pub fn start(server: &Arc<GitBuild>, every: Duration, now: fn() -> SystemTime) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        let rounds = async {
            loop {
                sleep(every).await;
                let folders = folders(&server.install.cache, &server.settings.cache);
                let now = now();
                let cleaned = spawn_blocking(move || clean(&folders, now, &Disk)).await;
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
