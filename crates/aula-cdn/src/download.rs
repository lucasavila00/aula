//! The place of a hosted file in the asset cache, for the programs that download it.

use std::fs::File;
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cached_dag::{Claim, Error, LockFiles, Making, claim_as};
use sha2::{Digest as _, Sha256};

use crate::HostedFile;

/// A hosted file that is not in the asset cache. This one downloads it, and each other program or thread that needs it waits.
/// The drop before [`Download::finish`] leaves no file.
pub struct Download {
    path: PathBuf,
    making: Making,
    written: File,
    hash: Sha256,
    sha256: String,
}

impl Download {
    /// The download of `file` to its place in the asset cache `cache`. `None`: the file is there, as `look` says for its path,
    /// maybe after a wait for the one that downloads it. `look` gives the error `NotFound` for a file that is not there.
    ///
    /// # Errors
    ///
    /// One line with that of the disk.
    pub async fn start<T>(
        files: &Arc<dyn LockFiles>,
        cache: &Path,
        file: &HostedFile,
        look: impl Fn(&Path) -> io::Result<T>,
    ) -> Result<Option<Self>, String> {
        let path = cache.join(file.cache_path());
        let claimed = claim_as(files, &path, || look(&path), async || Ok(()));
        match claimed.await.map_err(text)? {
            Claim::Here(_) => Ok(None),
            Claim::Own(making, ()) => {
                let (written, sha256) = (making.file().map_err(text)?, file.sha256.clone());
                Ok(Some(Self { path, making, written, hash: Sha256::new(), sha256 }))
            }
        }
    }

    /// Writes the next bytes of the file.
    ///
    /// # Errors
    ///
    /// One line with that of the disk.
    pub fn write(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.hash.update(bytes);
        let failed = |error: io::Error| format!("cannot write {}: {error}", self.path.display());
        self.written.write_all(bytes).map_err(failed)
    }

    /// Gives the file its place. `false`: its SHA-256 is wrong, and no file stays.
    ///
    /// # Errors
    ///
    /// One line with that of the disk.
    pub fn finish(self) -> Result<bool, String> {
        let right = format!("{:x}", self.hash.finalize()) == self.sha256;
        if right {
            self.making.finish().map_err(text)?;
        }
        Ok(right)
    }
}

fn text(error: Error) -> String {
    match error {
        Error::File(why) => why,
        Error::TooLarge(_) | Error::Panic(_) => unreachable!("a download is no node"),
    }
}
