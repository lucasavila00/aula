//! Runs the work of a program as a graph of nodes (a DAG), and keeps results in folders.
//!
//! The crate does three things:
//!
//! - It runs each node when a core and the memory for it are free (`Runner`).
//! - Each kept result is made one time, also when two programs need it at the same moment (`claim`).
//! - The folders of the results stay small: `clean` removes the results that nobody uses.
//!
//! It knows nothing of the program that uses it. The program gives the list of its nodes, the path of each result, and the limit
//! of each folder.
//!
//! # The graph
//!
//! | Word | What it is | In the code |
//! | --- | --- | --- |
//! | Node | One piece of work, with its inputs and its output. | A value of the enum, and one call of `runner.run` |
//! | Edge, or dependency | The output of a node is in the inputs of another node. | An `await` |
//! | Graph | All the nodes and their edges. | The async function that awaits the nodes |
//! | Ready | A node has all its inputs. Only then it goes into the queue. | The call of `runner.run` |
//!
//! **The graph has no cycle.** A node must have its inputs before it exists, so it can depend only on nodes that ended. This is
//! the reason that there is no deadlock between nodes: a node that has a core and memory never waits for another node.
//!
//! ## The nodes
//!
//! The nodes of a program are one enum. Each kind of node is a variant, and its fields are its inputs. The program implements the
//! trait `Node` one time, for this enum. Each function is a `match`:
//!
//! ```rust,ignore
//! enum PictureNode {
//!     Decode { file: PathBuf },
//!     Resize { picture: Arc<Picture>, width: u32 },
//! }
//!
//! impl cached_dag::Node for PictureNode {
//!     // …the types, and `name` and `layer`
//!
//!     fn memory(&self) -> u64 {
//!         match self {
//!             Self::Decode { .. } => 200 << 20,
//!             Self::Resize { width, .. } => (4 << 20) + 8 * u64::from(*width).pow(2),
//!         }
//!     }
//!
//!     fn run(self, context: &Context) -> Result<Output, Failed> {
//!         match self {
//!             Self::Decode { file } => Ok(Output::Picture(decode(&context.files, &file)?)),
//!             Self::Resize { picture, width } => Ok(Output::Picture(resize(&picture, width)?)),
//!         }
//!     }
//! }
//! ```
//!
//! | Rule | Why |
//! | --- | --- |
//! | `run` of a node blocks. Only the call `runner.run(place, node).await` is async. | The work is plain code, on a thread of its own. |
//! | A node gets all its inputs in its variant. It waits for no other node, and it gets no runner. | A node that runs has a core and memory. The node that it waits for can need them, and then no one moves. |
//! | `Context` has only what does not change the output, for example a loaded model. | A reader sees in the variant all that the output comes from. |
//! | `memory` is a fixed number for the inputs, above the largest measured peak. | The nodes share a fixed budget. A number from the memory that is free now can make a node wait with no end. |
//! | The caller gives no memory and no layer. | Two callers can then not give two sizes for the same work. |
//! | A node ends by itself. | Until then it has its core and its memory. |
//! | A process has one `Queue`, and each command has one `Runner`. | Two queues count the memory two times. |
//! | A run whose nodes use workers calls `end_workers` at its end. | A worker that waits for a node keeps its memory. |
//!
//! A node that is larger than the whole budget is the error `TooLarge`, at once. Each other node that is ready starts in the end.
//!
//! ## The workers
//!
//! Some nodes need a value that takes long to make and that stays on one thread, for example an interpreter with its loaded code.
//! For these nodes, `Node::in_worker` is true. The caller sees no difference: it is the same call of `runner.run`.
//!
//! | | A node on a thread of its own | A node in a worker |
//! | --- | --- | --- |
//! | What runs it | `Node::run` | `Node::work`, which is the whole life of the worker: it makes the value, and then does one node after the other |
//! | Its memory | `memory`, from its start to its end | `memory` is that of the worker, as long as the worker lives. The node adds nothing. |
//!
//! ```rust,ignore
//! fn work(worker: &Worker<Self>, context: &Context) -> Result<(), Failed> {
//!     let mut interpreter = Interpreter::new(&context.code)?;
//!     while let Some(node) = worker.next() {
//!         worker.made(Ok(Output::Text(interpreter.call(node)?)), true);
//!     }
//!     Ok(())
//! }
//! ```
//!
//! - A node goes directly to one worker of its run: to one that waits for a node, or to a new one.
//! - An error of `work` is the error of the node that runs. The next node gets a new worker.
//! - `next` gives `None` when the run ended, or when another node needs the memory of the worker.
//!
//! ## How to build a graph
//!
//! A graph is plain code. Await the output of each node that the next node depends on, and then make the next node:
//!
//! ```rust,ignore
//! async fn thumbnail(runner: &Runner<PictureNode>, place: usize, file: PathBuf) -> Result<Picture, Failed> {
//!     let picture = open(runner.run(place, PictureNode::Decode { file }).await?)?;
//!     // The edge: the output of `Decode` is an input of `Resize`.
//!     let picture = Arc::new(picture);
//!     open(runner.run(place, PictureNode::Resize { picture, width: 320 }).await?)
//! }
//!
//! let all = files.into_iter().enumerate().map(|(place, file)| thumbnail(&runner, place, file));
//! let thumbnails = in_order(all).await?;
//! ```
//!
//! - `open` is a small function of the program: a `match` that takes the picture out of `Output`.
//! - `in_order` runs many parts of the graph that do not depend on each other. Its error is the first one in the order of the list,
//!   so it is the same in each run.
//! - `both` runs two different parts at the same time.
//! - When more nodes are ready than can run, the least `layer` starts first, and then the least `place`. Give the last node of a
//!   file the least layer: then few outputs wait in memory.
//! - To stop a command, drop its future. No node that waits starts, and a node that runs keeps its core and its memory until its
//!   end.
//!
//! ## How to add a node
//!
//! 1. Add a variant with its inputs, and a variant of the outputs when no other one fits.
//! 2. Add a line to each `match` that the compiler shows.
//! 3. Measure the largest memory of the work alone, and give a number above it in `memory`.
//!
//! ## What never to do
//!
//! | Never | Why |
//! | --- | --- |
//! | Wait in `run` for another node, for the network or with `block_on` | It is an edge that the graph does not have. The node keeps a core and memory that others need. |
//! | Give a `memory` below the peak | The system can end the program when the memory is full. |
//! | Try a node again when it fails | It hides a defect. |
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
mod state;

use std::any::Any;

pub use cleaning::{CLEAN_EVERY, CleanFiles, Disk, Folder, FolderLimit, Found, RECENT, clean};
pub use lock::{Claim, LockFiles, Making, claim, free, take_lock};
pub use queue::{Queue, Worker};
pub use runner::{Runner, both, in_order, joined};

/// The nodes of a program: one enum implements it, with a `match` in each function.
pub trait Node: Sized + Send + 'static {
    /// What the nodes use and what does not change their outputs: a loaded model, the path of a program.
    type Context: Send + Sync + 'static;
    /// The place of a node in its run. The least one of a layer starts first.
    type Place: Ord + Copy + Send + 'static;
    /// The outputs: an enum too, with one variant for each kind of output.
    type Output: Send + 'static;
    /// Why there is no output.
    type Failed: From<Error> + Send + 'static;

    /// What the node makes, for the error of one that is too large.
    fn name(&self) -> &'static str;

    /// The nodes of the least layer start first.
    fn layer(&self) -> u8;

    /// Whether a worker does the node, and not a thread of its own.
    fn in_worker(&self) -> bool {
        false
    }

    /// The most memory of the node, in bytes: a fixed number for its inputs. For a node in a worker, it is the memory of the
    /// worker with its largest node.
    fn memory(&self) -> u64;

    /// Does the work of a node with a thread of its own. It blocks until the end.
    ///
    /// # Errors
    ///
    /// The work failed.
    fn run(self, context: &Self::Context) -> Result<Self::Output, Self::Failed>;

    /// The whole life of a worker, on its thread: makes what the worker keeps, and does the nodes of `worker` until there is none.
    ///
    /// # Errors
    ///
    /// The worker cannot go on. It is the error of the node that runs, and the next node gets a new worker.
    fn work(worker: &Worker<Self>, context: &Self::Context) -> Result<(), Self::Failed> {
        while let Some(node) = worker.next() {
            worker.made(node.run(context), true);
        }
        Ok(())
    }
}

/// Why a node has no output, when the reason is not one of its own.
#[derive(Debug)]
pub enum Error {
    /// It never started.
    TooLarge(TooLarge),
    /// It panicked with this value.
    Panic(Box<dyn Any + Send>),
}

/// A node that needs more memory than the process can ever give it.
#[derive(Debug)]
pub struct TooLarge {
    /// The name of the node.
    pub what: String,
    /// The memory of the process with only this node, in bytes.
    pub needs: u64,
    /// The most memory of the process, in bytes.
    pub most_memory: u64,
}
