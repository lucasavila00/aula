//! Keeps the results of the work of a program in folders, so that the next run of the program does not make them again.
//!
//! The crate does two things:
//!
//! - Each result is made one time, also when two programs need it at the same moment (`claim`).
//! - The folders stay small: a job removes the results that nobody uses (`clean`).
//!
//! It knows nothing of the program that uses it. The program gives the path of each result, and the limit of each folder.
//!
//! # A result is made one time
//!
//! A result is one file. `claim` looks for it, and never waits:
//!
//! | `claim` gives | What it says | What the caller does |
//! | --- | --- | --- |
//! | `Claim::Here(bytes)` | The result is there. | It uses the bytes. |
//! | `Claim::Own(making)` | The result is not there, and the caller has its lock. | It does the work, and calls `making.keep(&bytes)`. |
//! | `Claim::Taken` | Another program, or other work of this program, makes the result. | It waits with `free`, and calls `claim` again. |
//!
//! ```rust,ignore
//! let files: Arc<dyn LockFiles> = Arc::new(Disk);
//! let bytes = loop {
//!     match claim(&files, &path)? {
//!         Claim::Here(bytes) => break bytes,
//!         Claim::Own(making) => {
//!             let bytes = work()?;
//!             making.keep(&bytes)?;
//!             break bytes;
//!         }
//!         Claim::Taken => free(&files, &path).await?,
//!     }
//! };
//! ```
//!
//! **An error is never kept.** When the work fails, drop `making`: the lock is free, no file stays, and the next caller tries the
//! work again.
//!
//! # The lock
//!
//! The lock of the result `<name>` is a lock of the system on the file `<name>.part`. `keep` writes the bytes to this file, and
//! then gives it the name `<name>`. So a file with the name of a result is always complete.
//!
//! When a program is killed, the system frees its lock. The next program makes the result. There is nothing to repair.
//!
//! - The folder must be on a file system with locks.
//! - Before you wait with `free`, give back all that other work can need, for example a core. The work that has the lock can wait
//!   for it, and then no one moves.
//!
//! # The cleaning of a folder
//!
//! Call `clean` every 10 minutes (`CLEAN_EVERY`) with each `Folder`. It does two steps in each one:
//!
//! 1. It removes the files that nobody used for `unused_days`.
//! 2. When the folder is still larger than `max_gigabytes`, it removes the files with the oldest last use, until the folder fits.
//!
//! A result that is gone is made again. These files always stay:
//!
//! - A file with a use in the last 2 days (`RECENT`), also when the folder is too large.
//! - A file `<name>.part` whose lock a program has. That of a program that was killed has no lock, and goes as each other file.
//!
//! No folder is removed: a program can write a file into it at the same moment.
//!
//! The last use of a file is the later one of its access time and its modified time:
//!
//! | Mount option of the file system | What the access time says |
//! | --- | --- |
//! | `relatime`, the default of Linux | The last read, but it can be 24 hours too early: Linux writes it one time in 24 hours |
//! | `noatime` | The time when the file was made. A read does not change it. |
//!
//! So a program that finds a file and reads it only later must set its modified time, when that time is older than one day. Work
//! that takes less than one day then never loses a file that it made or found.

mod cleaning;
mod lock;

pub use cleaning::{CLEAN_EVERY, CleanFiles, Disk, Folder, FolderLimit, Found, RECENT, clean};
pub use lock::{Claim, LockFiles, Making, claim, free, take_lock};
