//! The cleaning of the folders.

use std::fs::{self, File};
use std::io::{self, ErrorKind};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::lock::lock_at;

/// The time between two calls of [`clean`].
pub const CLEAN_EVERY: Duration = Duration::from_secs(600);

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// A file with a use in this time stays.
const RECENT: Duration = Duration::from_secs(2 * DAY.as_secs());

/// How large the folder can be, and how long a file stays in it.
#[derive(Clone, Copy, Debug)]
pub struct FolderLimit {
    /// The size of the folder on the disk, in bytes. When it is larger, the files that nobody used for the longest time go.
    pub bytes: u64,
    /// A file that nobody used for this time goes.
    pub unused: Duration,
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
struct Found {
    /// Its path.
    path: PathBuf,
    /// What it takes of the disk, in bytes.
    bytes: u64,
    /// Its last use.
    used: SystemTime,
}

/// What [`clean`] needs of the file system. A test has files with errors that no disk gives when a test asks for them.
trait CleanFiles {
    /// Each file in `folder` and in the folders below it. A folder that is not there is an error.
    fn list(&self, folder: &Path) -> io::Result<Vec<Found>>;
    /// The last use of the file `path`.
    fn used(&self, path: &Path) -> io::Result<SystemTime>;
    /// Removes the file `path`. `false`: a program writes it, or moved or removed it at this moment.
    fn remove(&self, path: &Path) -> io::Result<bool>;
}

/// The files of the disk, with the rights of this process.
#[derive(Clone, Copy, Debug, Default)]
pub struct Disk {
    /// The rights that a new file or folder does not get, more than those of the umask of this process. 0 for a process that
    /// works for one person. A process with the umask 0 that works for many gives the one of each person here.
    pub umask: u32,
}

/// Marks `file` as used now, for a program that reads it only later: sets its modified time when it is older than one day.
/// [`clean`] keeps a file for 2 days after its last use, and a look at a time costs less than a new time. The file stays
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
pub fn clean(folders: &[Folder], now: SystemTime) -> Result<(), String> {
    clean_in(&Disk::default(), folders, now)
}

fn clean_in(files: &dyn CleanFiles, folders: &[Folder], now: SystemTime) -> Result<(), String> {
    let mut failed = None;
    let mut fails = |error: &io::Error, work: &str, path: &Path| {
        failed.get_or_insert_with(|| format!("cannot {work} {}: {error}", path.display()));
    };
    for Folder { path: folder, limit } in folders {
        let FolderLimit { bytes: most, unused } = *limit;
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

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::BTreeMap;

    use super::*;

    fn now() -> SystemTime {
        SystemTime::UNIX_EPOCH + DAY * 1000
    }

    /// Files in memory: the path, the bytes, and the days since the last use. A file with the name `stuck` cannot be removed,
    /// and a command reads the file `read` after the cleaning listed it.
    struct Fake(RefCell<BTreeMap<PathBuf, (u64, u32)>>);

    impl CleanFiles for Fake {
        fn list(&self, folder: &Path) -> io::Result<Vec<Found>> {
            let files = self.0.borrow();
            let inside = files.iter().filter(|(path, _)| path.starts_with(folder));
            let found: Vec<_> = inside
                .map(|(path, (bytes, days))| Found {
                    path: path.clone(),
                    bytes: *bytes,
                    used: now() - DAY * *days,
                })
                .collect();
            if found.is_empty() { Err(ErrorKind::NotFound.into()) } else { Ok(found) }
        }
        fn used(&self, path: &Path) -> io::Result<SystemTime> {
            let read = path.ends_with("read");
            Ok(if read { now() } else { now() - DAY * self.0.borrow()[path].1 })
        }
        fn remove(&self, path: &Path) -> io::Result<bool> {
            if path.ends_with("stuck") {
                return Err(ErrorKind::PermissionDenied.into());
            }
            self.0.borrow_mut().remove(path);
            Ok(true)
        }
    }

    /// What stays of `files` in folders that can have 100 bytes and keep a file for 30 days, and the error.
    fn left(files: &[(&str, u64, u32)]) -> (Vec<String>, Result<(), String>) {
        let files = files.iter().map(|(path, bytes, days)| (path.into(), (*bytes, *days)));
        let files = Fake(RefCell::new(files.collect()));
        let limit = FolderLimit { bytes: 100, unused: DAY * 30 };
        let folder = |path: &str| Folder { path: path.into(), limit };
        let done = clean_in(&files, &[folder("/none"), folder("/a"), folder("/b")], now());
        let left = files.0.borrow().keys().map(|path| path.display().to_string()).collect();
        (left, done)
    }

    #[test]
    fn the_unused_files_go_and_then_the_oldest_until_the_folder_fits() {
        let (stay, done) = left(&[
            ("/a/29-days", 10, 29),
            ("/a/30-days", 10, 30),
            ("/a/deep/31-days", 10, 31),
            ("/b/10-days", 60, 10),
            ("/b/20-days", 60, 20),
            ("/b/9-days", 40, 9),
            ("/cdn/900-days", 900, 900),
        ]);
        assert_eq!(stay, ["/a/29-days", "/b/10-days", "/b/9-days", "/cdn/900-days"]);
        done.unwrap();
    }

    #[test]
    fn a_file_of_the_last_2_days_stays() {
        let (stay, done) = left(&[("/a/new", 200, 0), ("/a/1-day", 200, 1), ("/a/2-days", 1, 2)]);
        assert_eq!(stay, ["/a/1-day", "/a/new"]);
        done.unwrap();
    }

    #[test]
    fn a_file_that_a_command_reads_during_the_cleaning_stays() {
        let (stay, done) = left(&[("/a/old", 10, 40), ("/a/read", 10, 40)]);
        assert_eq!(stay, ["/a/read"]);
        done.unwrap();
    }

    #[test]
    fn an_error_does_not_stop_the_cleaning() {
        let (stay, done) = left(&[("/a/old", 1, 40), ("/a/stuck", 1, 50), ("/b/old", 1, 40)]);
        assert_eq!(stay, ["/a/stuck"]);
        assert_eq!(done.unwrap_err(), "cannot remove /a/stuck: permission denied");
    }
}
