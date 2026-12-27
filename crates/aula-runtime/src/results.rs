//! The results in the asset cache: the speech, its times and the measured cues. A result is made one time, also when two
//! programs, or two pieces of work of one program, need it at the same moment.
//!
//! The file that a result is written to, `<name>.part`, is also its lock (`Files::lock`). When a program ends or is killed,
//! the system frees its lock, and the next program makes the result.
//!
//! Work that has a place of the gate, or a turn of the speech server, never waits for a lock: it gives its place back, waits
//! with `free`, and tries again. So no work that has a lock waits for one that waits for a lock. A lock is also an open file,
//! and a command has no more of them than places and turns.

use std::fs::File;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::time::sleep;

use crate::Files;
use crate::host::Failure;
use crate::limits::LOOK;

/// A result at one moment.
pub enum Found<T> {
    /// It is there.
    Here(T),
    /// Another program or another piece of work makes it.
    Taken,
}

/// What `claim` gives.
pub enum Claim {
    /// The bytes of the file.
    Here(Vec<u8>),
    /// The caller makes the result.
    Own(Making),
    /// Another program or another piece of work makes it. `free` waits for its end.
    Taken,
}

/// The lock of a result that is not there. The drop gives the lock back.
pub struct Making {
    files: Arc<dyn Files>,
    path: PathBuf,
    part: PathBuf,
    file: File,
    kept: bool,
}

impl Making {
    /// Writes the result.
    pub fn keep(mut self, bytes: &[u8]) -> Result<(), Failure> {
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
            // This one has the lock, so the file is its own. The job that cleans the asset cache removes one that stays.
            let _ = self.files.remove_file(&self.part);
        }
    }
}

fn failed(work: &str, path: &Path) -> impl FnOnce(io::Error) -> Failure {
    let work = format!("{work} {}", path.display());
    move |error| Failure::of_file(&error, &work)
}

fn read(files: &dyn Files, path: &Path) -> Result<Option<Vec<u8>>, Failure> {
    match files.read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(failed("read", path)(error)),
    }
}

/// The result at `path`, or its lock. It does not wait.
pub fn claim(files: &Arc<dyn Files>, path: &Path) -> Result<Claim, Failure> {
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
pub async fn free(files: &Arc<dyn Files>, path: &Path) -> Result<(), Failure> {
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

    use aula_results::{FolderLimit, Storage, clean};

    use super::*;
    use crate::{Disk, Folders};

    const DAY: Duration = Duration::from_secs(24 * 60 * 60);

    /// A folder of `AULA_TEST_FOLDER`, to try another file system, or a temporary one.
    fn folder() -> tempfile::TempDir {
        std::env::var_os("AULA_TEST_FOLDER")
            .map_or_else(tempfile::tempdir, tempfile::tempdir_in)
            .unwrap()
    }

    /// The limit of a folder that is always too large.
    fn limit(unused_days: u32) -> FolderLimit {
        FolderLimit { max_gigabytes: 0.0, unused_days }
    }

    fn disk() -> Arc<dyn Files> {
        Arc::new(Disk::default())
    }

    /// The result at `path`, which `make` makes when no other thread does.
    fn one_time(files: &Arc<dyn Files>, path: &Path, make: impl Fn() -> Vec<u8>) -> Vec<u8> {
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

    /// Each thread opens the files itself, as a program does.
    #[test]
    fn many_threads_make_each_result_one_time() {
        let folder = folder();
        let root = folder.path().canonicalize().unwrap();
        let sandbox: Arc<dyn Files> = Arc::new(Folders::open([&root]).unwrap());
        for (name, files) in [("disk", disk()), ("sandbox", sandbox)] {
            let results: Vec<_> = (0..50).map(|i| (AtomicUsize::new(0), vec![b'a'; i])).collect();
            let inside = root.join(name);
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
    }

    #[test]
    fn the_job_leaves_a_file_that_a_program_writes() {
        let folder = folder();
        let path = folder.path().join("a");
        let part = folder.path().join("a.part");
        let storage = [Storage::Disk { folder: folder.path().into(), limit: limit(1) }];
        let clean = || clean(&storage, SystemTime::now() + 9 * DAY, &aula_results::Disk).unwrap();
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
        let storage = [Storage::Disk { folder: folder.path().into(), limit: limit(0) }];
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
                clean(&storage, SystemTime::now() + 9 * DAY, &aula_results::Disk).unwrap();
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
