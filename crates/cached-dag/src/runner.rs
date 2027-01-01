//! The nodes of a run. The output of a node that another node needs is an `await` before it. The nodes run on other
//! threads, when the queue of the process has a place for them.
//!
//! The end of a run drops its future. The nodes that wait then never start, and the nodes that run end: each has its place and
//! its memory until then.

use std::any::Any;
use std::cell::Cell;
use std::future::{Future, pending, poll_fn};
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::pin::pin;
use std::sync::{Arc, Mutex, PoisonError};
use std::task::Poll;
use std::thread;

use futures_util::future::{Either, select};
use futures_util::stream::{FuturesOrdered, StreamExt};
use tokio::sync::oneshot;
use tokio::task::{JoinHandle, spawn_blocking};

use crate::queue::{AnswerTo, Entry, Given, NewWorker, Started};
use crate::{Claim, LockFiles, Making, Node, NodeError, Queue, claim};

/// The stack of the thread of a worker: an interpreter uses more of it than other code.
const STACK: usize = 4 << 20;

/// Runs the nodes of one run.
pub struct Runner<N: Node> {
    queue: Arc<Queue<N>>,
    run: u64,
    files: Arc<dyn LockFiles>,
    context: Arc<N::Context>,
    /// Those of the workers.
    threads: Arc<Mutex<Vec<thread::JoinHandle<()>>>>,
}

// `derive` needs a node that is `Clone`.
impl<N: Node> Clone for Runner<N> {
    fn clone(&self) -> Self {
        Self {
            queue: Arc::clone(&self.queue),
            run: self.run,
            files: Arc::clone(&self.files),
            context: Arc::clone(&self.context),
            threads: Arc::clone(&self.threads),
        }
    }
}

impl<N: Node> Runner<N> {
    /// That of the run `run`, a number that no other run of `queue` has. Each node of the run gets `context`.
    /// `files` reaches the files of the kept outputs.
    #[must_use]
    pub fn new(
        queue: &Arc<Queue<N>>,
        run: u64,
        files: Arc<dyn LockFiles>,
        context: N::Context,
    ) -> Self {
        let (queue, context) = (Arc::clone(queue), Arc::new(context));
        Self { queue, run, files, context, threads: Arc::default() }
    }

    /// What the nodes of the run use.
    #[must_use]
    pub fn context(&self) -> &N::Context {
        &self.context
    }

    /// Runs `node` when the queue lets it start: on a thread of its own, or in a worker of the run ([`Node::in_worker`]). `place`
    /// is its place among the nodes of its layer.
    ///
    /// The node is ready: it has all its inputs, so it goes into the queue now. All that it depends on, such as a download or the
    /// output of another node, is an `await` before this call, with no place and no memory.
    ///
    /// The output of a node with a [`file`](Node::file) comes from that file when it is there, with no place. While another one
    /// makes it, this waits with no place. The output is always as the file has it, also when the node runs.
    ///
    /// # Errors
    ///
    /// The node failed or panicked, its memory is more than the budget of the queue, or its file cannot be read or written.
    pub async fn run(&self, place: N::Place, node: N) -> Result<N::Output, N::Failed> {
        let enter = || async {
            let entered = self.queue.enter(self.run, place, &node).await;
            entered.map_err(|error| N::Failed::from(NodeError::TooLarge(error)))
        };
        let (making, (started, entry)) = match node.file(&self.context) {
            None => (None, enter().await?),
            Some(file) => match claim(&self.files, &file, enter).await? {
                Claim::Here(bytes) => return node.read(&bytes),
                // The thread has the lock: it keeps the output also when the run ends before it.
                Claim::Own(making, entered) => (Some(making), entered),
            },
        };
        match started {
            Started::Thread => self.start(entry, node, making).await,
            Started::Worker { nodes, new } => {
                let (answer, made) = oneshot::channel();
                let _ = nodes.send(Given { node, making, waits: AnswerTo { answer, entry } });
                if let Some(new) = new {
                    self.start_worker(new);
                }
                // The place comes back here, as in `start`.
                let made = made.await;
                let (made, _entry) = made.expect("a worker gives the output of each of its nodes");
                made
            }
        }
    }

    /// Runs `node` on a thread of its own, with the place of `entry` until its end.
    async fn start(
        &self,
        entry: Entry<N>,
        mut node: N,
        making: Option<Making>,
    ) -> Result<N::Output, N::Failed> {
        let context = Arc::clone(&self.context);
        let run = move || kept(node.run(&context)?, &node, making);
        let made = joined(spawn_blocking(move || {
            let made = catch_unwind(AssertUnwindSafe(run));
            (made.unwrap_or_else(|panic| Err(NodeError::Panic(panic).into())), entry)
        }));
        // The place comes back here, on the thread of the futures: no node starts between an error and `in_order`.
        let (made, _entry) = made.await.unwrap_or_else(|panic| resume_unwind(panic));
        made
    }

    /// Starts the thread of a worker.
    fn start_worker(&self, worker: NewWorker<N>) {
        let context = Arc::clone(&self.context);
        let thread = thread::Builder::new().stack_size(STACK).spawn(move || worker.work(&context));
        // As `thread::spawn`, which gives no stack size.
        let thread = thread.expect("the system starts a thread");
        let mut threads = self.threads.lock().unwrap_or_else(PoisonError::into_inner);
        threads.retain(|thread| !thread.is_finished());
        threads.push(thread);
    }

    /// Call it at the end of the run: its workers get no other node. The threads that it gives end after their last node.
    #[must_use = "a thread can still do a node"]
    pub fn end_workers(&self) -> Vec<thread::JoinHandle<()>> {
        self.queue.end_workers(self.run);
        std::mem::take(&mut *self.threads.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

/// Writes `output`, that of `node`, to the file of `making`: the output as the file has it, so the first run and the next ones have
/// the same one. With no `making`, the node has no file.
pub(crate) fn kept<N: Node>(
    output: N::Output,
    node: &N,
    making: Option<Making>,
) -> Result<N::Output, N::Failed> {
    let Some(making) = making else { return Ok(output) };
    let Some(bytes) = N::bytes(&output)? else { return Ok(output) };
    drop(output);
    making.keep(&bytes)?;
    node.read(&bytes)
}

/// Does `works` at the same time: what each one gave, in their order. The error is the first one in that order, so it is the
/// same in each run. After an error, the works after it do not start, and the works before it end.
///
/// # Errors
///
/// The first error in the order of `works`.
pub async fn in_order<T, E, F: Future<Output = Result<T, E>>>(
    works: impl IntoIterator<Item = F>,
) -> Result<Vec<T>, E> {
    let failed = Cell::new(usize::MAX);
    let one = |(at, work): (usize, F)| {
        let failed = &failed;
        async move {
            let mut work = pin!(work);
            let made = poll_fn(|context| {
                if at > failed.get() {
                    return Poll::Ready(None);
                }
                work.as_mut().poll(context).map(Some)
            });
            let made = made.await;
            if let Some(Err(_)) = made {
                failed.set(at);
            }
            made
        }
    };
    let mut works: FuturesOrdered<_> = works.into_iter().enumerate().map(one).collect();
    let mut all = Vec::with_capacity(works.len());
    while let Some(made) = works.next().await {
        // One with no value comes after the error.
        if let Some(made) = made {
            all.push(made?);
        }
    }
    Ok(all)
}

/// Does `first` and `second` at the same time. An error of `first` comes before one of `second`, and it ends `second`.
///
/// # Errors
///
/// That of `first`, or that of `second`.
pub async fn both<A, B, E>(
    first: impl Future<Output = Result<A, E>>,
    second: impl Future<Output = Result<B, E>>,
) -> Result<(A, B), E> {
    match select(pin!(first), pin!(second)).await {
        Either::Left((first, second)) => Ok((first?, second.await?)),
        Either::Right((second, first)) => Ok((first.await?, second?)),
    }
}

/// What `task` gives, or its panic. A task is cancelled only when the run ended: the future of the run is dropped then, so this
/// one does not go on.
///
/// # Errors
///
/// The panic of the task.
pub async fn joined<T>(task: JoinHandle<T>) -> Result<T, Box<dyn Any + Send>> {
    match task.await.map_err(tokio::task::JoinError::try_into_panic) {
        Ok(made) => Ok(made),
        Err(Ok(panic)) => Err(panic),
        Err(Err(_)) => pending().await,
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::{Mutex, mpsc};
    use std::time::Duration;

    use futures_util::FutureExt;
    use tokio::runtime::Builder;
    use tokio::sync::oneshot::channel;
    use tokio::time::timeout;

    use super::*;
    use crate::Disk;
    use crate::Worker;

    /// What a node of a test does, one time.
    type Does<T> = Option<Box<dyn FnOnce() -> Result<T, String> + Send>>;

    /// A node of a test: a closure. A real program has an enum.
    struct Work(Does<()>);

    /// A node of a test that keeps its output in `file`, as a whole number.
    struct Number {
        file: PathBuf,
        work: Does<f64>,
        in_worker: bool,
    }

    impl Number {
        fn new(
            file: PathBuf,
            in_worker: bool,
            work: impl FnOnce() -> Result<f64, String> + Send + 'static,
        ) -> Self {
            Self { file, work: Some(Box::new(work)), in_worker }
        }
    }

    impl Node for Number {
        type Context = ();
        type Place = ();
        type Output = f64;
        type Failed = String;

        fn name(&self) -> &'static str {
            "a number"
        }
        fn layer(&self) -> u8 {
            0
        }
        fn in_worker(&self) -> bool {
            self.in_worker
        }
        fn memory(&self) -> u64 {
            MB
        }
        fn file(&self, (): &()) -> Option<PathBuf> {
            Some(self.file.clone())
        }
        fn bytes(output: &f64) -> Result<Option<Vec<u8>>, String> {
            Ok(Some(vec![*output as u8]))
        }
        fn read(&self, bytes: &[u8]) -> Result<f64, String> {
            Ok(bytes[0].into())
        }
        fn run(&mut self, (): &()) -> Result<f64, String> {
            self.work.take().expect("a node runs one time")()
        }
    }

    /// A node that a worker does: it gives the number of the nodes that the worker did before it.
    enum Step {
        Count,
        Fail,
        /// The worker does no other node.
        Last,
    }

    impl Node for Step {
        /// Whether no worker can start.
        type Context = bool;
        type Place = ();
        type Output = usize;
        type Failed = String;

        fn name(&self) -> &'static str {
            "a step"
        }
        fn layer(&self) -> u8 {
            0
        }
        fn in_worker(&self) -> bool {
            true
        }
        fn memory(&self) -> u64 {
            MB
        }
        fn file(&self, _: &bool) -> Option<PathBuf> {
            None
        }
        fn bytes(_: &usize) -> Result<Option<Vec<u8>>, String> {
            Err("it is not kept".to_owned())
        }
        fn read(&self, _: &[u8]) -> Result<usize, String> {
            Err("it is not kept".to_owned())
        }
        fn run(&mut self, _: &bool) -> Result<usize, String> {
            unreachable!("a worker does each step")
        }
        fn work(worker: &Worker<Self>, broken: &bool) -> Result<(), String> {
            if *broken {
                return Err("no worker".to_owned());
            }
            let mut count = 0;
            while let Some(step) = worker.next() {
                let last = matches!(step, Self::Last);
                if matches!(step, Self::Fail) {
                    return Err("the step".to_owned());
                }
                worker.made(&step, Ok(count), !last);
                if last {
                    break;
                }
                count += 1;
            }
            Ok(())
        }
    }

    impl Node for Work {
        type Context = ();
        type Place = ();
        type Output = ();
        type Failed = String;

        fn name(&self) -> &'static str {
            "a work"
        }
        fn layer(&self) -> u8 {
            0
        }
        fn memory(&self) -> u64 {
            MB
        }
        fn file(&self, (): &()) -> Option<PathBuf> {
            None
        }
        fn bytes((): &()) -> Result<Option<Vec<u8>>, String> {
            Err("it is not kept".to_owned())
        }
        fn read(&self, _: &[u8]) -> Result<(), String> {
            Err("it is not kept".to_owned())
        }
        fn run(&mut self, (): &()) -> Result<(), String> {
            self.0.take().expect("a node runs one time")()
        }
    }

    impl From<NodeError> for String {
        fn from(error: NodeError) -> Self {
            match error {
                NodeError::TooLarge(_) => "too large".to_owned(),
                NodeError::File(error) => error,
                NodeError::Panic(panic) => {
                    format!("a panic: {}", panic.downcast_ref::<&str>().expect("a text"))
                }
            }
        }
    }

    fn work(work: impl FnOnce() -> Result<(), String> + Send + 'static) -> Work {
        Work(Some(Box::new(work)))
    }

    const MB: u64 = 1 << 20;
    /// The most time of a wait of a test.
    const MOST: Duration = Duration::from_secs(5);

    /// What the works of a test did, in the order of the time.
    #[derive(Clone, Default)]
    struct Log(Arc<Mutex<Vec<&'static str>>>);

    impl Log {
        fn add(&self, what: &'static str) {
            self.0.lock().expect("no panic with the lock").push(what);
        }

        fn take(&self) -> Vec<&'static str> {
            std::mem::take(&mut self.0.lock().expect("no panic with the lock"))
        }
    }

    /// The runner of a run on a computer with `cores` cores.
    fn runner<N: Node<Context = ()>>(cores: usize) -> Runner<N> {
        Runner::new(&Arc::new(Queue::new(cores, 16 << 30, 0)), 1, Arc::new(Disk::default()), ())
    }

    /// What `work` gives. It fails when `what` does not come.
    fn ends<T>(what: &str, work: impl Future<Output = T>) -> T {
        let runtime = Builder::new_multi_thread().worker_threads(1).enable_all().build();
        let runtime = runtime.expect("a runtime");
        let made = runtime.block_on(async { timeout(MOST, work).await });
        made.unwrap_or_else(|_| panic!("{what} did not come in {MOST:?}"))
    }

    #[test]
    fn a_stop_drops_the_work_that_waits_and_the_work_that_runs_keeps_its_place() {
        let (runner, log) = (runner(1), Log::default());
        let (starts, started) = channel();
        let (ends_first, end) = mpsc::channel();
        ends("the end of the next work", async {
            let first = {
                let log = log.clone();
                let node = work(move || {
                    let _ = starts.send(());
                    end.recv_timeout(MOST).expect("the test ends the first work");
                    log.add("the first work ends");
                    Ok(())
                });
                runner.run((), node)
            };
            let waits = || {
                let log = log.clone();
                let node = work(move || {
                    log.add("work that waited starts");
                    Ok(())
                });
                runner.run((), node)
            };
            let command =
                in_order([first.boxed_local(), waits().boxed_local(), waits().boxed_local()]);
            // The stop comes while one work runs and two wait: it drops the future of the command.
            let stopped = select(command.boxed_local(), started).await;
            assert!(matches!(stopped, Either::Right(_)), "the first work does not end");
            drop(stopped);
            let next = {
                let log = log.clone();
                let node = work(move || {
                    log.add("the next work starts");
                    Ok(())
                });
                runner.run((), node)
            };
            let first_ends = async {
                assert_eq!(log.take(), [""; 0]);
                ends_first.send(()).expect("the first work waits");
                Ok(())
            };
            assert!(both(next, first_ends).await.is_ok());
        });
        assert_eq!(log.take(), ["the first work ends", "the next work starts"]);
    }

    /// The chapter 3 fails first. The chapter 1 fails after it, and it is the error of the command. The chapter 4 waits for a
    /// place at the first error, and it does not start.
    #[test]
    fn the_error_is_the_first_one_in_the_order_of_the_chapters() {
        let (runner, log) = (runner(2), Log::default());
        let (fails, failed) = mpsc::channel();
        let mut failed = Some(failed);
        let chapters = (1..=4).map(|chapter| {
            let (runner, log) = (&runner, log.clone());
            let (fails, failed) = (fails.clone(), failed.take());
            async move {
                let node = work(move || match chapter {
                    1 => {
                        let failed = failed.expect("the chapter 1 has it");
                        failed.recv_timeout(MOST).expect("the chapter 3 fails");
                        Err("the chapter 1".to_owned())
                    }
                    2 => {
                        log.add("the chapter 2 ends");
                        Ok(())
                    }
                    3 => Err("the chapter 3".to_owned()),
                    _ => {
                        log.add("the chapter 4 starts");
                        Ok(())
                    }
                });
                let made = runner.run((), node).await;
                if chapter == 3 {
                    fails.send(()).expect("the chapter 1 waits");
                }
                made
            }
        });
        let made = ends("the error", in_order(chapters));
        assert_eq!(made, Err("the chapter 1".to_owned()));
        assert_eq!(log.take(), ["the chapter 2 ends"]);
    }

    #[test]
    fn a_worker_does_the_steps_of_a_run_until_an_error_or_its_last_step() {
        let queue = Arc::new(Queue::new(1, 16 << 30, 0));
        let runner = Runner::new(&queue, 1, Arc::new(Disk::default()), false);
        let made = ends("the steps", async {
            let mut made = Vec::new();
            for step in [Step::Count, Step::Count, Step::Fail, Step::Count, Step::Last, Step::Count]
            {
                made.push(runner.run((), step).await);
            }
            made
        });
        let failed = Err("the step".to_owned());
        assert_eq!(made, [Ok(0), Ok(1), failed, Ok(0), Ok(1), Ok(0)]);
        // The last worker waits for a step.
        for thread in runner.end_workers() {
            thread.join().expect("the worker ends");
        }
        let broken = Runner::new(&queue, 2, Arc::new(Disk::default()), true);
        let made = ends("the error of the start", broken.run((), Step::Count));
        assert_eq!(made, Err("no worker".to_owned()));
    }

    #[test]
    fn a_panic_is_the_error_of_its_work_and_gives_the_place_back() {
        let runner = runner(1);
        let (made, next) = ends("the next work", async {
            let made = runner.run((), work(|| panic!("no chapter 7")));
            (made.await, runner.run((), work(|| Ok(()))).await)
        });
        assert_eq!(made, Err("a panic: no chapter 7".to_owned()));
        assert_eq!(next, Ok(()));
    }

    /// Two programs need one output, and the second one has one core. It waits with no place, so its other node runs.
    fn makes_an_output_one_time(in_worker: bool) {
        let folder = tempfile::tempdir().expect("a folder");
        let file = |name: &str| folder.path().join("numbers").join(name);
        let made_again = || Number::new(file("a"), in_worker, || Err("made two times".to_owned()));
        let (one, other) = (runner(1), runner(1));

        let fails = Number::new(file("a"), in_worker, || Err("no number".to_owned()));
        assert_eq!(ends("the error", one.run((), fails)), Err("no number".to_owned()));
        let before = Number::new(file("before"), in_worker, || Ok(3.0));
        assert_eq!(ends("the number before", other.run((), before)), Ok(3.0));

        let (starts, started) = channel();
        let (ends_first, end) = mpsc::channel();
        let first = Number::new(file("a"), in_worker, move || {
            let _ = starts.send(());
            end.recv_timeout(MOST).expect("the test ends the first node");
            Ok(1.5)
        });
        let second = async {
            started.await.expect("the first node starts");
            let next = async {
                let next = other.run((), Number::new(file("b"), in_worker, || Ok(2.0))).await;
                ends_first.send(()).expect("the first node waits");
                next
            };
            both(other.run((), made_again()), next).await
        };
        let made = ends("the numbers", both(one.run((), first), second));
        // The first run and the next ones have the number of the file.
        assert_eq!(made, Ok((1.0, (1.0, 2.0))));
        assert_eq!(ends("the kept number", one.run((), made_again())), Ok(1.0));
        assert_eq!(std::fs::read(file("a")).expect("the file"), [1]);
        for thread in one.end_workers().into_iter().chain(other.end_workers()) {
            thread.join().expect("the worker ends");
        }
    }

    #[test]
    fn a_kept_output_is_made_one_time_and_an_error_is_not_kept() {
        makes_an_output_one_time(false);
        makes_an_output_one_time(true);
    }

    #[test]
    fn a_stop_keeps_the_output_of_a_node_that_runs() {
        for in_worker in [false, true] {
            let folder = tempfile::tempdir().expect("a folder");
            let file = folder.path().join("a");
            let runner = runner(1);
            let (starts, started) = channel();
            let (ends_first, end) = mpsc::channel();
            let made = ends("the number", async {
                let first = Number::new(file.clone(), in_worker, move || {
                    let _ = starts.send(());
                    end.recv_timeout(MOST).expect("the test ends the first node");
                    Ok(1.0)
                });
                let stopped = select(runner.run((), first).boxed_local(), started).await;
                assert!(matches!(stopped, Either::Right(_)), "the first node does not end");
                drop(stopped);
                ends_first.send(()).expect("the first node waits");
                let again = Number::new(file, in_worker, || Err("made two times".to_owned()));
                runner.run((), again).await
            });
            assert_eq!(made, Ok(1.0));
        }
    }
}
