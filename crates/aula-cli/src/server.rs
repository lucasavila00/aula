//! A build on a server (the variable `AULA_SERVER`): what the code of other people gets.

use std::io::{self, ErrorKind};
use std::sync::Arc;
use std::time::Duration;

use aula_runtime::{Env, Folders, Limits, MayFetch};
use serde::Deserialize;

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
    pub memory: usize,
    /// The most time of the run in seconds.
    seconds: u64,
}

impl Server {
    /// The server that started this program, or `None` for a person.
    pub fn of(env: &Env) -> io::Result<Option<Self>> {
        let Some(value) = env.variables.get(VARIABLE) else { return Ok(None) };
        serde_json::from_str(value)
            .map(Some)
            .map_err(|error| io::Error::other(format!("{VARIABLE}: {error}")))
    }

    pub fn limits(&self) -> Limits {
        Limits::Run { memory: self.memory, time: Duration::from_secs(self.seconds) }
    }

    pub fn may_fetch(&self) -> MayFetch {
        let origins = self.origins.clone();
        Arc::new(move |url| {
            let mut paths = origins.iter().filter_map(|origin| url.strip_prefix(origin));
            paths.any(|path| path.starts_with('/'))
        })
    }
}

/// The folders of a build: the current folder, the asset cache and the folder of the temporary files.
pub fn folders(env: &Env) -> io::Result<Folders> {
    let cache = env.variables.get("AULA_CACHE");
    let cache = cache.ok_or_else(|| io::Error::other(format!("{VARIABLE} needs AULA_CACHE")))?;
    Folders::open([&env.cwd, cache, &env.temp])
}

pub fn refused(why: &str) -> io::Error {
    io::Error::new(ErrorKind::PermissionDenied, why)
}
