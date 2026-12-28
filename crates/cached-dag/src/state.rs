//! Which node starts next. It has no thread, no clock and no lock: each event is a call, and the answer is what must happen.
//!
//! It counts only the sizes that it gave to nodes and to workers, and their most is fixed. It never looks at what the process
//! or the computer uses. Otherwise a node can wait with no end for memory that no node gives back.

use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};

/// The nodes that wait, the nodes that run, and the workers.
#[derive(Clone, Debug)]
pub(crate) struct State<P> {
    /// The most nodes that run at the same time.
    pub places: usize,
    /// The most memory of the nodes that run and of the workers that live, together.
    pub budget: u64,
    /// See [`crate::Queue::shuffle`].
    pub shuffle: u64,
    /// In the order of their arrival.
    waiting: Vec<Waiting<P>>,
    /// By their tickets.
    running: BTreeMap<u64, Running>,
    /// By their numbers.
    workers: BTreeMap<u64, Worker>,
    /// The ticket of the node that starts next: it did not fit.
    next: Option<u64>,
    /// The last ticket of a node or number of a worker.
    last: u64,
}

/// A node that is ready.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Ready<P> {
    pub run: u64,
    pub layer: u8,
    pub place: P,
    pub needs: Needs,
}

/// The memory of a node.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Needs {
    /// From its start to its end.
    Memory(u64),
    /// That of the worker of its run that does it, as long as the worker lives.
    Worker(u64),
}

#[derive(Clone, Copy, Debug)]
struct Waiting<P> {
    ticket: u64,
    node: Ready<P>,
}

#[derive(Clone, Copy, Debug)]
struct Running {
    run: u64,
    /// 0 for a node in a worker.
    memory: u64,
    worker: Option<u64>,
}

#[derive(Clone, Copy, Debug)]
struct Worker {
    run: u64,
    memory: u64,
    does: Does,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
enum Does {
    /// It does a node.
    Works,
    /// It waits for a node.
    Waits,
    /// It gets no other node. Its memory comes back at its end.
    Ends,
}

/// What must happen after an event.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Action {
    /// The node with this ticket starts.
    Start(u64, On),
    /// This worker, which waits for a node, ends.
    End(u64),
}

/// What runs a node.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum On {
    /// A thread of its own.
    Thread,
    /// This worker, which waits for a node.
    Worker(u64),
    /// A new worker with this number.
    NewWorker(u64),
}

impl<P: Ord + Copy> State<P> {
    pub fn new(places: usize, budget: u64) -> Self {
        Self {
            places,
            budget,
            shuffle: 0,
            waiting: Vec::new(),
            running: BTreeMap::new(),
            workers: BTreeMap::new(),
            next: None,
            last: 0,
        }
    }

    fn number(&mut self) -> u64 {
        self.last += 1;
        self.last
    }

    /// The memory of the nodes that run and of the workers that live.
    fn used(&self) -> u64 {
        self.running.values().map(|one| one.memory).sum::<u64>()
            + self.workers.values().map(|one| one.memory).sum::<u64>()
    }

    /// The places of a run.
    fn places_of(&self, run: u64) -> usize {
        self.running.values().filter(|one| one.run == run).count()
    }

    /// The worker of a run that waits for a node.
    fn waits(&self, run: u64) -> Option<u64> {
        let waits = |(_, one): &(&u64, &Worker)| one.run == run && one.does == Does::Waits;
        self.workers.iter().find(waits).map(|(number, _)| *number)
    }

    /// `node` is ready: its ticket.
    pub fn ready(&mut self, node: Ready<P>) -> (u64, Vec<Action>) {
        let ticket = self.number();
        self.waiting.push(Waiting { ticket, node });
        (ticket, self.look())
    }

    /// The node ended, or nobody waits for it any more. `more`: its worker can do another node.
    pub fn ended(&mut self, ticket: u64, more: bool) -> Vec<Action> {
        self.waiting.retain(|one| one.ticket != ticket);
        self.next.take_if(|next| *next == ticket);
        let worker = self.running.remove(&ticket).and_then(|one| one.worker);
        // It is gone when it ended with its node.
        let worker = worker.and_then(|worker| self.workers.get_mut(&worker));
        if let Some(worker) = worker.filter(|worker| worker.does == Does::Works) {
            worker.does = if more { Does::Waits } else { Does::Ends };
        }
        self.look()
    }

    /// The worker ended.
    pub fn worker_ended(&mut self, worker: u64) -> Vec<Action> {
        self.workers.remove(&worker);
        self.look()
    }

    /// The run ended: its workers get no other node.
    pub fn end_workers(&mut self, run: u64) -> Vec<Action> {
        let mut actions = Vec::new();
        for (number, worker) in self.workers.iter_mut().filter(|(_, one)| one.run == run) {
            worker.does = Does::Ends;
            actions.push(Action::End(*number));
        }
        actions
    }

    /// Starts all the nodes that can start now.
    fn look(&mut self) -> Vec<Action> {
        let mut actions = Vec::new();
        while let Some(at) = self.starts(&mut actions) {
            let Waiting { ticket, node } = self.waiting.remove(at);
            self.next.take_if(|next| *next == ticket);
            let (memory, worker, on) = match (node.needs, self.waits(node.run)) {
                (Needs::Memory(memory), _) => (memory, None, On::Thread),
                (Needs::Worker(_), Some(worker)) => (0, Some(worker), On::Worker(worker)),
                (Needs::Worker(memory), None) => {
                    let worker = self.number();
                    self.workers
                        .insert(worker, Worker { run: node.run, memory, does: Does::Waits });
                    (0, Some(worker), On::NewWorker(worker))
                }
            };
            if let Some(worker) = worker.and_then(|worker| self.workers.get_mut(&worker)) {
                worker.does = Does::Works;
            }
            self.running.insert(ticket, Running { run: node.run, memory, worker });
            actions.push(Action::Start(ticket, on));
        }
        actions
    }

    /// Whether the memory for `node` is free.
    fn fits(&self, node: &Ready<P>) -> bool {
        let takes = match node.needs {
            Needs::Memory(memory) => memory,
            Needs::Worker(_) if self.waits(node.run).is_some() => 0,
            Needs::Worker(memory) => memory,
        };
        self.used() + takes <= self.budget
    }

    /// The turn of a node: the least one is next.
    fn turn(&self, Waiting { ticket, node }: &Waiting<P>) -> (usize, u64, u8, P, u64) {
        let shuffled = match self.shuffle {
            0 => 0,
            seed => {
                let mut hasher = DefaultHasher::new();
                (seed, ticket).hash(&mut hasher);
                hasher.finish()
            }
        };
        (self.places_of(node.run), shuffled, node.layer, node.place, *ticket)
    }

    /// The index in `waiting` of the node that starts now.
    ///
    /// The next one is that of the run with the fewest places, and the first one of that run. A run with no place waits for
    /// none. When the next one does not fit in the memory, it stays the next one, and the workers that wait for a node end.
    /// Until it starts, only a run with no place starts something, and only while the run of the next one has a place. So all
    /// the memory comes free for the next one in the end, because all that runs has an end.
    fn starts(&mut self, actions: &mut Vec<Action>) -> Option<usize> {
        let waiting = || self.waiting.iter().enumerate();
        let (at, next) = waiting()
            .find(|(_, one)| Some(one.ticket) == self.next)
            .or_else(|| waiting().min_by_key(|(_, one)| self.turn(one)))?;
        let alone = self.places_of(next.node.run) == 0;
        let has_place = alone || self.running.len() < self.places;
        if has_place && self.fits(&next.node) {
            return Some(at);
        }
        let passes =
            |one: &Waiting<P>| !alone && self.places_of(one.node.run) == 0 && self.fits(&one.node);
        let other = waiting().filter(|(_, one)| passes(one)).min_by_key(|(_, one)| self.turn(one));
        let other = other.map(|(at, _)| at);
        if has_place {
            self.next = Some(next.ticket);
            // One at a time. The look at its end ends the next one.
            if other.is_none() && self.workers.values().all(|one| one.does != Does::Ends) {
                let waits = self.workers.iter_mut().find(|(_, one)| one.does == Does::Waits);
                if let Some((number, worker)) = waits {
                    worker.does = Does::Ends;
                    actions.push(Action::End(*number));
                }
            }
        }
        other
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    const MB: u64 = 1 << 20;
    const GB: u64 = 1 << 30;
    /// The memory of a worker.
    const WORKER: u64 = 224 * MB;

    /// A node of `run` with this memory, in the order of the arrival.
    fn node(run: u64, memory: u64) -> Ready<[u8; 2]> {
        Ready { run, layer: 0, place: [0; 2], needs: Needs::Memory(memory) }
    }

    /// A node of `run` that a worker does.
    fn step(run: u64) -> Ready<[u8; 2]> {
        Ready { needs: Needs::Worker(WORKER), ..node(run, 0) }
    }

    impl State<[u8; 2]> {
        /// A node becomes ready: its ticket.
        fn add(&mut self, node: Ready<[u8; 2]>) -> u64 {
            self.ready(node).0
        }

        /// The first node of `run` that runs ends.
        fn end(&mut self, run: u64) -> Vec<Action> {
            let first = self.running.iter().find(|(_, one)| one.run == run);
            let ticket = *first.expect("a node of the run runs").0;
            self.ended(ticket, true)
        }

        fn run_all(&self, tickets: &[u64]) -> bool {
            tickets.iter().all(|ticket| self.running.contains_key(ticket))
        }

        fn run_none(&self, tickets: &[u64]) -> bool {
            tickets.iter().all(|ticket| !self.running.contains_key(ticket))
        }
    }

    #[test]
    fn the_run_with_the_fewest_places_is_next() {
        let mut state = State::new(2, 40 * GB);
        state.add(node(1, MB));
        state.add(node(1, MB));
        let of_second = state.add(node(2, MB));
        assert!(state.run_all(&[of_second]), "a run with no place does not wait");
        let (first, second) = (state.add(node(1, MB)), state.add(node(2, MB)));
        state.end(1);
        assert!(state.run_none(&[first, second]), "there are two places");
        state.end(2);
        assert!(state.run_none(&[first]) && state.run_all(&[second]), "the run 1 has a place");
        state.end(1);
        assert!(state.run_all(&[first, second]));
    }

    /// One place, and nodes that come in the wrong order.
    #[test]
    fn a_run_starts_its_least_layer_then_its_least_place() {
        let mut state = State::new(1, 40 * GB);
        let order = [
            (0, [0, 0]),
            (2, [0, 0]),
            (2, [0, 1]),
            (2, [1, 0]),
            (4, [0, 0]),
            (5, [0, 0]),
            (5, [0, 1]),
        ];
        state.add(node(1, MB));
        let of = |&(layer, place): &(u8, [u8; 2])| state.add(Ready { layer, place, ..node(1, MB) });
        let tickets: Vec<_> = order.iter().rev().map(of).collect();
        for next in tickets.into_iter().rev() {
            assert_eq!(state.end(1), [Action::Start(next, On::Thread)]);
        }
    }

    /// The nodes of a run that run at the same time on 8 cores, by the memory of each one, with 4 GB for the process.
    #[test]
    fn the_size_of_the_nodes_and_the_memory_give_their_number() {
        let count = |megabytes| {
            let mut state = State::new(8, 4 * GB - 360 * MB);
            for _ in 0..10 {
                state.add(node(1, megabytes * MB));
            }
            state.running.len()
        };
        assert_eq!([212, 436, 750, 1646].map(count), [8, 8, 4, 2]);
    }

    /// The large node of a run does not fit yet: only the first node of another run starts.
    #[test]
    fn only_a_run_with_no_place_starts_before_the_next_node() {
        let mut state = State::new(8, 3 * GB);
        state.add(node(1, GB));
        let (large, small) = (state.add(node(1, 5 * GB / 2)), state.add(node(1, MB)));
        assert!(state.run_none(&[large, small]));
        let (check, second) = (state.add(node(2, GB)), state.add(node(2, MB)));
        assert!(state.run_all(&[check]) && state.run_none(&[second]));
        // The run of the large node has no place now: nothing starts before it.
        state.end(1);
        let late = state.add(node(3, MB));
        assert!(state.run_none(&[large, late]));
        state.end(2);
        assert!(state.run_all(&[large, small, second, late]));
    }

    /// Each time that a node ends, small nodes of the same run and of a new run come.
    #[test]
    fn a_large_node_starts_while_small_ones_come() {
        let mut state = State::new(4, 3 * GB);
        state.add(node(1, GB / 2));
        state.add(node(2, GB / 2));
        let large = state.add(node(1, 3 * GB));
        for new in 3..20 {
            state.add(node(new, GB / 2));
            state.add(node(1, GB / 2));
            if state.run_all(&[large]) {
                return;
            }
            let first = state.running.values().map(|one| one.run).min();
            state.end(first.expect("a node runs"));
        }
        panic!("the large node waits");
    }

    /// A node that never ends, for example a program that hangs. The nodes of the other runs go on.
    #[test]
    fn a_node_with_no_end_does_not_stop_the_other_runs() {
        let mut state = State::new(2, 3 * GB);
        state.add(node(1, GB));
        for run in 2..10 {
            let other = state.add(node(run, 2 * GB));
            assert!(state.run_all(&[other]));
            state.end(run);
        }
    }

    #[test]
    fn a_worker_does_the_nodes_of_its_run_and_ends_when_others_need_its_memory() {
        let mut state = State::new(4, GB + WORKER);
        let (first, actions) = state.ready(step(1));
        let [Action::Start(_, On::NewWorker(worker))] = actions[..] else { panic!("{actions:?}") };
        assert_eq!(state.ended(first, true), []);
        let (second, actions) = state.ready(step(1));
        assert_eq!(actions, [Action::Start(second, On::Worker(worker))]);
        // It is not that of another run.
        let (other, actions) = state.ready(step(2));
        let [Action::Start(_, On::NewWorker(failed))] = actions[..] else { panic!("{actions:?}") };
        state.ended(other, false);
        let Action::Start(..) = state.ready(node(3, GB - WORKER)).1[0] else { panic!("it fits") };
        let more = state.add(node(3, WORKER / 2));
        assert_eq!(state.ended(second, true), []);
        let ends = state.worker_ended(failed);
        assert_eq!(ends, [Action::Start(more, On::Thread)]);
        let (_, ends) = state.ready(node(3, WORKER));
        assert_eq!(ends, [Action::End(worker)]);
        assert!(matches!(state.worker_ended(worker)[..], [Action::Start(_, On::Thread)]));
    }

    /// The most nodes that wait in `all_orders_of_the_events`.
    const MOST: usize = 2;

    /// Equal for two states with the same future.
    fn name(state: &State<[u8; 2]>) -> impl Hash + Eq + use<> {
        let waiting = state.waiting.iter();
        let waiting: Vec<_> = waiting.map(|one| (one.node.run, one.node.needs)).collect();
        let mut workers: Vec<_> = state
            .workers
            .iter()
            .filter(|(_, one)| one.does != Does::Works)
            .map(|(_, one)| (one.run, one.does))
            .collect();
        workers.sort_unstable();
        let mut running: Vec<_> = state
            .running
            .values()
            .map(|one| {
                let worker =
                    one.worker.map(|worker| state.workers.get(&worker).map(|one| one.does));
                (one.run, one.memory, worker)
            })
            .collect();
        running.sort_unstable();
        let next = state.waiting.iter().position(|one| Some(one.ticket) == state.next);
        (waiting, workers, running, next)
    }

    /// The state after each event that must come: a node ends, or a worker ends.
    fn ends(state: &State<[u8; 2]>) -> Vec<(State<[u8; 2]>, Vec<Action>)> {
        let mut all = Vec::new();
        let mut one = |event: &dyn Fn(&mut State<[u8; 2]>) -> Vec<Action>| {
            let mut after = state.clone();
            let actions = event(&mut after);
            all.push((after, actions));
        };
        for (&ticket, node) in &state.running {
            one(&|state| state.ended(ticket, true));
            if let Some(worker) = node.worker {
                // The step failed. The two messages come in any order.
                one(&|state| state.ended(ticket, false));
                if state.workers.contains_key(&worker) {
                    one(&|state| state.worker_ended(worker));
                }
            }
        }
        for (&number, _) in state.workers.iter().filter(|(_, one)| one.does == Does::Ends) {
            one(&|state| state.worker_ended(number));
        }
        all
    }

    /// What must still happen: a node starts and ends, and a worker starts and ends.
    fn left(state: &State<[u8; 2]>) -> usize {
        let ends = state.workers.values().filter(|one| one.does == Does::Ends).count();
        4 * state.waiting.len() + 2 * state.running.len() + 2 * state.workers.len() - ends
    }

    /// Goes from the empty state through all the orders of the events, with 2 places, 2 runs and memory for 3 workers.
    #[test]
    fn all_orders_of_the_events() {
        let budget = 3 * WORKER;
        let mut seen = HashSet::new();
        let mut todo = vec![State::new(2, budget)];
        while let Some(state) = todo.pop() {
            if !seen.insert(name(&state)) {
                continue;
            }
            assert!(state.used() <= budget, "{state:?}");
            let mut after = ends(&state);
            // Something that must come goes on, and each one leaves less to do. So all that waits runs, whatever ends first.
            assert!(state.waiting.is_empty() || !after.is_empty(), "{state:?}");
            assert!(after.iter().all(|(after, _)| left(after) < left(&state)), "{state:?}");
            // No worker stays with no node, no end and no wait for a node. So `used` is 0 after the end of all runs.
            let works = state.workers.iter().filter(|(_, one)| one.does == Does::Works);
            for (number, _) in works {
                assert!(state.running.values().any(|one| one.worker == Some(*number)), "{state:?}");
            }
            for one in &state.waiting {
                let mut stopped = state.clone();
                let actions = stopped.ended(one.ticket, false);
                after.push((stopped, actions));
            }
            for run in [1, 2] {
                let mut stopped = state.clone();
                let waits = stopped.waiting.iter().filter(|one| one.node.run == run);
                // The program drops the nodes that wait first.
                for ticket in waits.map(|one| one.ticket).collect::<Vec<_>>() {
                    stopped.ended(ticket, false);
                }
                if stopped.waiting.iter().all(|one| one.node.run != run) {
                    let actions = stopped.end_workers(run);
                    after.push((stopped, actions));
                }
                if state.waiting.len() < MOST {
                    for node in [step(run), node(run, WORKER), node(run, budget)] {
                        let mut more = state.clone();
                        let (_, actions) = more.ready(node);
                        after.push((more, actions));
                    }
                }
            }
            for (after, actions) in after {
                // When the run of the next node has nothing that runs, no other node starts before it. So it starts when all that
                // runs now ended, also when small nodes come all the time.
                let next = state.waiting.iter().find(|one| Some(one.ticket) == state.next);
                let waits = next.filter(|_| after.next == state.next);
                if waits.is_some_and(|one| state.places_of(one.node.run) == 0) {
                    let starts = |one: &Action| matches!(one, Action::Start(..));
                    assert!(!actions.iter().any(starts), "{state:?} {actions:?}");
                }
                todo.push(after);
            }
        }
        assert!(seen.len() > 1000, "{} states", seen.len());
    }
}
