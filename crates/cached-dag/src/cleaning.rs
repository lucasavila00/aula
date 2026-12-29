//! The cleaning of the folders.

use std::fs::{self, File};
use std::io::{self, ErrorKind};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Deserialize;

use crate::lock::lock_at;

/// The time between two calls of [`clean`].
pub const CLEAN_EVERY: Duration = Duration::from_secs(600);

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// A file with a use in this time stays.
pub const RECENT: Duration = Duration::from_secs(2 * DAY.as_secs());

/// How large the folder can be, and how long a file stays in it.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FolderLimit {
    /// The size of the folder on the disk, in 10^9 bytes. When it is larger, the files that nobody used for the longest time go.
    pub max_gigabytes: f64,
    /// A file that nobody used for this number of days goes.
    pub unused_days: u32,
}

impl FolderLimit {
    /// `max_gigabytes` in bytes.
    #[must_use]
    pub fn bytes(self) -> u64 {
        (self.max_gigabytes * 1e9).round() as u64
    }

    fn unused(self) -> Duration {
        DAY * self.unused_days
    }
}

/// A folder with kept results.
#[derive(Clone, Debug)]
pub struct Folder {
    /// Where it is.
    pub path: PathBuf,
    /// What stays in it.
    pub limit: FolderLimit,
}

/// A file in a [`Folder`].
#[derive(Clone, Debug)]
pub struct Found {
    /// Its path.
    pub path: PathBuf,
    /// What it takes of the disk, in bytes.
    pub bytes: u64,
    /// Its last use.
    pub used: SystemTime,
}

/// What [`clean`] needs of the file system.
pub trait CleanFiles {
    /// Each file in `folder` and in the folders below it.
    ///
    /// # Errors
    ///
    /// That of the system. A folder that is not there is one too.
    fn list(&self, folder: &Path) -> io::Result<Vec<Found>>;
    /// The last use of the file `path`.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn used(&self, path: &Path) -> io::Result<SystemTime>;
    /// Removes the file `path`. `false`: a program writes it, or moved or removed it at this moment.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn remove(&self, path: &Path) -> io::Result<bool>;
}

/// The files of the disk.
#[derive(Clone, Copy, Debug)]
pub struct Disk;

/// Marks `file` as used now, for a program that reads it only later: sets its modified time when it is older than one day.
/// [`clean`] keeps a file for [`RECENT`] after its last use, and a look at a time costs less than a new time. The file stays
/// as it is when this process cannot change it: that is no error.
///
/// # Errors
///
/// That of the system.
pub fn mark_used(file: &File) -> io::Result<()> {
    let now = SystemTime::now();
    if now.duration_since(file.metadata()?.modified()?).is_ok_and(|age| age < DAY) {
        return Ok(());
    }
    match file.set_modified(now) {
        Err(error)
            if [ErrorKind::PermissionDenied, ErrorKind::ReadOnlyFilesystem]
                .contains(&error.kind()) =>
        {
            Ok(())
        }
        done => done,
    }
}

/// The later one of the access time and the modified time.
fn last_use(file: &fs::Metadata) -> io::Result<SystemTime> {
    Ok(file.accessed()?.max(file.modified()?))
}

impl CleanFiles for Disk {
    fn list(&self, folder: &Path) -> io::Result<Vec<Found>> {
        let mut found = Vec::new();
        let mut folders = vec![folder.to_owned()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder)? {
                let entry = entry?;
                match present(entry.metadata())? {
                    Some(file) if file.is_dir() => folders.push(entry.path()),
                    Some(file) => found.push(Found {
                        path: entry.path(),
                        bytes: file.blocks() * 512,
                        used: last_use(&file)?,
                    }),
                    None => {}
                }
            }
        }
        Ok(found)
    }
    fn used(&self, path: &Path) -> io::Result<SystemTime> {
        last_use(&fs::symlink_metadata(path)?)
    }
    fn remove(&self, path: &Path) -> io::Result<bool> {
        // The remove is before the drop of the lock. A program that opened the file before it then sees that the file is gone.
        let _lock = if path.extension().is_some_and(|end| end == "part") {
            // The path can have the new file of another program now: only the lock of that file permits the remove.
            match lock_at(File::options().write(true).open(path)?, path)? {
                None => return Ok(false),
                lock => lock,
            }
        } else {
            None
        };
        fs::remove_file(path).map(|()| true)
    }
}

/// `None`: nothing is there. Another program can clean the same folder, or a command ended its work on a file.
pub(crate) fn present<T>(done: io::Result<T>) -> io::Result<Option<T>> {
    match done {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        done => done.map(Some),
    }
}

/// Cleans the `folders` at the time `now`.
///
/// # Errors
///
/// One line with the first error. The other files and folders are cleaned.
pub fn clean(folders: &[Folder], now: SystemTime, files: &dyn CleanFiles) -> Result<(), String> {
    let mut failed = None;
    let mut fails = |error: &io::Error, work: &str, path: &Path| {
        failed.get_or_insert_with(|| format!("cannot {work} {}: {error}", path.display()));
    };
    for Folder { path: folder, limit } in folders {
        let (most, unused) = (limit.bytes(), limit.unused());
        let mut found = match present(files.list(folder)) {
            Ok(found) => found.unwrap_or_default(),
            Err(error) => {
                fails(&error, "list", folder);
                continue;
            }
        };
        found.sort_unstable_by_key(|file| file.used);
        let mut bytes: u64 = found.iter().map(|file| file.bytes).sum();
        for file in found {
            // A time after `now` is a use of this moment.
            let age = now.duration_since(file.used).unwrap_or_default();
            if age < RECENT || (age < unused && bytes <= most) {
                break;
            }
            // A command can have used it after the list.
            let removed = match present(files.used(&file.path)) {
                Ok(Some(used)) if used != file.used => continue,
                Ok(Some(_)) => present(files.remove(&file.path)),
                other => other.map(|_| None),
            };
            match removed {
                Ok(Some(false)) => {}
                Ok(_) => bytes -= file.bytes,
                Err(error) => fails(&error, "remove", &file.path),
            }
        }
    }
    failed.map_or(Ok(()), Err)
}
