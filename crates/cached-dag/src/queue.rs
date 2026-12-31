//! The queue of a process. `State` says which node starts next, and the queue tells it to the one that waits: each node that
//! waits has a message of its own, and each worker has a list of its nodes.

use std::cell::Cell;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};

use tokio::sync::oneshot;

use crate::runner::kept;
use crate::state::{Action, Needs, On, Ready, State};
use crate::{Error, Making, Node, TooLarge};

/// The places and the memory of a process: each node of each run takes them first. So the runs of a process together do no
/// more at the same time than the computer has cores, and than the limit of the memory lets.
///
/// | The work | Its place | Its memory |
/// | --- | --- | --- |
/// | A node on a thread of its own | From its start to its end | From its start to its end |
/// | A node in a worker | From its start to its end | That of its worker, as long as the worker lives |
pub struct Queue<N: Node> {
    places: usize,
    /// The most memory of the process.
    most_memory: u64,
    /// The memory of the process with no node.
    no_work: u64,
    waits: Mutex<Waits<N>>,
}

/// What waits for a message.
struct Waits<N: Node> {
    state: State<N::Place>,
    /// Who waits for the start of a node, by its ticket.
    starts: HashMap<u64, oneshot::Sender<Started<N>>>,
    /// The nodes of each worker, by its number. The worker ends when this end of its list is gone.
    workers: HashMap<u64, mpsc::Sender<Given<N>>>,
}

/// A node starts: where.
pub(crate) enum Started<N: Node> {
    /// On a thread of its own.
    Thread,
    /// In the worker that has the other end of `nodes`. A new one has no thread yet.
    Worker { nodes: mpsc::Sender<Given<N>>, new: Option<NewWorker<N>> },
}

/// A node that is given to a worker.
pub(crate) struct Given<N: Node> {
    pub node: N,
    /// The lock of the file of its output.
    pub making: Option<Making>,
    pub waits: AnswerTo<N>,
}

/// Who waits for the output of a node in a worker, and the place of the node.
pub(crate) struct AnswerTo<N: Node> {
    pub answer: oneshot::Sender<(Made<N>, Entry<N>)>,
    pub entry: Entry<N>,
}

type Made<N> = Result<<N as Node>::Output, <N as Node>::Failed>;

/// A node that waits to start, or that runs. The drop ends the wait, or gives its place and its memory back.
pub(crate) struct Entry<N: Node> {
    queue: Arc<Queue<N>>,
    ticket: u64,
    /// Whether its worker can do another node.
    more: bool,
}

/// The memory of a worker. The drop gives it back.
struct Memory<N: Node> {
    queue: Arc<Queue<N>>,
    worker: u64,
}

/// A worker that starts.
pub(crate) struct NewWorker<N: Node> {
    memory: Memory<N>,
    nodes: mpsc::Receiver<Given<N>>,
}

/// The nodes that a worker does, one after the other ([`Node::work`]).
pub struct Worker<N: Node> {
    nodes: mpsc::Receiver<Given<N>>,
    /// The lock of the file of the node that runs, and who waits for the node.
    open: Cell<Option<(Option<Making>, AnswerTo<N>)>>,
}

impl<N: Node> Queue<N> {
    /// `most_memory` is the most memory of the process, and `no_work` is its memory with no node. The budget of the nodes and the
    /// workers is `most_memory - no_work`.
    #[must_use]
    pub fn new(places: usize, most_memory: u64, no_work: u64) -> Self {
        let state = State::new(places, most_memory.saturating_sub(no_work));
        let waits = Waits { state, starts: HashMap::new(), workers: HashMap::new() };
        Self { places, most_memory, no_work, waits: Mutex::new(waits) }
    }

    /// Another start order for each `seed` that is not 0. A test of a program uses it: the start order must change no
    /// result.
    #[cfg(any(test, feature = "test-support"))]
    pub fn shuffle(&self, seed: u64) {
        self.waits().state.shuffle = seed;
    }

    /// The number of places.
    pub fn places(&self) -> usize {
        self.places
    }

    /// The most memory of the process, in bytes.
    pub fn most_memory(&self) -> u64 {
        self.most_memory
    }

    /// Looks if `what`, which needs `memory`, can ever start.
    ///
    /// # Errors
    ///
    /// `memory` is more than the budget.
    pub fn holds(&self, what: &str, memory: u64) -> Result<(), TooLarge> {
        if memory <= self.most_memory.saturating_sub(self.no_work) {
            return Ok(());
        }
        let (what, needs) = (what.to_owned(), self.no_work + memory);
        Err(TooLarge { what, needs, most_memory: self.most_memory })
    }

    fn waits(&self) -> MutexGuard<'_, Waits<N>> {
        self.waits.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Waits until `node` of the run `run` can start. An error when it never can. The caller can drop what it gets and start
    /// nothing. The drop goes from left to right: a new worker with no thread is then gone before the queue looks for a worker.
    pub(crate) async fn enter(
        self: &Arc<Self>,
        run: u64,
        place: N::Place,
        node: &N,
    ) -> Result<(Started<N>, Entry<N>), TooLarge> {
        let memory = node.memory();
        self.holds(node.name(), memory)?;
        let needs = if node.in_worker() { Needs::Worker(memory) } else { Needs::Memory(memory) };
        let (starts, started) = oneshot::channel();
        let entry = {
            let mut waits = self.waits();
            let (ticket, actions) =
                waits.state.ready(Ready { run, layer: node.layer(), place, needs });
            waits.starts.insert(ticket, starts);
            self.tell(waits, actions);
            Entry { queue: Arc::clone(self), ticket, more: true }
        };
        // The queue has the sender until the start.
        let started = started.await.expect("the queue starts each node");
        Ok((started, entry))
    }

    /// The run `run` ended: each of its workers ends after its node.
    pub(crate) fn end_workers(self: &Arc<Self>, run: u64) {
        let mut waits = self.waits();
        let actions = waits.state.end_workers(run);
        self.tell(waits, actions);
    }

    /// Does `actions`. The messages go after the end of the lock: the drop of one that nobody takes needs it.
    fn tell(self: &Arc<Self>, mut waits: MutexGuard<'_, Waits<N>>, actions: Vec<Action>) {
        let mut starts = Vec::new();
        let mut ends = Vec::new();
        for action in actions {
            match action {
                Action::End(worker) => ends.extend(waits.workers.remove(&worker)),
                Action::Start(ticket, on) => {
                    let started = match on {
                        On::Thread => Some(Started::Thread),
                        On::Worker(worker) => {
                            let nodes = waits.workers.get(&worker).cloned();
                            nodes.map(|nodes| Started::Worker { nodes, new: None })
                        }
                        On::NewWorker(worker) => {
                            let (to, nodes) = mpsc::channel();
                            waits.workers.insert(worker, to.clone());
                            let memory = Memory { queue: Arc::clone(self), worker };
                            let new = Some(NewWorker { memory, nodes });
                            Some(Started::Worker { nodes: to, new })
                        }
                    };
                    starts.extend(waits.starts.remove(&ticket).zip(started));
                }
            }
        }
        drop(waits);
        for (to, started) in starts {
            // With no receiver, the entry gives the place back.
            let _ = to.send(started);
        }
    }
}

impl<N: Node> Drop for Entry<N> {
    fn drop(&mut self) {
        let mut waits = self.queue.waits();
        waits.starts.remove(&self.ticket);
        let actions = waits.state.ended(self.ticket, self.more);
        self.queue.tell(waits, actions);
    }
}

impl<N: Node> Drop for Memory<N> {
    fn drop(&mut self) {
        let mut waits = self.queue.waits();
        waits.workers.remove(&self.worker);
        let actions = waits.state.worker_ended(self.worker);
        self.queue.tell(waits, actions);
    }
}

impl<N: Node> NewWorker<N> {
    /// Does the nodes of the worker on this thread, until the worker ends.
    pub fn work(self, context: &N::Context) {
        let Self { memory, nodes } = self;
        let worker = Worker { nodes, open: Cell::new(None) };
        let ended = catch_unwind(AssertUnwindSafe(|| N::work(&worker, context)));
        drop(memory);
        // Without `next`, the node still waits.
        let not_taken = || worker.nodes.try_recv().ok().map(|given| (given.making, given.waits));
        let Some((_, AnswerTo { answer, entry })) = worker.open.take().or_else(not_taken) else {
            return;
        };
        let error = match ended {
            // A defect of `Node::work`: the one that waits for the output panics.
            Ok(Ok(())) => return,
            Ok(Err(error)) => error,
            Err(panic) => Error::Panic(panic).into(),
        };
        let _ = answer.send((Err(error), entry));
    }
}

impl<N: Node> Worker<N> {
    /// Waits for the next node. `None`: the worker must end, because its run ended or because another node needs its memory.
    pub fn next(&self) -> Option<N> {
        let Given { node, making, waits } = self.nodes.recv().ok()?;
        self.open.set(Some((making, waits)));
        Some(node)
    }

    /// Gives what `node`, that of the last `next`, made. The file of the node keeps it. Without `more`, the worker does no other
    /// node and must end now.
    pub fn made(&self, node: &N, made: Result<N::Output, N::Failed>, more: bool) {
        let Some((making, AnswerTo { answer, mut entry })) = self.open.take() else { return };
        let made = made.and_then(|output| {
            let kept = catch_unwind(AssertUnwindSafe(|| kept(output, node, making)));
            kept.unwrap_or_else(|panic| Err(Error::Panic(panic).into()))
        });
        entry.more = more;
        // When the run ended, nobody takes it. The drop gives the place back.
        let _ = answer.send((made, entry));
    }
}
