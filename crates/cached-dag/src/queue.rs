//! The queue of a process: which node starts next. Each node of each run takes a place first, and says how much memory it needs.
//! So the runs of a process together do no more at the same time than the computer has cores, and than the limit of the
//! memory lets.
//!
//! The queue counts only the sizes that it gave to nodes and to workers, and their most is fixed. It never looks at what
//! the process or the computer uses. Otherwise a node can wait with no end for memory that no node gives back.

use std::cell::Cell;
use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

use tokio::sync::oneshot::{Receiver, Sender, channel};

use crate::{Node, TooLarge};

/// The places and the memory of a process.
///
/// | The work | Its place | Its memory |
/// | --- | --- | --- |
/// | A node | From its start to its end | From its start to its end |
/// | A step in a worker | From its start to its end | That of its worker, as long as the worker lives |
///
/// A worker is a thread that keeps a value between its steps, for example an interpreter with its loaded code.
///
/// The queue looks at the work that waits when a node or a step becomes ready and when one ends.
pub struct Queue<N: Node> {
    places: usize,
    /// The most memory of the process.
    most_memory: u64,
    /// The memory of the process with no node.
    no_work: u64,
    /// The memory of a worker.
    worker: u64,
    state: Mutex<State<N::Place>>,
    /// `state` changed: for the threads of the workers.
    changed: Condvar,
    /// See [`Queue::shuffle`].
    shuffle: AtomicU64,
}

struct State<P> {
    /// By the number of the run. A run with nothing here is not there.
    runs: BTreeMap<u64, Of>,
    /// In the order of their arrival.
    waiting: Vec<Waiting<P>>,
    /// The memory of the nodes that run and of the workers that live.
    used: u64,
    /// The ticket of the work that starts next: it did not fit.
    next: Option<u64>,
    last_ticket: u64,
}

/// What a run has.
#[derive(Default, PartialEq)]
struct Of {
    /// Its places.
    places: usize,
    /// Its workers with no step.
    idle: usize,
    /// Its workers that must end: other work needs their memory.
    ending: usize,
    /// The steps that started in a worker of `idle`, until its thread sees it.
    again: usize,
    /// The steps that started with a new worker, until a thread sees it.
    fresh: usize,
}

struct Waiting<P> {
    ticket: u64,
    run: u64,
    layer: u8,
    place: P,
    need: Need,
    /// Tells a node that it starts.
    starts: Option<Sender<()>>,
}

#[derive(Clone, Copy)]
enum Need {
    /// A node with this memory.
    Memory(u64),
    /// A step: a worker of its run, or a new one.
    Step,
}

/// A node that waits to start, or that runs. The drop ends the wait, or gives its place and its memory back.
pub(crate) struct Entry<N: Node> {
    queue: Arc<Queue<N>>,
    ticket: u64,
    run: u64,
    memory: u64,
}

/// A worker, with a place while it does a step. The drop gives both back.
pub struct Worker<'a, N: Node> {
    queue: &'a Queue<N>,
    run: u64,
    works: Cell<bool>,
}

impl<P> State<P> {
    fn of(&mut self, run: u64) -> &mut Of {
        self.runs.entry(run).or_default()
    }

    fn places(&self, run: u64) -> usize {
        self.runs.get(&run).map_or(0, |of| of.places)
    }

    fn add(
        &mut self,
        run: u64,
        (layer, place): (u8, P),
        need: Need,
        starts: Option<Sender<()>>,
    ) -> u64 {
        self.last_ticket += 1;
        let ticket = self.last_ticket;
        self.waiting.push(Waiting { ticket, run, layer, place, need, starts });
        ticket
    }
}

impl<N: Node> Queue<N> {
    /// `most_memory` is the most memory of the process, `no_work` is its memory with no node, and `worker` is the memory of a
    /// worker. The budget of the nodes and the workers is `most_memory - no_work`.
    #[must_use]
    pub fn new(places: usize, most_memory: u64, no_work: u64, worker: u64) -> Self {
        let state = State {
            runs: BTreeMap::new(),
            waiting: Vec::new(),
            used: 0,
            next: None,
            last_ticket: 0,
        };
        Self {
            places,
            most_memory,
            no_work,
            worker,
            state: Mutex::new(state),
            changed: Condvar::new(),
            shuffle: AtomicU64::new(0),
        }
    }

    /// Another start order for each `seed` that is not 0. A test of a program uses it: the start order must change no
    /// result.
    pub fn shuffle(&self, seed: u64) {
        self.shuffle.store(seed, Ordering::Relaxed);
    }

    /// The turn of a node or a step among those of its run: the least one is next. `number` counts them in the order of their
    /// arrival.
    pub fn turn(&self, layer: u8, place: N::Place, number: u64) -> (u64, u8, N::Place, u64) {
        let shuffled = match self.shuffle.load(Ordering::Relaxed) {
            0 => 0,
            seed => {
                let mut hasher = DefaultHasher::new();
                (seed, number).hash(&mut hasher);
                hasher.finish()
            }
        };
        (shuffled, layer, place, number)
    }

    /// The number of places.
    pub fn places(&self) -> usize {
        self.places
    }

    /// The most memory of the process, in bytes.
    pub fn most_memory(&self) -> u64 {
        self.most_memory
    }

    /// The most memory of the nodes that run and of the workers that live, together.
    fn budget(&self) -> u64 {
        self.most_memory.saturating_sub(self.no_work)
    }

    /// Looks if `what`, which needs `memory`, can ever start.
    ///
    /// # Errors
    ///
    /// `memory` is more than the budget.
    pub fn holds(&self, what: &str, memory: u64) -> Result<(), TooLarge> {
        if memory <= self.budget() {
            return Ok(());
        }
        let (what, needs) = (what.to_owned(), self.no_work + memory);
        Err(TooLarge { what, needs, most_memory: self.most_memory })
    }

    fn state(&self) -> MutexGuard<'_, State<N::Place>> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A node of the run `run` that needs `memory` is ready: it has its inputs. The receiver gets a message when it starts.
    fn ready(
        self: &Arc<Self>,
        run: u64,
        order: (u8, N::Place),
        memory: u64,
    ) -> (Entry<N>, Receiver<()>) {
        let (starts, started) = channel();
        let mut state = self.state();
        let ticket = state.add(run, order, Need::Memory(memory), Some(starts));
        self.look(&mut state);
        (Entry { queue: Arc::clone(self), ticket, run, memory }, started)
    }

    /// Waits until `node` of the run `run` can start. An error when it never can.
    pub(crate) async fn enter(
        self: &Arc<Self>,
        run: u64,
        place: N::Place,
        node: &N,
    ) -> Result<Entry<N>, TooLarge> {
        let memory = node.memory();
        self.holds(node.name(), memory)?;
        let (entry, started) = self.ready(run, (node.layer(), place), memory);
        // The queue has the sender until then.
        let _ = started.await;
        Ok(entry)
    }

    /// Adds a step of the run `run`. It starts in a worker of the run ([`Worker::next_step`]) or in a new one
    /// ([`Queue::new_worker`]).
    pub fn add_step(&self, run: u64, layer: u8, place: N::Place) {
        let mut state = self.state();
        state.add(run, (layer, place), Need::Step, None);
        self.look(&mut state);
    }

    /// Waits until a step of the run `run` starts with a new worker. `None`: the run ended. `ended` says so, and it
    /// changes only before a call of `end_steps`.
    pub fn new_worker(&self, run: u64, ended: impl Fn() -> bool) -> Option<Worker<'_, N>> {
        let wait = |state: &mut State<N::Place>| state.of(run).fresh == 0 && !ended();
        let mut state =
            self.changed.wait_while(self.state(), wait).unwrap_or_else(PoisonError::into_inner);
        let of = state.of(run);
        (of.fresh > 0).then(|| {
            of.fresh -= 1;
            Worker { queue: self, run, works: Cell::new(true) }
        })
    }

    /// The run `run` ended: its steps do not start.
    pub fn end_steps(&self, run: u64) {
        let mut state = self.state();
        state.waiting.retain(|one| one.run != run || !matches!(one.need, Need::Step));
        let of = state.of(run);
        let (again, fresh) = (std::mem::take(&mut of.again), std::mem::take(&mut of.fresh));
        of.places -= again + fresh;
        of.idle += again;
        state.used -= fresh as u64 * self.worker;
        self.look(&mut state);
    }

    /// Starts all the work that can start now.
    fn look(&self, state: &mut State<N::Place>) {
        while let Some(at) = self.next(state) {
            self.start(state, at);
        }
        state.runs.retain(|_, of| *of != Of::default());
        self.changed.notify_all();
    }

    /// The memory that `one` takes when it starts now.
    fn takes(&self, state: &State<N::Place>, one: &Waiting<N::Place>) -> u64 {
        match one.need {
            Need::Memory(memory) => memory,
            Need::Step if state.runs.get(&one.run).is_some_and(|of| of.idle > 0) => 0,
            Need::Step => self.worker,
        }
    }

    /// The index in `waiting` of the work that starts now.
    ///
    /// The next one is that of the run with the fewest places, and the first one of that run ([`Queue::turn`]). A run with no
    /// place waits for none. When the next one does not fit in the memory, it stays the next one, and the workers with
    /// no step end. Until it starts, only a run with no place starts something, and only while the run of the next one has
    /// a place. So all the memory comes free for the next one in the end, because all that runs has an end.
    fn next(&self, state: &mut State<N::Place>) -> Option<usize> {
        let running: usize = state.runs.values().map(|of| of.places).sum();
        let fits = |one: &Waiting<_>| state.used + self.takes(state, one) <= self.budget();
        let turn = |one: &Waiting<N::Place>| {
            (state.places(one.run), self.turn(one.layer, one.place, one.ticket))
        };
        let waiting = || state.waiting.iter().enumerate();
        let next = waiting()
            .find(|(_, one)| Some(one.ticket) == state.next)
            .or_else(|| waiting().min_by_key(|(_, one)| turn(one)));
        let (at, one) = next?;
        let alone = state.places(one.run) == 0;
        let has_place = alone || running < self.places;
        if has_place && fits(one) {
            return Some(at);
        }
        let other = waiting()
            .filter(|(_, one)| !alone && state.places(one.run) == 0 && fits(one))
            .min_by_key(|(_, one)| turn(one));
        let other = other.map(|(at, _)| at);
        if has_place {
            state.next = Some(one.ticket);
            end_a_worker(state);
        }
        other
    }

    fn start(&self, state: &mut State<N::Place>, at: usize) {
        let takes = self.takes(state, &state.waiting[at]);
        let Waiting { ticket, run, need, starts, .. } = state.waiting.remove(at);
        state.next.take_if(|next| *next == ticket);
        state.used += takes;
        let of = state.of(run);
        of.places += 1;
        match need {
            // With no receiver, the drop of the entry waits for the lock.
            Need::Memory(_) => drop(starts.map(|starts| starts.send(()))),
            Need::Step if of.idle > 0 => {
                of.idle -= 1;
                of.again += 1;
            }
            Need::Step => of.fresh += 1,
        }
    }
}

/// Tells one worker with no step to end, when no other one ends now. The queue looks again at its end.
fn end_a_worker<P>(state: &mut State<P>) {
    if state.runs.values().any(|of| of.ending > 0) {
        return;
    }
    if let Some(of) = state.runs.values_mut().find(|of| of.idle > 0) {
        of.idle -= 1;
        of.ending += 1;
    }
}

impl<N: Node> Worker<'_, N> {
    /// The step ended. Waits for the next step of the run. `false`: the worker ends, because its run ended (as in
    /// [`Queue::new_worker`]) or because other work needs its memory.
    pub fn next_step(&self, ended: impl Fn() -> bool) -> bool {
        let Self { queue, run, works } = self;
        let mut state = queue.state();
        let of = state.of(*run);
        of.places -= 1;
        works.set(false);
        if of.fresh > 0 {
            // The step came before the end of this one, and no thread has it yet. Perhaps this thread is the only one.
            of.fresh -= 1;
            of.again += 1;
            state.used -= queue.worker;
        } else {
            of.idle += 1;
        }
        queue.look(&mut state);
        let wait = |state: &mut State<N::Place>| {
            let of = state.of(*run);
            of.again == 0 && of.ending == 0 && !ended()
        };
        let mut state =
            queue.changed.wait_while(state, wait).unwrap_or_else(PoisonError::into_inner);
        let of = state.of(*run);
        if of.again > 0 {
            of.again -= 1;
            works.set(true);
        } else if of.ending > 0 {
            of.ending -= 1;
        } else {
            of.idle -= 1;
        }
        works.get()
    }
}

impl<N: Node> Drop for Worker<'_, N> {
    fn drop(&mut self) {
        let mut state = self.queue.state();
        state.of(self.run).places -= usize::from(self.works.get());
        state.used -= self.queue.worker;
        self.queue.look(&mut state);
    }
}

impl<N: Node> Drop for Entry<N> {
    fn drop(&mut self) {
        let mut state = self.queue.state();
        if let Some(at) = state.waiting.iter().position(|one| one.ticket == self.ticket) {
            state.waiting.remove(at);
        } else {
            state.of(self.run).places -= 1;
            state.used -= self.memory;
        }
        self.queue.look(&mut state);
    }
}

#[cfg(test)]
mod tests {
    use futures_util::FutureExt;

    use super::*;

    /// A node with this memory. It does nothing.
    struct Size(u64);

    impl Node for Size {
        type Context = ();
        type Place = [u8; 2];
        type Output = ();
        type Failed = crate::Error;

        fn name(&self) -> &'static str {
            "a node"
        }
        fn layer(&self) -> u8 {
            0
        }
        fn memory(&self) -> u64 {
            self.0
        }
        fn file(&self, (): &()) -> Option<std::path::PathBuf> {
            None
        }
        fn bytes((): &()) -> Result<Vec<u8>, crate::Error> {
            Ok(vec![])
        }
        fn read(&self, _: &[u8]) -> Result<(), crate::Error> {
            Ok(())
        }
        fn run(&mut self, (): &()) -> Result<(), crate::Error> {
            Ok(())
        }
    }

    const FIRST: [u8; 2] = [0; 2];
    const ANY: (u8, [u8; 2]) = (0, FIRST);
    /// The memory of the process with no node, and that of a worker.
    const NO_WORK: u64 = 360 * MB;
    const WORKER: u64 = 224 * MB;
    const MB: u64 = 1 << 20;
    const GB: u64 = 1 << 30;

    /// A queue that can give `budget` bytes to work.
    fn queue(budget: u64, places: usize) -> Arc<Queue<Size>> {
        Arc::new(Queue::new(places, NO_WORK + budget, NO_WORK, WORKER))
    }

    trait Tickets {
        fn waits(&self, run: u64, memory: u64) -> u64;
        fn ends(&self, run: u64, memory: u64);
        fn started(&self, ticket: u64) -> bool;
        fn count(&self) -> usize;
    }

    impl Tickets for Arc<Queue<Size>> {
        /// A node of the run `run` becomes ready: its ticket.
        fn waits(&self, run: u64, memory: u64) -> u64 {
            let (place, _) = self.ready(run, ANY, memory);
            let ticket = place.ticket;
            // `ends` gives it back.
            std::mem::forget(place);
            ticket
        }

        /// The work of the run `run` ends.
        fn ends(&self, run: u64, memory: u64) {
            drop(Entry { queue: Self::clone(self), ticket: 0, run, memory });
        }

        fn started(&self, ticket: u64) -> bool {
            self.state().waiting.iter().all(|one| one.ticket != ticket)
        }

        /// How many pieces of work started.
        fn count(&self) -> usize {
            let state = self.state();
            state.last_ticket as usize - state.waiting.len()
        }
    }

    #[test]
    fn the_run_with_the_fewest_places_is_next() {
        let queue = queue(40 * GB, 2);
        queue.waits(1, MB);
        queue.waits(1, MB);
        assert!(queue.started(queue.waits(2, MB)), "a run with no place does not wait");
        let (first, second) = (queue.waits(1, MB), queue.waits(2, MB));
        let started = || (queue.started(first), queue.started(second));
        queue.ends(1, MB);
        assert_eq!(started(), (false, false), "there are two places");
        queue.ends(2, MB);
        assert_eq!(started(), (false, true), "the run 1 waits longer, and it has a place");
        queue.ends(1, MB);
        assert_eq!(started(), (true, true));
        queue.ends(1, MB);
        queue.ends(2, MB);
        assert!(queue.state().runs.is_empty());
        assert_eq!(queue.state().used, 0);
    }

    /// One place, and nodes that come in the wrong order. The order of a run is not that of another run.
    #[test]
    fn a_run_starts_its_least_layer_then_its_least_place() {
        let queue = queue(40 * GB, 1);
        let mut order = [
            (0, [0, 0]),
            (2, [0, 0]),
            (2, [0, 1]),
            (2, [1, 0]),
            (4, [0, 0]),
            (5, [0, 0]),
            (5, [0, 1]),
        ];
        let running = queue.ready(1, ANY, MB);
        order.reverse();
        let mut waiting: Vec<_> =
            order.into_iter().map(|one| (one, queue.ready(1, one, MB))).collect();
        drop(running);
        order.reverse();
        for next in order {
            let at = waiting.iter().position(|(_, (entry, _))| queue.started(entry.ticket));
            assert_eq!(waiting.remove(at.expect("one starts")).0, next);
        }
    }

    /// The nodes of a run that run at the same time on 8 cores, by the memory of each one, with 4 GB for the process.
    #[test]
    fn the_size_of_the_nodes_and_the_memory_give_their_number() {
        let count = |megabytes| {
            let queue = queue(4 * GB - NO_WORK, 8);
            for _ in 0..10 {
                queue.waits(1, megabytes * MB);
            }
            queue.count()
        };
        assert_eq!([212, 436, 750, 1646].map(count), [8, 8, 4, 2]);
    }

    /// The large piece of a run does not fit yet: only the first piece of another run starts.
    #[test]
    fn only_a_run_with_no_place_starts_before_the_next_piece() {
        let queue = queue(3 * GB, 8);
        queue.waits(1, GB);
        let (large, small) = (queue.waits(1, 5 * GB / 2), queue.waits(1, MB));
        assert!(!queue.started(large) && !queue.started(small));
        let (check, second) = (queue.waits(2, GB), queue.waits(2, MB));
        assert!(queue.started(check) && !queue.started(second));
        // The run of the large piece has no place now: nothing starts before it.
        queue.ends(1, GB);
        let late = queue.waits(3, MB);
        assert!(!queue.started(large) && !queue.started(late));
        queue.ends(2, GB);
        assert!([large, small, second, late].into_iter().all(|one| queue.started(one)));
    }

    /// Each time that a piece ends, small pieces of the same run and of a new run come.
    #[test]
    fn a_large_piece_starts_while_small_ones_come() {
        let queue = queue(3 * GB, 4);
        let small = GB / 2;
        queue.waits(1, small);
        queue.waits(2, small);
        let large = queue.waits(1, 3 * GB);
        for new in 3..20 {
            queue.waits(new, small);
            queue.waits(1, small);
            if queue.started(large) {
                return;
            }
            let first =
                queue.state().runs.iter().find(|(_, of)| of.places > 0).map(|(run, _)| *run);
            queue.ends(first.expect("a piece runs"), small);
        }
        panic!("the large piece waits");
    }

    /// A piece that never ends, for example a program that hangs. The work of the other runs goes on.
    #[test]
    fn work_with_no_end_does_not_stop_the_other_runs() {
        let queue = queue(3 * GB, 2);
        queue.waits(1, GB);
        for run in 2..10 {
            assert!(queue.started(queue.waits(run, 2 * GB)));
            queue.ends(run, 2 * GB);
        }
    }

    /// The command has the answer of a step before the worker waits for the next one. The run has only one thread.
    #[test]
    fn a_step_that_comes_before_the_worker_waits_starts_in_it() {
        let queue = queue(40 * GB, 8);
        let (done, does) = std::sync::mpsc::channel();
        let of_thread = Arc::clone(&queue);
        std::thread::spawn(move || {
            of_thread.add_step(1, 0, FIRST);
            let worker = of_thread.new_worker(1, || false).unwrap();
            of_thread.add_step(1, 0, FIRST);
            let next = worker.next_step(|| false);
            drop(worker);
            done.send(next).unwrap();
        });
        assert_eq!(does.recv_timeout(std::time::Duration::from_secs(5)), Ok(true));
        let state = queue.state();
        assert!(state.runs.values().all(|of| *of == Of::default()));
        assert_eq!(state.used, 0);
    }

    /// Eight nodes of one run have all the places, and another run has none.
    #[test]
    fn a_step_of_a_new_run_starts_when_all_places_are_taken() {
        let queue = queue(4 * GB, 8);
        for _ in 0..9 {
            queue.waits(1, 212 * MB);
        }
        assert_eq!(queue.count(), 8);
        queue.add_step(2, 0, FIRST);
        assert!(queue.new_worker(2, || true).is_some());
    }

    #[test]
    fn a_worker_with_no_step_ends_when_work_needs_its_memory() {
        let queue = queue(GB + WORKER, 4);
        queue.add_step(1, 0, FIRST);
        let worker = queue.new_worker(1, || true).expect("the step starts");
        let native = queue.waits(2, GB);
        assert!(queue.started(native));
        let more = queue.waits(2, 512 * MB);
        assert!(!queue.started(more));
        assert!(!worker.next_step(|| false));
        drop(worker);
        queue.ends(2, GB);
        assert!(queue.started(more));
    }

    #[test]
    fn a_step_gets_the_worker_of_its_run_that_has_no_step() {
        let queue = queue(WORKER, 4);
        (0..3).for_each(|_| queue.add_step(1, 0, FIRST));
        let worker = queue.new_worker(1, || true).expect("the step starts");
        assert!(queue.new_worker(1, || true).is_none(), "the memory holds one worker");
        assert!(worker.next_step(|| false) && worker.next_step(|| false));
        assert!(!worker.next_step(|| true));
        drop(worker);
        assert_eq!(queue.state().used, 0);
    }

    #[test]
    fn work_that_never_fits_is_an_error() {
        let queue = Arc::new(Queue::<Size>::new(8, GB, NO_WORK, WORKER));
        assert!(queue.holds("a chapter", 600 * MB).is_ok());
        let error = queue.holds("a chapter", 1000 * MB).expect_err("it never fits");
        assert_eq!((error.what.as_str(), error.needs), ("a chapter", 1360 * MB));
        assert_eq!(error.most_memory, GB);
        let entered = queue.enter(1, FIRST, &Size(1000 * MB)).now_or_never();
        assert!(entered.expect("it does not wait").is_err());
    }
}
