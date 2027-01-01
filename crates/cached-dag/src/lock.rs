//! The lock of a kept result.

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tokio::time::sleep;

use crate::cleaning::present;
use crate::{Disk, NodeError};

/// The time between two looks at a lock that another one has.
const LOOK: Duration = Duration::from_millis(10);

/// What the lock needs of the file system. The program gives its own implementation, so that it can limit the files that the
/// work reaches.
pub trait LockFiles: Send + Sync {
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

impl LockFiles for Disk {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        fs::read(path)
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        fs::DirBuilder::new().recursive(true).mode(0o777 & !self.umask).create(path)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        let mut open = File::options();
        open.write(true).create(true).truncate(false).mode(0o666 & !self.umask);
        lock_at(open.open(path)?, path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }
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

/// Takes the lock of `file`, which was opened at `path`, with [`take_lock`].
pub(crate) fn lock_at(file: File, path: &Path) -> io::Result<Option<File>> {
    take_lock(file, || path.metadata().map(|at| (at.dev(), at.ino())))
}

/// What [`claim`] and [`claim_as`] give.
pub enum Claim<T, R = Vec<u8>> {
    /// The result that is there: the bytes of the file, or what [`claim_as`] read of it.
    Here(R),
    /// The caller makes the result, in its turn.
    Own(Making, T),
}

/// A result at one moment.
enum Now<R> {
    /// What was read of the file.
    Here(R),
    /// It is not there, and this is its lock.
    Free(Making),
    /// Another program or another piece of work makes it.
    Taken,
}

/// The lock of a result that is not there. The drop gives the lock back.
pub struct Making {
    files: Arc<dyn LockFiles>,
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
    /// [`NodeError::File`].
    pub fn keep(mut self, bytes: &[u8]) -> Result<(), NodeError> {
        self.write(bytes)?;
        self.finish()
    }

    /// Writes the next part of a large result. After the last one, call [`Making::finish`].
    ///
    /// # Errors
    ///
    /// [`NodeError::File`].
    pub fn write(&mut self, bytes: &[u8]) -> Result<(), NodeError> {
        self.file.write_all(bytes).map_err(failed("write", &self.path))
    }

    /// The file of the result, which has no bytes: for code that writes to a file. Then call [`Making::finish`].
    ///
    /// # Errors
    ///
    /// [`NodeError::File`].
    pub fn file(&self) -> Result<File, NodeError> {
        self.file.try_clone().map_err(failed("write", &self.path))
    }

    /// Gives the result its name. All its bytes are written.
    ///
    /// # Errors
    ///
    /// [`NodeError::File`].
    pub fn finish(mut self) -> Result<(), NodeError> {
        let named = self.files.rename(&self.part, &self.path);
        self.kept = named.is_ok();
        named.map_err(failed("write", &self.path))
    }

    /// Gives the name of the result to the folder `made`, which is complete and on the same disk: for a result that is a
    /// folder, and not the file [`Making::file`].
    ///
    /// # Errors
    ///
    /// [`NodeError::File`].
    pub fn finish_folder(self, made: &Path) -> Result<(), NodeError> {
        // The drop removes the file, which was only the lock.
        self.files.rename(made, &self.path).map_err(failed("write", &self.path))
    }
}

impl Drop for Making {
    fn drop(&mut self) {
        if !self.kept {
            // This one has the lock, so the file is its own. The cleaning of the folder removes one that stays.
            let _ = self.files.remove_file(&self.part);
        }
    }
}

fn failed(work: &str, path: &Path) -> impl FnOnce(io::Error) -> NodeError {
    let work = format!("{work} {}", path.display());
    move |error| NodeError::File(format!("cannot {work}: {error}"))
}

/// The result at `path`, as `read` reads it, or its lock. It does not wait.
fn look<R>(
    files: &Arc<dyn LockFiles>,
    path: &Path,
    read: impl Fn() -> io::Result<R>,
) -> Result<Now<R>, NodeError> {
    let read = || present(read()).map_err(failed("read", path));
    if let Some(here) = read()? {
        return Ok(Now::Here(here));
    }
    let mut name = path.file_name().unwrap_or_default().to_owned();
    name.push(".part");
    let part = path.with_file_name(name);
    files.make_folder(path.parent().unwrap_or(path)).map_err(failed("write", path))?;
    let Some(file) = files.lock(&part).map_err(failed("lock", &part))? else {
        return Ok(Now::Taken);
    };
    // A program that was killed can leave a part of its bytes.
    file.set_len(0).map_err(failed("write", &part))?;
    let making =
        Making { files: Arc::clone(files), path: path.to_owned(), part, file, kept: false };
    // Another one can have made it before this lock.
    Ok(read()?.map_or(Now::Free(making), Now::Here))
}

/// The result at `path`, or its lock and a turn to make it.
///
/// `turn` waits for what the work needs, for example a place in a queue. A result that is there needs no turn. While another one
/// makes the result, this waits with no turn and no lock.
///
/// # Errors
///
/// [`NodeError::File`], or that of `turn`.
pub async fn claim<T, E: From<NodeError>, F: Future<Output = Result<T, E>>>(
    files: &Arc<dyn LockFiles>,
    path: &Path,
    turn: impl Fn() -> F,
) -> Result<Claim<T>, E> {
    claim_as(files, path, || files.read(path), turn).await
}

/// As [`claim`], for a large result: `read` reads the file that is there, for example with [`File::open`]. The bytes of an
/// open file stay until its drop, also when the cleaning removes the file.
///
/// # Errors
///
/// As [`claim`].
pub async fn claim_as<R, T, E: From<NodeError>, F: Future<Output = Result<T, E>>>(
    files: &Arc<dyn LockFiles>,
    path: &Path,
    read: impl Fn() -> io::Result<R>,
    turn: impl Fn() -> F,
) -> Result<Claim<T, R>, E> {
    loop {
        if let Some(here) = present(read()).map_err(failed("read", path))? {
            return Ok(Claim::Here(here));
        }
        let turn = turn().await?;
        match look(files, path, &read)? {
            Now::Here(here) => return Ok(Claim::Here(here)),
            Now::Free(making) => return Ok(Claim::Own(making, turn)),
            Now::Taken => drop(turn),
        }
        while matches!(look(files, path, &read)?, Now::Taken) {
            sleep(LOOK).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::thread;
    use std::time::{Duration, SystemTime};

    use super::*;
    use crate::{Folder, FolderLimit, clean};

    const DAY: Duration = Duration::from_secs(24 * 60 * 60);

    /// A folder of `CACHED_DAG_TEST_FOLDER`, to try another file system, or a temporary one.
    fn folder() -> tempfile::TempDir {
        std::env::var_os("CACHED_DAG_TEST_FOLDER")
            .map_or_else(tempfile::tempdir, tempfile::tempdir_in)
            .unwrap()
    }

    /// The limit of a folder that is always too large.
    fn limit(unused_days: u32) -> FolderLimit {
        FolderLimit { bytes: 0, unused: DAY * unused_days }
    }

    fn disk() -> Arc<dyn LockFiles> {
        Arc::new(Disk::default())
    }

    /// The result at `path`, which `make` makes when no other thread does.
    fn one_time(files: &Arc<dyn LockFiles>, path: &Path, make: impl Fn() -> Vec<u8>) -> Vec<u8> {
        loop {
            match look(files, path, || fs::read(path)).unwrap() {
                Now::Here(bytes) => return bytes,
                Now::Free(making) => {
                    let bytes = make();
                    making.keep(&bytes).unwrap();
                    return bytes;
                }
                Now::Taken => thread::yield_now(),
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
    fn the_cleaning_leaves_a_file_that_a_program_writes() {
        let folder = folder();
        let path = folder.path().join("a");
        let part = folder.path().join("a.part");
        let folders = [Folder { path: folder.path().into(), limit: limit(1) }];
        let clean = || clean(&folders, SystemTime::now() + 9 * DAY).unwrap();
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
        // The next program that makes the result writes over it.
        fs::write(&part, "half").unwrap();
        one_time(&disk(), &path, || b"b".to_vec());
        assert_eq!(fs::read(&path).unwrap(), b"b");
    }

    /// For the cleaning, each file is old. It removes what the threads made, also between two of their steps.
    #[test]
    fn the_cleaning_breaks_no_result_that_many_threads_need() {
        let folder = folder();
        let path = folder.path().join("a");
        let folders = [Folder { path: folder.path().into(), limit: limit(0) }];
        let work = || {
            for _ in 0..200 {
                let bytes = one_time(&disk(), &path, || vec![b'a'; 100_000]);
                assert!(bytes == vec![b'a'; 100_000], "a part of the result");
            }
        };
        thread::scope(|scope| {
            let threads = [(); 4].map(|()| scope.spawn(work));
            // A thread that panics is finished too: the scope then fails the test.
            while threads.iter().any(|thread| !thread.is_finished()) {
                clean(&folders, SystemTime::now() + 9 * DAY).unwrap();
            }
        });
    }

    #[test]
    fn work_that_ends_with_no_result_leaves_no_file() {
        let folder = folder();
        let (files, path) = (disk(), folder.path().join("a"));
        let Now::Free(making) = look(&files, &path, || fs::read(&path)).unwrap() else {
            panic!("no one has it")
        };
        assert!(matches!(look(&files, &path, || fs::read(&path)).unwrap(), Now::Taken));
        drop(making);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
        assert!(matches!(look(&files, &path, || fs::read(&path)).unwrap(), Now::Free(_)));
    }
}
