//! The place of a hosted file in the asset cache, for the programs that download it.

use std::io;
use std::path::Path;
use std::sync::Arc;

use cached_dag::{Claim, LockFiles, Making, NodeError, claim_as};
use sha2::{Digest as _, Sha256};

use crate::HostedFile;

/// A hosted file that is not in the asset cache. This one downloads it, and each other program or thread that needs it waits.
/// The drop before [`Download::finish`] leaves no file.
pub struct Download {
    making: Making,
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
                Ok(Some(Self { making, hash: Sha256::new(), sha256: file.sha256.clone() }))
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
        self.making.write(bytes).map_err(text)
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

fn text(error: NodeError) -> String {
    match error {
        NodeError::File(why) => why,
        NodeError::TooLarge(_) | NodeError::Panic(_) => unreachable!("a download is no node"),
    }
}
