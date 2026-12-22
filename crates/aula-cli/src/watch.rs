//! The watch of folders for `aula dev`, with inotify on Linux and FSEvents on macOS.

use std::any::Any;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_build::Changed;
use notify::{Config, Event, EventKindMask, RecommendedWatcher, RecursiveMode, Watcher as _};

/// A folder that is watched.
struct Folder {
    id: u64,
    /// The path that the caller gave.
    given: PathBuf,
    /// The path with no link: the system names the changes with it.
    real: PathBuf,
    changed: Changed,
}

type Folders = Arc<Mutex<Vec<Folder>>>;

fn all(folders: &Folders) -> MutexGuard<'_, Vec<Folder>> {
    folders.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Watches folders: one watcher of the system for all of them.
pub struct Watcher {
    system: Arc<Mutex<RecommendedWatcher>>,
    folders: Folders,
    last: u64,
}

impl Watcher {
    pub fn new() -> io::Result<Self> {
        let folders = Folders::default();
        let told = Arc::clone(&folders);
        // A read is no change.
        let config = Config::default().with_event_kinds(EventKindMask::CORE);
        let system = RecommendedWatcher::new(move |event| tell(&all(&told), event), config);
        let system = Arc::new(Mutex::new(system.map_err(io_error)?));
        Ok(Self { system, folders, last: 0 })
    }

    /// Watches the files directly in `folder` until the drop of the value. `None`: it is not there.
    pub fn watch(&mut self, folder: &Path, changed: Changed) -> io::Result<Option<Box<dyn Any>>> {
        let real = match folder.canonicalize() {
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            real => real?,
        };
        self.last += 1;
        let watch = Watch {
            id: self.last,
            system: Arc::clone(&self.system),
            folders: Arc::clone(&self.folders),
        };
        let folder =
            Folder { id: self.last, given: folder.to_owned(), real: real.clone(), changed };
        let watched = all(&self.folders).iter().any(|other| other.real == real);
        all(&self.folders).push(folder);
        if !watched {
            let mut system = self.system.lock().unwrap_or_else(PoisonError::into_inner);
            system.watch(&real, RecursiveMode::NonRecursive).map_err(io_error)?;
        }
        Ok(Some(Box::new(watch)))
    }
}

/// Gives the paths of `event` to the watches of their folders.
fn tell(folders: &[Folder], event: notify::Result<Event>) {
    let event = event.ok().filter(|event| !event.need_rescan());
    for Folder { given, real, changed, .. } in folders {
        // The system lost changes, or cannot say what they are.
        let Some(event) = &event else {
            changed(given);
            continue;
        };
        for path in &event.paths {
            if path == real {
                changed(given);
            } else if path.parent() == Some(real)
                && let Some(name) = path.file_name()
            {
                changed(&given.join(name));
            }
        }
    }
}

/// One watch of a folder: the drop ends it.
struct Watch {
    id: u64,
    system: Arc<Mutex<RecommendedWatcher>>,
    folders: Folders,
}

impl Drop for Watch {
    fn drop(&mut self) {
        let mut folders = all(&self.folders);
        let Some(at) = folders.iter().position(|folder| folder.id == self.id) else { return };
        let gone = folders.swap_remove(at);
        let watched = folders.iter().any(|other| other.real == gone.real);
        drop(folders);
        if !watched {
            // The system does not watch a folder that went away.
            let mut system = self.system.lock().unwrap_or_else(PoisonError::into_inner);
            let _ = system.unwatch(&gone.real);
        }
    }
}

/// The error of the system. For the limit of inotify, it is the text of Node.
fn io_error(error: notify::Error) -> io::Error {
    match error.kind {
        notify::ErrorKind::Io(error) => error,
        notify::ErrorKind::MaxFilesWatch => {
            io::Error::other("ENOSPC: System limit for number of file watchers reached")
        }
        _ => io::Error::other(error),
    }
}
