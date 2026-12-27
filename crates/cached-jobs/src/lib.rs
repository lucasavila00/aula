//! Runs the jobs of a program, and keeps results in folders.
//!
//! The crate does three things:
//!
//! - It starts each job when a core and the memory for it are free (`Runner`).
//! - Each kept result is made one time, also when two programs need it at the same moment (`claim`).
//! - The folders of the results stay small: `clean` removes the results that nobody uses.
//!
//! It knows nothing of the program that uses it. The program gives the list of its jobs, the path of each result, and the limit of
//! each folder.
//!
//! # The jobs
//!
//! The jobs of a program are one enum. Each kind of job is a variant, and its fields are its inputs. The program implements the
//! trait `Job` one time, for this enum. Each function is a `match`:
//!
//! ```rust,ignore
//! enum Job {
//!     Decode { file: PathBuf },
//!     Resize { picture: Arc<Picture>, width: u32 },
//! }
//!
//! impl cached_jobs::Job for Job {
//!     // …the types, and `name` and `layer`
//!
//!     fn memory(&self) -> u64 {
//!         match self {
//!             Self::Decode { .. } => 200 << 20,
//!             Self::Resize { width, .. } => (4 << 20) + 8 * u64::from(*width).pow(2),
//!         }
//!     }
//!
//!     fn run(self, context: &Context) -> Result<Done, Failed> {
//!         match self {
//!             Self::Decode { file } => Ok(Done::Picture(decode(&context.files, &file)?)),
//!             Self::Resize { picture, width } => Ok(Done::Picture(resize(&picture, width)?)),
//!         }
//!     }
//! }
//! ```
//!
//! | Rule | Why |
//! | --- | --- |
//! | `run` of a job blocks. Only the call `runner.run(place, job).await` is async. | The work is plain code, on a thread of its own. |
//! | A job gets all its inputs in its variant. It waits for no other job, and it gets no runner. | A job that runs has a core and memory. The job that it waits for can need them, and then no one moves. |
//! | `Context` has only what does not change the result, for example a loaded model. | A reader sees in the variant all that the result comes from. |
//! | `memory` is a fixed number for the inputs, above the largest measured peak. | The jobs share a fixed budget. A number from the memory that is free now can make a job wait with no end. |
//! | The caller gives no memory and no layer. | Two callers can then not give two sizes for the same work. |
//! | A job ends by itself. | Until then it has its core and its memory. |
//! | A process has one `Queue`, and each command has one `Runner`. | Two queues count the memory two times. |
//!
//! A job that is larger than the whole budget is the error `TooLarge`, at once. Each other job starts in the end.
//!
//! ## How to build a graph
//!
//! A graph is plain code. A job is a node, and an `await` before its call is an edge:
//!
//! ```rust,ignore
//! async fn thumbnail(runner: &Runner<Job>, place: usize, file: PathBuf) -> Result<Picture, Failed> {
//!     let picture = Arc::new(open(runner.run(place, Job::Decode { file }).await?)?);
//!     open(runner.run(place, Job::Resize { picture, width: 320 }).await?)
//! }
//!
//! let all = files.into_iter().enumerate().map(|(place, file)| thumbnail(&runner, place, file));
//! let thumbnails = in_order(all).await?;
//! ```
//!
//! - `open` is a small function of the program: a `match` that takes the picture out of `Done`.
//! - `in_order` does many works at the same time. Its error is the first one in the order of the list, so it is the same in each run.
//! - `both` does two different works at the same time.
//! - When more jobs wait than can run, the least `layer` starts first, and then the least `place`. Give the last step of a file the
//!   least layer: then few results wait in memory.
//! - To stop a command, drop its future. No job that waits starts, and a job that runs keeps its core and its memory until its end.
//!
//! ## How to add a job
//!
//! 1. Add a variant with its inputs, and a variant of the results when no other one fits.
//! 2. Add a line to each `match` that the compiler shows.
//! 3. Measure the largest memory of the work alone, and give a number above it in `memory`.
//!
//! ## What never to do
//!
//! | Never | Why |
//! | --- | --- |
//! | Wait in `run` for another job, for the network or with `block_on` | The job keeps a core and memory that others need. |
//! | Give a `memory` below the peak | The system can end the program when the memory is full. |
//! | Try a job again when it fails | It hides a defect. |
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
mod queue;
mod runner;

use std::any::Any;

pub use cleaning::{CLEAN_EVERY, CleanFiles, Disk, Folder, FolderLimit, Found, RECENT, clean};
pub use lock::{Claim, LockFiles, Making, claim, free, take_lock};
pub use queue::{Queue, Worker};
pub use runner::{Runner, both, in_order, joined};

/// The jobs of a program: one enum implements it, with a `match` in each function.
pub trait Job: Sized + Send + 'static {
    /// What the jobs use and what does not change their results: a loaded model, the path of a program.
    type Context: Send + Sync + 'static;
    /// The place of a job in its run. The least one of a layer starts first.
    type Place: Ord + Copy + Send + 'static;
    /// The results: an enum too, with one variant for each kind of result.
    type Done: Send + 'static;
    /// Why there is no result.
    type Failed: From<Error> + Send + 'static;

    /// What the job makes, for the error of one that is too large.
    fn name(&self) -> &'static str;

    /// The jobs of the least layer start first.
    fn layer(&self) -> u8;

    /// The most memory of the job, in bytes: a fixed number for its inputs.
    fn memory(&self) -> u64;

    /// Does the work. It blocks until the end.
    ///
    /// # Errors
    ///
    /// The work failed.
    fn run(self, context: &Self::Context) -> Result<Self::Done, Self::Failed>;
}

/// Why a job has no result, when the reason is not one of its own.
#[derive(Debug)]
pub enum Error {
    /// It never started.
    TooLarge(TooLarge),
    /// It panicked with this value.
    Panic(Box<dyn Any + Send>),
}

/// A job that needs more memory than the process can ever give it.
#[derive(Debug)]
pub struct TooLarge {
    /// The name of the job.
    pub what: String,
    /// The memory of the process with only this job, in bytes.
    pub needs: u64,
    /// The most memory of the process, in bytes.
    pub most_memory: u64,
}
