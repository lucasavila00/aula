//! The work folder of a build.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tempfile::TempDir;
use tokio::task::spawn_blocking;

use crate::Failure;

/// The work folder of a build. The build has it, and also each file step and each program that runs: the last one
/// removes the folder. So the caller can drop the build at any moment, and does not wait for a file step.
#[derive(Clone, Debug)]
pub struct Work {
    folder: Arc<TempDir>,
    path: PathBuf,
}

impl Work {
    /// The empty folder `folder`.
    ///
    /// # Errors
    ///
    /// The folder is not there.
    pub fn new(folder: TempDir) -> io::Result<Self> {
        // The program names its files by paths with no link.
        let path = folder.path().canonicalize()?;
        Ok(Self { folder: Arc::new(folder), path })
    }

    /// Its path, with no link.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Runs the file step `step`, which blocks its thread.
    ///
    /// # Errors
    ///
    /// The failure of the step.
    pub async fn blocking<T: Send + 'static>(
        &self,
        step: impl FnOnce() -> Result<T, Failure> + Send + 'static,
    ) -> Result<T, Failure> {
        let folder = self.folder.clone();
        let step = spawn_blocking(move || {
            let made = step();
            drop(folder);
            made
        });
        step.await.map_err(Failure::stopped)?
    }
}
