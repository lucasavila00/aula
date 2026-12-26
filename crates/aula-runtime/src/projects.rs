//! What a process keeps of each project: the last bundle.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use aula_diagnostic::Diagnostic;
use aula_site::bundle::{BundleInput, RepositoryBundle};

use crate::Files;
use crate::bundle::bundle;
use crate::host::Failure;
use crate::recorded::{Record, Recorded};

/// The most projects.
const MOST: usize = 8;

/// The bundle of a repository, or the errors of the code of the person.
pub type Bundled = Result<RepositoryBundle, Vec<Diagnostic>>;

/// The projects of a process, the one with the newest use last. A project is the folder of an `aula.json`.
#[derive(Default)]
pub struct Projects(Mutex<Vec<Project>>);

struct Project {
    folder: PathBuf,
    used: Instant,
    bundle: Arc<KeptBundle>,
}

struct KeptBundle {
    /// It has the absolute path of the project, so a bundle is never that of another project.
    input: BundleInput,
    record: Record,
    bundled: Arc<Bundled>,
}

impl Projects {
    fn all(&self) -> MutexGuard<'_, Vec<Project>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The bundle of `input`, on at most `cores` threads: the kept one when `files` gives the bundler the same answers
    /// again, else a new one. Two runs that find none at the same time both make it.
    pub fn bundle(
        &self,
        files: Arc<dyn Files>,
        input: BundleInput,
        cores: u32,
    ) -> Result<Arc<Bundled>, Failure> {
        // With no `/` at its end when the project is the root.
        let folder = Path::new(&input.root).join(&input.folder).components().collect::<PathBuf>();
        let kept = self.all().iter().find(|one| one.folder == folder).map(|one| one.bundle.clone());
        let kept = kept.filter(|kept| kept.input == input && kept.record.holds(&*files));
        if let Some(kept) = kept {
            let bundled = Arc::clone(&kept.bundled);
            self.keep(folder, kept);
            return Ok(bundled);
        }
        let recorded = Arc::new(Recorded::new(files));
        let bundled = Arc::new(bundle(recorded.clone(), &input, cores)?);
        if let Some(record) = recorded.record() {
            self.keep(folder, Arc::new(KeptBundle { input, record, bundled: bundled.clone() }));
        }
        Ok(bundled)
    }

    /// Keeps `bundle` as that of `folder`, which has a use now. With too many projects, the one with the oldest use goes.
    fn keep(&self, folder: PathBuf, bundle: Arc<KeptBundle>) {
        let mut all = self.all();
        all.retain(|one| one.folder != folder);
        all.push(Project { folder, used: Instant::now(), bundle });
        if all.len() > MOST {
            all.remove(0);
        }
    }

    /// Drops each project with no use for `unused`.
    pub fn forget_unused(&self, unused: Duration) {
        self.all().retain(|one| one.used.elapsed() < unused);
    }

    /// The folder of each project, the one with the newest use last.
    pub fn folders(&self) -> Vec<PathBuf> {
        self.all().iter().map(|one| one.folder.clone()).collect()
    }
}
