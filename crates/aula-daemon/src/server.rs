//! A build on a server (the variable `AULA_SERVER`): what the code of other people gets.

use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::sync::Arc;
use std::time::Duration;

use aula_runtime::{Disk, Env, Files, Folders, Limits, MayFetch};
use serde::Deserialize;

use crate::machine;

/// The variable that a server sets.
const VARIABLE: &str = "AULA_SERVER";

/// The value of the variable, as JSON.
#[derive(Deserialize)]
pub struct Server {
    /// The origin of the server. The hosted files come from it, and not from the `cloud` of `aula.json`.
    pub cloud: String,
    /// The origins that the code can send a request to, for example `https://videos.example.com`.
    origins: Vec<String>,
    /// The most memory of the code in bytes: its JavaScript heap, array buffers and WebAssembly memories.
    memory: usize,
    /// The most time of the run in seconds.
    seconds: u64,
}

impl Server {
    /// The server that started the command, or `None` for a person.
    ///
    /// # Errors
    ///
    /// The value of the variable is wrong.
    pub fn of(variables: &BTreeMap<String, String>) -> io::Result<Option<Self>> {
        let Some(value) = variables.get(VARIABLE) else { return Ok(None) };
        serde_json::from_str(value)
            .map(Some)
            .map_err(|error| io::Error::other(format!("{VARIABLE}: {error}")))
    }

    /// The addresses that the code can reach.
    #[must_use]
    pub fn may_fetch(&self) -> MayFetch {
        let origins = self.origins.clone();
        Arc::new(move |url| {
            let mut paths = origins.iter().filter_map(|origin| url.strip_prefix(origin));
            paths.any(|path| path.starts_with('/'))
        })
    }
}

/// The files and the limits of a command: those of a build when a server started it, and else `disk` and the memory of
/// the computer.
///
/// # Errors
///
/// A folder of the build is not there.
pub fn files_and_limits(
    server: Option<&Server>,
    env: &Env,
    disk: Disk,
) -> io::Result<(Arc<dyn Files>, Limits)> {
    let Some(server) = server else {
        return Ok((Arc::new(disk), Limits::Machine { memory: machine::most_memory() }));
    };
    let cache = env.variables.get("AULA_CACHE");
    let cache = cache.ok_or_else(|| io::Error::other(format!("{VARIABLE} needs AULA_CACHE")))?;
    // The current folder, the asset cache and the folder of the temporary files.
    let folders = Folders::open([&env.cwd, cache, &env.temp])?;
    let time = Duration::from_secs(server.seconds);
    Ok((Arc::new(folders), Limits::Run { memory: server.memory, time }))
}

pub fn refused(why: &str) -> io::Error {
    io::Error::new(ErrorKind::PermissionDenied, why)
}
