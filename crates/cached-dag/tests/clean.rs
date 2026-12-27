//! The cleaning of the folders of the results.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use cached_dag::{CleanFiles, Folder, FolderLimit, Found, clean};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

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
    let limit = FolderLimit { max_gigabytes: 100e-9, unused_days: 30 };
    let folder = |path: &str| Folder { path: path.into(), limit };
    let done = clean(&[folder("/none"), folder("/a"), folder("/b")], now(), &files);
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
