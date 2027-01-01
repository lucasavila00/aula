//! # What it is
//!
//! A build system as a library, as the inside of Bazel or Nx: it runs the work of a program as a graph of nodes (a DAG), and
//! keeps results in folders. It knows the words of such a system: node, worker, core, memory, file, lock, folder.
//!
//! # What it refuses
//!
//! - **What a result is.** The name and the limit of a folder of one program look right here, because the crate cleans that
//!   folder. The program gives them, as a `Folder`.
//! - **A setting of a person.** A limit is a number of bytes and a time. The names and the errors of a settings file are in the
//!   program.
//!
//! Its API has no word of a product, no voice and no video.
//!
//! # What it exports
//!
//! | Concept | Why a build system has it |
//! | --- | --- |
//! | `Node`, `Runner`, `Queue`, `Worker`, with `NodeError` and `TooLarge` | The graph. A node runs when a core and the memory for it are free. `ninja` has the same as its jobs |
//! | `in_order`, `joined`, `both` | They await many nodes at the same time |
//! | `kept_file`, `claim`, `claim_as`, `take_lock`, `Claim`, `Making`, `LockFiles`, `Disk` | One program makes a kept result one time, also when two need it at the same moment |
//! | `clean`, `Folder`, `FolderLimit`, `CLEAN_EVERY`, `mark_used` | The folders stay small: the results that nobody uses go |
//! | `machine` | The cores and the memory of the computer. The program decides from them what its queue can use |
//!
//! The feature `test-support` adds `Queue::shuffle`: a test of a program then runs its nodes in another order.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | The list of the nodes, and what each one does | The program: `aula-runtime`, and the build server of aula-cloud |
//! | The names and the limits of the folders of aula | `asset_cache` of `aula-contract` |
//! | Start `clean` again and again | The program, each time that `CLEAN_EVERY` ends |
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
//!     // …the types, `name` and `layer`, and those of a kept output
//!
//!     fn memory(&self) -> u64 {
//!         match self {
//!             Self::Decode { .. } => 200 << 20,
//!             Self::Resize { width, .. } => (4 << 20) + 8 * u64::from(*width).pow(2),
//!         }
//!     }
//!
//!     fn run(&mut self, context: &Context) -> Result<Output, Failed> {
//!         match self {
//!             Self::Decode { file } => Ok(Output::Picture(decode(&context.files, file)?)),
//!             Self::Resize { picture, width } => Ok(Output::Picture(resize(picture, *width)?)),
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
//!         let text = interpreter.call(&node)?;
//!         worker.made(&node, Ok(Output::Text(text)), true);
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
//!     let picture = open(runner.run(place, PictureNode::Decode { file }).await?);
//!     // The edge: the output of `Decode` is an input of `Resize`.
//!     let picture = Arc::new(picture);
//!     Ok(open(runner.run(place, PictureNode::Resize { picture, width: 320 }).await?))
//! }
//!
//! let all = files.into_iter().enumerate().map(|(place, file)| thumbnail(&runner, place, file));
//! let thumbnails = in_order(all).await?;
//! ```
//!
//! - `open` is a small function or macro of the program: a `match` that takes the picture out of `Output`. The output of another
//!   kind is a defect of the program, so `open` panics.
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
//! # How to keep an output
//!
//! A node that is slow or that costs money can keep its output in a file. The next run then reads the file, and the node does not
//! run. Three functions of the trait `Node` say how, each one a `match`:
//!
//! ```rust,ignore
//! fn file(&self, context: &Context) -> Option<PathBuf> {
//!     match self {
//!         Self::Decode { .. } => None,
//!         Self::Resize { picture, width } => {
//!             Some(kept_file(&context.pictures, &(&picture.sha256, width)))
//!         }
//!     }
//! }
//!
//! fn bytes(output: &Output) -> Result<Option<Vec<u8>>, Failed> {
//!     match output {
//!         Output::Picture(picture) => Ok(Some(picture.to_bytes())),
//!     }
//! }
//!
//! fn read(&self, bytes: &[u8]) -> Result<Output, Failed> {
//!     match self {
//!         Self::Decode { .. } => unreachable!("it has no file"),
//!         Self::Resize { .. } => Ok(Output::Picture(Picture::from_bytes(bytes)?)),
//!     }
//! }
//! ```
//!
//! `kept_file` gives the path `<folder>/<SHA-256 of the inputs as JSON>`. Use one folder for each kind of output.
//!
//! The call stays `runner.run(place, node).await`. For a node with a file, the runner does these steps:
//!
//! 1. It looks for the file, with no place in the queue. When it is there, its bytes are the output.
//! 2. It waits for the place of the node, and then tries to take the lock of the file.
//! 3. When another node or another program has the lock, it gives the place back, waits for the end of the lock, and starts again
//!    at step 1.
//! 4. It runs the node and writes the file. The output is the one that `read` gives for these bytes, so the first run and the
//!    next ones have the same output.
//!
//! | Rule | Why |
//! | --- | --- |
//! | The inputs in the name are all that the output comes from, also the version of a model. | Two different outputs must not have one name. |
//! | An error is never kept. For an output that has the errors of the work in it, `bytes` gives `None`. | The next run tries the node again. |
//! | A command that stops still keeps the output of a node that runs. | The next command does not make it again. |
//!
//! ## Work with no place in the queue
//!
//! A request to a server needs no core, so it is no node. It keeps its result with `claim`, which the runner uses too. The last
//! argument waits for what the work needs, for example one of the requests that the server takes at the same time:
//!
//! ```rust,ignore
//! let bytes = match claim(&files, &file, || server.turn()).await? {
//!     Claim::Here(bytes) => bytes,
//!     Claim::Own(making, turn) => {
//!         let bytes = server.ask(&text).await?;
//!         making.keep(&bytes)?;
//!         drop(turn);
//!         bytes
//!     }
//! };
//! ```
//!
//! When the work fails, drop `making`: the lock is free, and no file stays.
//!
//! `claim` gives the bytes of the file in memory. For a large result, use `claim_as` with `File::open`: it gives the open file.
//! The one that makes the result writes it in parts with `making.write(&bytes)`, or to the file `making.file()`, and then calls `making.finish()`.
//!
//! A result can also be a folder. The one that makes it writes a complete folder at another place of the same disk, and then
//! calls `making.finish_folder(&made)`. `clean` removes no folder.
//!
//! # The lock
//!
//! The lock of the result `<name>` is a lock of the system on the file `<name>.part`. The bytes go to this file, and then it gets
//! the name `<name>`. So a file with the name of a result is always complete.
//!
//! When a program is killed, the system frees its lock. The next program makes the result. There is nothing to repair.
//!
//! The folder must be on a file system with locks.
//!
//! # The cleaning of a folder
//!
//! Call `clean` every 10 minutes (`CLEAN_EVERY`) with each `Folder`. It does two steps in each one:
//!
//! 1. It removes the files that nobody used for the time `unused`.
//! 2. When the folder is still larger than `bytes`, it removes the files with the oldest last use, until the folder fits.
//!
//! A result that is gone is made again. These files always stay:
//!
//! - A file with a use in the last 2 days, also when the folder is too large.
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
//! So a program that finds a file and reads it only later must call `mark_used`: it sets the modified time, when that time is
//! older than one day. Work that takes less than one day then never loses a file that it made or found.

mod cleaning;
mod kept;
mod lock;
pub mod machine;
mod queue;
mod runner;
mod state;

use std::any::Any;
use std::path::PathBuf;

pub use cleaning::{CLEAN_EVERY, Disk, Folder, FolderLimit, clean, mark_used};
pub use kept::kept_file;
pub use lock::{Claim, LockFiles, Making, claim, claim_as, take_lock};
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
    type Failed: From<NodeError> + Send + 'static;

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

    /// The file that keeps the output of the node ([`kept_file`]), or `None`.
    fn file(&self, context: &Self::Context) -> Option<PathBuf>;

    /// The bytes of the file of `output`. `None`: the output says why the work failed, so no file keeps it.
    ///
    /// # Errors
    ///
    /// No node keeps an output of this kind.
    fn bytes(output: &Self::Output) -> Result<Option<Vec<u8>>, Self::Failed>;

    /// The output that `bytes`, those of the file of the node, have.
    ///
    /// # Errors
    ///
    /// The bytes are not those of such an output.
    fn read(&self, bytes: &[u8]) -> Result<Self::Output, Self::Failed>;

    /// Does the work of a node with a thread of its own, one time. It blocks until the end.
    ///
    /// # Errors
    ///
    /// The work failed.
    fn run(&mut self, context: &Self::Context) -> Result<Self::Output, Self::Failed>;

    /// The whole life of a worker, on its thread: makes what the worker keeps, and does the nodes of `worker` until there is none.
    ///
    /// # Errors
    ///
    /// The worker cannot go on. It is the error of the node that runs, and the next node gets a new worker.
    fn work(worker: &Worker<Self>, context: &Self::Context) -> Result<(), Self::Failed> {
        while let Some(mut node) = worker.next() {
            let made = node.run(context);
            worker.made(&node, made, true);
        }
        Ok(())
    }
}

/// Why a node has no output, when the reason is not one of its own.
#[derive(Debug)]
pub enum NodeError {
    /// It never started.
    TooLarge(TooLarge),
    /// It panicked with this value.
    Panic(Box<dyn Any + Send>),
    /// The file of a kept output cannot be read, locked or written: one line with the work, the file and the error of the system.
    File(String),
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
