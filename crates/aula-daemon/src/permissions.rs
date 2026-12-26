//! What a command can use when the person does not trust the code of the video (`--isolation sandbox`).

use std::io::{self, ErrorKind};
use std::sync::Arc;

use aula_runtime::{Env, Files, Folders, FreeMemory, MayFetch, asset_cache};

use crate::machine;

/// The command gets only these files and addresses, and plans for this memory. Without them, it has the disk and all addresses.
pub struct Permissions {
    /// The origins that the code can send a request to, for example `https://videos.example.com`.
    pub origins: Vec<String>,
    /// The memory that the command plans for, in bytes. `watch` ends it when it uses more.
    pub memory: u64,
}

impl Permissions {
    /// The files that the code reaches: the current folder, the folder of the temporary files, and the asset cache, which it
    /// only reads.
    ///
    /// # Errors
    ///
    /// A folder is not there, or the asset cache shares files with another folder.
    pub fn files(env: &Env) -> io::Result<Arc<dyn Files>> {
        Ok(Arc::new(Folders::open([&env.cwd, &env.temp])?.and_read(&asset_cache(env))?))
    }

    /// The files of the asset cache for aula itself, which writes them.
    ///
    /// # Errors
    ///
    /// The asset cache is not there.
    pub fn cache_files(env: &Env) -> io::Result<Arc<dyn Files>> {
        Ok(Arc::new(Folders::open([asset_cache(env)])?))
    }

    /// The addresses that the code reaches.
    #[must_use]
    pub fn may_fetch(&self) -> MayFetch {
        let origins = self.origins.clone();
        Arc::new(move |url| {
            let mut paths = origins.iter().filter_map(|origin| url.strip_prefix(origin));
            if paths.any(|path| path.starts_with('/')) {
                return Ok(());
            }
            let origins = origins.join(" and ");
            Err(format!(
                "a command with --isolation sandbox sends requests only to {origins}, and not to {url}
  fix: if you trust that server, give --cloud <its origin>"
            ))
        })
    }

    /// The memory that is free for the command now. The number of its threads follows it.
    #[must_use]
    pub fn free_memory(&self) -> FreeMemory {
        let most = self.memory;
        Arc::new(move || machine::free_memory().min(most))
    }
}

/// The error of what the permissions do not have.
pub fn refused(why: &str) -> io::Error {
    io::Error::new(ErrorKind::PermissionDenied, why)
}
