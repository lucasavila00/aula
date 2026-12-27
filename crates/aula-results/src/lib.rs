//! The results that aula keeps on the disk, so that the next command does not make them again: where each kind is, and
//! the job that cleans the folders.
//!
//! It is a separate crate because two programs clean the folders: the background process of `aula`
//! (`crates/aula-daemon`), and the git + build server of aula-cloud (`crates/aula-cloud-git-build`), which does not have
//! the runtime of the commands.
//!
//! # The layers
//!
//! A layer is one kind of result. `storage` is the table with the place of each one. The folders are in the asset cache,
//! next to `cdn/`, which has the files that aula downloads. `cdn/` is no layer, and the job never looks at it.
//!
//! Each folder has a limit (`CacheLimits`):
//!
//! | Where | The limits |
//! | --- | --- |
//! | aula-cloud | `cache` of the settings file of the install, with each folder |
//! | A computer | `cache` of `~/.config/aula/config.jsonc` (`Config` of `crates/aula-daemon`), and `BUILT_IN` for the other folders |
//!
//! # The cleaning
//!
//! `clean` removes the files that nobody used for the time of the limit of their folder (`FolderLimit`). When the folder is
//! still too large, it removes the files that nobody used for the longest time, until the folder fits. The two programs call it
//! every 10 minutes (`EVERY`). A result that is gone is made again.
//!
//! The last use of a file is the later one of its access time and its modified time:
//!
//! | Mount option of the file system | What the access time says |
//! | --- | --- |
//! | `relatime`, the default of Linux | The last read, but it can be 24 hours too early: Linux writes it one time in 24 hours |
//! | `noatime` | The time when the file was made. A read does not change it. |
//!
//! So a file with a use in the last 2 days (`RECENT`) always stays, also when the folder is too large. A build
//! takes 60 minutes at most, and it does not lose a file that it made or read. A command that finds a file and reads it only
//! later sets its modified time, when that time is older than one day.
//!
//! A program writes a result to `<name>.part`, and has the lock of this file until the result has its name. The job never removes a
//! file whose lock is taken. The file of a program that was killed has no lock, and goes as each other one.
//!
//! The job removes no folder: a command can write a file into it at the same moment.

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use aula_contract::{MEASURED_FOLDER, SPEECH_FOLDER, TIMES_FOLDER};
use serde::Deserialize;

/// The time between two calls of [`clean`].
pub const EVERY: Duration = Duration::from_secs(600);

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// A file with a use in this time stays.
pub const RECENT: Duration = Duration::from_secs(2 * DAY.as_secs());

/// The least days of [`FolderLimit::unused_days`]: a file with a use in the time [`RECENT`] stays.
const LEAST_DAYS: u32 = 3;

/// How large the folder of a layer can be, and how long a file stays in it.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FolderLimit {
    /// The size of the folder on the disk, in 10^9 bytes. When it is larger, the files that nobody used for the longest time go.
    pub max_gigabytes: f64,
    /// A file that nobody used for this number of days goes.
    pub unused_days: u32,
}

impl FolderLimit {
    fn bytes(self) -> u64 {
        (self.max_gigabytes * 1e9).round() as u64
    }

    fn unused(self) -> Duration {
        DAY * self.unused_days
    }
}

/// The limit of the folder of each layer: `cache` of a settings file. The one of aula-cloud has each limit. The one of a
/// computer can have some of them: `CacheLimits<Option<FolderLimit>>`.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CacheLimits<L = FolderLimit> {
    /// The speech of the sentences.
    pub speech: L,
    /// The predicted times of the sentences.
    pub times: L,
    /// The measured times of the speech.
    pub measured: L,
}

impl<L: Copy + Into<Option<FolderLimit>>> CacheLimits<L> {
    /// Looks for a number that is too small.
    ///
    /// # Errors
    ///
    /// The setting with the number, and what it must be.
    pub fn check(&self) -> Result<(), String> {
        let Self { speech, times, measured } = *self;
        for (name, limit) in [("speech", speech), ("times", times), ("measured", measured)] {
            let Some(limit) = limit.into() else { continue };
            let FolderLimit { max_gigabytes, unused_days } = limit;
            if limit.bytes() == 0 {
                return Err(format!(
                    "cache.{name}.maxGigabytes is {max_gigabytes}, but it must be larger than 0"
                ));
            }
            if unused_days < LEAST_DAYS {
                return Err(format!(
                    "cache.{name}.unusedDays is {unused_days}, but it must be {LEAST_DAYS} or more: a file that was used in \
                     the last 2 days always stays"
                ));
            }
        }
        Ok(())
    }
}

impl CacheLimits<Option<FolderLimit>> {
    /// These limits, and those of aula for the other folders.
    #[must_use]
    pub fn or_built_in(self) -> CacheLimits {
        let Self { speech, times, measured } = self;
        CacheLimits {
            speech: speech.unwrap_or(BUILT_IN.speech),
            times: times.unwrap_or(BUILT_IN.times),
            measured: measured.unwrap_or(BUILT_IN.measured),
        }
    }
}

/// The limits on a computer whose person gives none.
pub const BUILT_IN: CacheLimits = CacheLimits {
    // About 170 KB for a sentence: 60,000 sentences, or 200 videos by 6 voices. It is slow to make, and a speech server can
    // take money for it.
    speech: FolderLimit { max_gigabytes: 10.0, unused_days: 90 },
    // 4 KB of the disk for a file: about 120,000 sentences or cues. The voice of the computer makes them again.
    times: FolderLimit { max_gigabytes: 0.5, unused_days: 30 },
    measured: FolderLimit { max_gigabytes: 0.5, unused_days: 30 },
};

/// Where the results of a layer are.
#[derive(Clone, Debug)]
pub enum Storage {
    /// A folder of the disk.
    Disk {
        /// The folder.
        folder: PathBuf,
        /// What stays in it.
        limit: FolderLimit,
    },
}

/// The storage of each layer, for the asset cache `cache`.
#[must_use]
pub fn storage(cache: &Path, limits: &CacheLimits) -> [Storage; 3] {
    let CacheLimits { speech, times, measured } = *limits;
    let disk = |folder: &str, limit| Storage::Disk { folder: cache.join(folder), limit };
    [disk(SPEECH_FOLDER, speech), disk(TIMES_FOLDER, times), disk(MEASURED_FOLDER, measured)]
}

/// A file of a layer.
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
pub trait Files {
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
    /// Removes the file `path`. `false`: it stays, because a program writes it.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn remove(&self, path: &Path) -> io::Result<bool>;
}

/// The files of the disk.
#[derive(Clone, Copy, Debug)]
pub struct Disk;

/// The later one of the access time and the modified time.
fn last_use(file: &fs::Metadata) -> io::Result<SystemTime> {
    Ok(file.accessed()?.max(file.modified()?))
}

impl Files for Disk {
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
            let part = File::options().write(true).open(path)?;
            match part.try_lock() {
                Err(TryLockError::WouldBlock) => return Ok(false),
                done => done.map(|()| Some(part))?,
            }
        } else {
            None
        };
        fs::remove_file(path).map(|()| true)
    }
}

/// `None`: nothing is there. Another program can clean the same folder, or a command ended its work on a file.
fn present<T>(done: io::Result<T>) -> io::Result<Option<T>> {
    match done {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        done => done.map(Some),
    }
}

/// Cleans the folders of `storage` at the time `now`.
///
/// # Errors
///
/// One line with the first error. The other files and folders are cleaned.
pub fn clean(storage: &[Storage], now: SystemTime, files: &dyn Files) -> Result<(), String> {
    let mut failed = None;
    let mut fails = |error: &io::Error, work: &str, path: &Path| {
        failed.get_or_insert_with(|| format!("cannot {work} {}: {error}", path.display()));
    };
    for Storage::Disk { folder, limit } in storage {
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
