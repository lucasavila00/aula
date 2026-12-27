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
//! # The cleaning
//!
//! `clean` removes the files that nobody used for the time `unused` of the table. When the folder still has more than
//! `most` bytes, it removes the files that nobody used for the longest time, until the folder fits. The two programs call it
//! every 10 minutes (`EVERY`). A result that is gone is made again.
//!
//! The last use of a file is the later one of its access time and its modified time:
//!
//! | Mount option of the file system | What the access time says |
//! | --- | --- |
//! | `relatime`, the default of Linux | The last read, but it can be 24 hours too early: Linux writes it one time in 24 hours |
//! | `noatime` | The time when the file was made. A read does not change it. |
//!
//! So a file with a use in the last 2 days (`RECENT`) always stays, also when the folder has more than `most`. A build
//! takes 60 minutes at most, and it does not lose a file that it made or read. A command that finds a file and reads it only
//! later sets its modified time, when that time is older than one day.
//!
//! The job removes no folder: a command can write a file into it at the same moment.

use std::fs;
use std::io::{self, ErrorKind};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use aula_contract::SPEECH_FOLDER;

/// The time between two calls of [`clean`].
pub const EVERY: Duration = Duration::from_secs(600);

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// A file with a use in this time stays.
pub const RECENT: Duration = Duration::from_secs(2 * DAY.as_secs());

const MB: u64 = 1_000_000;

/// A kind of result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layer {
    /// The speech of a sentence.
    Speech,
    /// The predicted time of a sentence.
    Times,
    /// The measured speech of a cue.
    Measured,
}

impl Layer {
    /// Its folder in the asset cache.
    #[must_use]
    pub const fn folder(self) -> &'static str {
        match self {
            Self::Speech => SPEECH_FOLDER,
            Self::Times => "aula-times",
            Self::Measured => "aula-measured",
        }
    }
}

/// Where the results of a layer are.
#[derive(Clone, Debug)]
pub enum Storage {
    /// A folder of the disk.
    Disk {
        /// The folder.
        folder: PathBuf,
        /// The bytes of the disk that the folder can have.
        most: u64,
        /// A file that nobody used for this time goes.
        unused: Duration,
    },
}

/// The storage of each layer, for the asset cache `cache`.
#[must_use]
pub fn storage(cache: &Path) -> [Storage; 3] {
    let disk = |layer: Layer, most, days| Storage::Disk {
        folder: cache.join(layer.folder()),
        most,
        unused: DAY * days,
    };
    [
        // About 170 KB for a sentence: 60,000 sentences, or 200 videos by 6 voices. It is slow to make, and a speech server
        // can take money for it.
        disk(Layer::Speech, 10_000 * MB, 90),
        // 4 KB of the disk for a file: about 120,000 sentences or cues. The voice of the computer makes them again.
        disk(Layer::Times, 500 * MB, 30),
        disk(Layer::Measured, 500 * MB, 30),
    ]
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
    /// Removes the file `path`.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn remove(&self, path: &Path) -> io::Result<()>;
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
    fn remove(&self, path: &Path) -> io::Result<()> {
        fs::remove_file(path)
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
    for Storage::Disk { folder, most, unused } in storage {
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
            if age < RECENT || (age < *unused && bytes <= *most) {
                break;
            }
            // A command can have used it after the list.
            let removed = match present(files.used(&file.path)) {
                Ok(Some(used)) if used != file.used => continue,
                Ok(Some(_)) => present(files.remove(&file.path)),
                other => other.map(|_| None),
            };
            match removed {
                Ok(_) => bytes -= file.bytes,
                Err(error) => fails(&error, "remove", &file.path),
            }
        }
    }
    failed.map_or(Ok(()), Err)
}
