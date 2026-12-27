//! The lock of a kept result.

use std::fs::{File, TryLockError};
use std::io::{self, ErrorKind, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tokio::time::sleep;

/// The time between two looks at a lock that another one has.
const LOOK: Duration = Duration::from_millis(10);

/// What the lock needs of the file system. The program gives its own implementation, so that it can limit the files that the
/// work reaches.
pub trait ResultFiles: Send + Sync {
    /// The bytes of the file `path`.
    ///
    /// # Errors
    ///
    /// That of the system. `NotFound`: there is no result.
    fn read(&self, path: &Path) -> io::Result<Vec<u8>>;
    /// Makes the folder `path` and those above it that are not there.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn make_folder(&self, path: &Path) -> io::Result<()>;
    /// Opens the file `path` to write it, new when it is not there and with its bytes when it is, and takes its lock with
    /// [`take_lock`].
    ///
    /// # Errors
    ///
    /// That of the system.
    fn lock(&self, path: &Path) -> io::Result<Option<File>>;
    /// Moves `from` to `to`.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    /// Removes the file `path`.
    ///
    /// # Errors
    ///
    /// That of the system.
    fn remove_file(&self, path: &Path) -> io::Result<()>;
}

/// Takes the lock of `file`. `at` gives the number of the disk and the number of the file at its path. `None`: another
/// program or thread has the lock, or it moved or removed the file at this moment. The drop of the file gives the lock back.
///
/// # Errors
///
/// That of the system.
pub fn take_lock(
    file: File,
    at: impl FnOnce() -> io::Result<(u64, u64)>,
) -> io::Result<Option<File>> {
    match file.try_lock() {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => return Ok(None),
        Err(TryLockError::Error(error)) => return Err(error),
    }
    // The one that had the lock can have given the file its final name, and another one can have a new file at this path.
    let own = file.metadata()?;
    match at() {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        at => Ok((at? == (own.dev(), own.ino())).then_some(file)),
    }
}

/// What [`claim`] gives.
pub enum Claim {
    /// The bytes of the file.
    Here(Vec<u8>),
    /// The caller makes the result.
    Own(Making),
    /// Another program or another piece of work makes it. [`free`] waits for its end.
    Taken,
}

/// The lock of a result that is not there. The drop gives the lock back.
pub struct Making {
    files: Arc<dyn ResultFiles>,
    path: PathBuf,
    part: PathBuf,
    file: File,
    kept: bool,
}

impl Making {
    /// Writes the result, and gives it its name.
    ///
    /// # Errors
    ///
    /// One line with the work that failed, its file and the error of the system.
    pub fn keep(mut self, bytes: &[u8]) -> Result<(), String> {
        // A program that was killed can leave a part of its bytes.
        let written = self.file.set_len(0).and_then(|()| self.file.write_all(bytes));
        let written = written.and_then(|()| self.files.rename(&self.part, &self.path));
        self.kept = written.is_ok();
        written.map_err(failed("write", &self.path))
    }
}

impl Drop for Making {
    fn drop(&mut self) {
        if !self.kept {
            // This one has the lock, so the file is its own. The job that cleans the folder removes one that stays.
            let _ = self.files.remove_file(&self.part);
        }
    }
}

fn failed(work: &str, path: &Path) -> impl FnOnce(io::Error) -> String {
    let work = format!("{work} {}", path.display());
    move |error| format!("cannot {work}: {error}")
}

fn read(files: &dyn ResultFiles, path: &Path) -> Result<Option<Vec<u8>>, String> {
    match files.read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(failed("read", path)(error)),
    }
}

/// The result at `path`, or its lock. It does not wait.
///
/// # Errors
///
/// One line with the work that failed, its file and the error of the system.
pub fn claim(files: &Arc<dyn ResultFiles>, path: &Path) -> Result<Claim, String> {
    if let Some(bytes) = read(&**files, path)? {
        return Ok(Claim::Here(bytes));
    }
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".part");
    let part = path.with_file_name(name);
    files.make_folder(path.parent().unwrap_or(path)).map_err(failed("write", path))?;
    let Some(file) = files.lock(&part).map_err(failed("lock", &part))? else {
        return Ok(Claim::Taken);
    };
    let making =
        Making { files: Arc::clone(files), path: path.to_owned(), part, file, kept: false };
    // Another one can have made it before this lock.
    Ok(read(&**files, path)?.map_or(Claim::Own(making), Claim::Here))
}

/// Waits until no one makes the result at `path`: it is there, or the caller can try to get its lock.
///
/// # Errors
///
/// One line with the work that failed, its file and the error of the system.
pub async fn free(files: &Arc<dyn ResultFiles>, path: &Path) -> Result<(), String> {
    while matches!(claim(files, path)?, Claim::Taken) {
        sleep(LOOK).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, SystemTime};
    use std::{fs, thread};

    use super::*;
    use crate::{Disk, Folder, FolderLimit, clean};

    const DAY: Duration = Duration::from_secs(24 * 60 * 60);

    /// A folder of `CACHED_JOBS_TEST_FOLDER`, to try another file system, or a temporary one.
    fn folder() -> tempfile::TempDir {
        std::env::var_os("CACHED_JOBS_TEST_FOLDER")
            .map_or_else(tempfile::tempdir, tempfile::tempdir_in)
            .unwrap()
    }

    /// The limit of a folder that is always too large.
    fn limit(unused_days: u32) -> FolderLimit {
        FolderLimit { max_gigabytes: 0.0, unused_days }
    }

    /// The files of the disk.
    struct Real;

    impl ResultFiles for Real {
        fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
            fs::read(path)
        }
        fn make_folder(&self, path: &Path) -> io::Result<()> {
            fs::create_dir_all(path)
        }
        fn lock(&self, path: &Path) -> io::Result<Option<File>> {
            let file = File::options().write(true).create(true).truncate(false).open(path)?;
            take_lock(file, || path.metadata().map(|at| (at.dev(), at.ino())))
        }
        fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
            fs::rename(from, to)
        }
        fn remove_file(&self, path: &Path) -> io::Result<()> {
            fs::remove_file(path)
        }
    }

    fn disk() -> Arc<dyn ResultFiles> {
        Arc::new(Real)
    }

    /// The result at `path`, which `make` makes when no other thread does.
    fn one_time(files: &Arc<dyn ResultFiles>, path: &Path, make: impl Fn() -> Vec<u8>) -> Vec<u8> {
        loop {
            match claim(files, path).unwrap() {
                Claim::Here(bytes) => return bytes,
                Claim::Own(making) => {
                    let bytes = make();
                    making.keep(&bytes).unwrap();
                    return bytes;
                }
                Claim::Taken => thread::yield_now(),
            }
        }
    }

    #[test]
    fn many_threads_make_each_result_one_time() {
        let folder = folder();
        let (files, inside) = (disk(), folder.path().join("results"));
        let results: Vec<_> = (0..50).map(|i| (AtomicUsize::new(0), vec![b'a'; i])).collect();
        thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    for (i, (made, whole)) in results.iter().enumerate() {
                        let make = || {
                            made.fetch_add(1, Ordering::Relaxed);
                            thread::yield_now();
                            whole.clone()
                        };
                        assert_eq!(one_time(&files, &inside.join(i.to_string()), make), *whole);
                    }
                });
            }
        });
        assert!(results.iter().all(|(made, _)| made.load(Ordering::Relaxed) == 1));
        assert_eq!(fs::read_dir(inside).unwrap().count(), 50, "a file .part stays");
    }

    #[test]
    fn the_job_leaves_a_file_that_a_program_writes() {
        let folder = folder();
        let path = folder.path().join("a");
        let part = folder.path().join("a.part");
        let folders = [Folder { path: folder.path().into(), limit: limit(1) }];
        let clean = || clean(&folders, SystemTime::now() + 9 * DAY, &Disk).unwrap();
        one_time(&disk(), &path, || {
            clean();
            assert!(part.exists());
            b"a".to_vec()
        });
        assert_eq!(fs::read(&path).unwrap(), b"a");
        // What a program that was killed left.
        fs::write(&part, "half").unwrap();
        clean();
        assert!(!part.exists());
    }

    /// For the job, each file is old. It removes what the threads made, also between two of their steps.
    #[test]
    fn the_job_breaks_no_result_that_many_threads_need() {
        let folder = folder();
        let path = folder.path().join("a");
        let folders = [Folder { path: folder.path().into(), limit: limit(0) }];
        let run = AtomicUsize::new(4);
        thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    for _ in 0..200 {
                        let bytes = one_time(&disk(), &path, || vec![b'a'; 100_000]);
                        assert!(bytes == vec![b'a'; 100_000], "a part of the result");
                    }
                    run.fetch_sub(1, Ordering::Relaxed);
                });
            }
            while run.load(Ordering::Relaxed) > 0 {
                clean(&folders, SystemTime::now() + 9 * DAY, &Disk).unwrap();
            }
        });
    }

    #[test]
    fn work_that_ends_with_no_result_leaves_no_file() {
        let folder = folder();
        let (files, path) = (disk(), folder.path().join("a"));
        let Claim::Own(making) = claim(&files, &path).unwrap() else { panic!("no one has it") };
        assert!(matches!(claim(&files, &path).unwrap(), Claim::Taken));
        drop(making);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
        assert!(matches!(claim(&files, &path).unwrap(), Claim::Own(_)));
    }
}
