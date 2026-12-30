//! The work folder of a build.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tempfile::TempDir;
use tokio::task::spawn_blocking;

use crate::runner::BuildFailure;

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

    /// Starts the file step `step`, which blocks its thread. It runs to its end, also with no `await`.
    ///
    /// # Errors
    ///
    /// The failure of the step.
    pub fn blocking<T, F>(
        &self,
        step: F,
    ) -> impl Future<Output = Result<T, BuildFailure>> + use<T, F>
    where
        T: Send + 'static,
        F: FnOnce() -> Result<T, BuildFailure> + Send + 'static,
    {
        let folder = self.folder.clone();
        let step = spawn_blocking(move || {
            let made = step();
            drop(folder);
            made
        });
        async { step.await.map_err(BuildFailure::stopped)? }
    }
}
