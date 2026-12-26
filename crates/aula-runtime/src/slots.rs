//! The places of the computer for one kind of work: a lock file for each core. The system releases the locks of a process
//! that ends or is killed, so no place is lost.

use std::fs::{File, TryLockError};
use std::io;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// The time between two looks for a file that another process gave back. Only one process of the computer looks: the first
/// one of the queue. A file that this process gives back ends the wait at once.
const LOOK: Duration = Duration::from_millis(50);

/// The lock files of one kind of work. A program that this process starts does not get them.
#[derive(Debug)]
pub struct Slots {
    /// The process that waits for `queue` has its lock. So a process that leaves the queue and comes back does not pass the
    /// one that waits: the system does not give the lock of a file in the order of the calls.
    next: File,
    /// A process has its lock while it looks for a free file.
    queue: File,
    files: Vec<File>,
    /// Which of `files` this process has now. The system gives the lock of a file again to a process that has it.
    mine: Mutex<Vec<bool>>,
    /// This process gave a file back.
    given: Condvar,
}

/// Opens the lock file `path`, and makes it when it is not there.
fn open(path: &Path) -> io::Result<File> {
    let file = File::options().create(true).append(true).mode(0o600).open(path);
    file.map_err(|error| {
        io::Error::new(error.kind(), format!("aula cannot open {}: {error}", path.display()))
    })
}

impl Slots {
    /// The files `<folder>/<kind>.next`, `<folder>/<kind>.queue`, and `<folder>/<kind>-<n>.lock` for each of `cores`.
    /// All processes that give the same folder and kind share the places. Nobody removes the files.
    ///
    /// # Errors
    ///
    /// A file cannot be opened or made.
    pub fn open(folder: &Path, kind: &str, cores: u32) -> io::Result<Self> {
        let files = (0..cores.max(1)).map(|n| open(&folder.join(format!("{kind}-{n}.lock"))));
        let files = files.collect::<io::Result<Vec<_>>>()?;
        Ok(Self {
            next: open(&folder.join(format!("{kind}.next")))?,
            queue: open(&folder.join(format!("{kind}.queue")))?,
            mine: Mutex::new(vec![false; files.len()]),
            given: Condvar::new(),
            files,
        })
    }

    fn mine(&self) -> MutexGuard<'_, Vec<bool>> {
        self.mine.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Waits in the queue, and then for the first free file: its number. Only one thread of a process calls it.
    pub(crate) fn take(&self) -> io::Result<usize> {
        self.next.lock()?;
        self.queue.lock()?;
        self.next.unlock()?;
        let mut mine = self.mine();
        let slot = loop {
            if let Some(slot) = self.try_take(&mut mine)? {
                break slot;
            }
            // `give_back` changes `mine` in this wait: the next free file can be one of this process.
            let waited = self.given.wait_timeout(mine, LOOK);
            mine = waited.unwrap_or_else(PoisonError::into_inner).0;
        };
        drop(mine);
        self.queue.unlock()?;
        Ok(slot)
    }

    /// Takes a free file.
    fn try_take(&self, mine: &mut [bool]) -> io::Result<Option<usize>> {
        for (slot, file) in self.files.iter().enumerate() {
            if mine[slot] {
                continue;
            }
            match file.try_lock() {
                Ok(()) => {
                    mine[slot] = true;
                    return Ok(Some(slot));
                }
                Err(TryLockError::WouldBlock) => {}
                Err(TryLockError::Error(error)) => return Err(error),
            }
        }
        Ok(None)
    }

    /// Gives the file `slot` back.
    pub(crate) fn give_back(&self, slot: usize) -> io::Result<()> {
        let mut mine = self.mine();
        self.files[slot].unlock()?;
        mine[slot] = false;
        drop(mine);
        self.given.notify_one();
        Ok(())
    }
}
