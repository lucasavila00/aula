//! The gate of a process: which piece of work starts next. Each piece of work of each run takes a place first, and says how
//! much memory it needs. So the runs of a process together do no more at the same time than the computer has cores, and
//! than the limit of the memory lets.
//!
//! The gate counts only the sizes that it gave to work and to isolates, and their most is fixed. It never looks at what
//! the process or the computer uses. Otherwise work can wait with no end for memory that no work gives back, for example
//! that of the `tsc` of each open project.

use std::cell::Cell;
use std::collections::BTreeMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::Diagnostic;
use tokio::sync::oneshot::{Receiver, Sender, channel};

use crate::order::Order;

/// The memory of a process with no work: the program, the models of the voice, the first isolate of a run, and `tsc`.
pub const NO_WORK: u64 = 360 << 20;

/// What a person can do when work is too large.
pub const MORE: &str =
    "set a larger limits.maxMemoryGigabytes, or give the computer or the container more memory";

/// The places and the memory of a process.
///
/// | A piece of work | Its place | Its memory |
/// | --- | --- | --- |
/// | Native work, with its `ffmpeg` | From its start to its end | From its start to its end |
/// | A step in an isolate | From its start to its end | That of its isolate, as long as the isolate lives |
///
/// The gate looks at the work that waits when a piece becomes ready and when one ends.
pub struct Gate {
    places: usize,
    /// The most memory of the process.
    most_memory: u64,
    /// The most memory of the work that runs and of the isolates that live, together.
    budget: u64,
    /// The memory of an isolate.
    isolate: u64,
    state: Mutex<State>,
    /// `state` changed: for the threads with an isolate.
    changed: Condvar,
    /// Another start order for each number that is not 0.
    #[cfg(test)]
    pub shuffle: std::sync::atomic::AtomicU64,
}

#[derive(Default)]
struct State {
    /// By the number of the run. A run with nothing here is not there.
    runs: BTreeMap<u64, Of>,
    /// In the order of their arrival.
    waiting: Vec<Waiting>,
    /// The memory of the work that runs and of the isolates that live.
    used: u64,
    /// The ticket of the piece that starts next: it did not fit.
    next: Option<u64>,
    last_ticket: u64,
}

/// What a run has.
#[derive(Default, PartialEq)]
struct Of {
    /// Its places.
    places: usize,
    /// Its isolates with no step.
    idle: usize,
    /// Its isolates that must end: other work needs their memory.
    ending: usize,
    /// The steps that started in an isolate of `idle`, until its thread sees it.
    again: usize,
    /// The steps that started with a new isolate, until a thread sees it.
    fresh: usize,
}

struct Waiting {
    ticket: u64,
    run: u64,
    order: Order,
    need: Need,
    /// Tells native work that it starts.
    starts: Option<Sender<()>>,
}

#[derive(Clone, Copy)]
enum Need {
    /// Native work with this memory.
    Memory(u64),
    /// A step: an isolate of its run, or a new one.
    Step,
}

/// Native work that waits for its place, or that has it. The drop ends the wait, or gives the place back.
pub struct Place {
    gate: Arc<Gate>,
    ticket: u64,
    run: u64,
    memory: u64,
}

/// An isolate, with a place while it does a step. The drop gives both back.
pub struct Isolate<'a> {
    gate: &'a Gate,
    run: u64,
    works: Cell<bool>,
}

/// The bytes in GB, for a person.
fn gigabytes(bytes: u64) -> f64 {
    bytes as f64 / f64::from(1 << 30)
}

impl State {
    fn of(&mut self, run: u64) -> &mut Of {
        self.runs.entry(run).or_default()
    }

    fn places(&self, run: u64) -> usize {
        self.runs.get(&run).map_or(0, |of| of.places)
    }

    fn add(&mut self, run: u64, order: Order, need: Need, starts: Option<Sender<()>>) -> u64 {
        self.last_ticket += 1;
        let ticket = self.last_ticket;
        self.waiting.push(Waiting { ticket, run, order, need, starts });
        ticket
    }
}

impl Gate {
    /// `most_memory` is the most memory of the process.
    pub fn new(places: usize, most_memory: u64, isolate: u64) -> Self {
        Self {
            places,
            most_memory,
            budget: most_memory.saturating_sub(NO_WORK),
            isolate,
            state: Mutex::default(),
            changed: Condvar::new(),
            #[cfg(test)]
            shuffle: Default::default(),
        }
    }

    /// The turn of a piece of work among those of its run: the least one is next. `number` counts
    /// the pieces in the order of their arrival.
    pub fn turn(&self, order: Order, number: u64) -> (u64, Order, u64) {
        #[cfg(not(test))]
        let shuffled = 0;
        #[cfg(test)]
        let shuffled = match self.shuffle.load(std::sync::atomic::Ordering::Relaxed) {
            0 => 0,
            seed => {
                use std::hash::{DefaultHasher, Hash, Hasher};
                let mut hasher = DefaultHasher::new();
                (seed, number).hash(&mut hasher);
                hasher.finish()
            }
        };
        (shuffled, order, number)
    }

    /// The number of places.
    pub fn places(&self) -> usize {
        self.places
    }

    /// The most memory of the process, in bytes: its limit, or the memory of the computer or the container when that is less.
    pub fn most_memory(&self) -> u64 {
        self.most_memory
    }

    /// An error when `what` needs `memory` and can never have it.
    pub fn holds(&self, what: &str, memory: u64, fix: &str) -> Result<(), Diagnostic> {
        if memory <= self.budget {
            return Ok(());
        }
        let (needs, all) = (gigabytes(NO_WORK + memory), gigabytes(self.most_memory));
        let error = format!(
            "{what} needs about {needs:.1} GB of memory, and aula can use {all:.1} GB here"
        );
        Err(Diagnostic::error(error).code("not-enough-memory").hint(fix))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Native work of the run `run` that needs `memory` is ready. The receiver gets a message when it starts.
    fn ready(self: &Arc<Self>, run: u64, order: Order, memory: u64) -> (Place, Receiver<()>) {
        let (starts, started) = channel();
        let mut state = self.state();
        let ticket = state.add(run, order, Need::Memory(memory), Some(starts));
        self.look(&mut state);
        (Place { gate: Arc::clone(self), ticket, run, memory }, started)
    }

    /// Waits until native work of the run `run` that needs `memory` can start. An error when it never can.
    pub async fn enter(
        self: &Arc<Self>,
        run: u64,
        order: Order,
        memory: u64,
    ) -> Result<Place, Diagnostic> {
        self.holds(order.layer.name(), memory, MORE)?;
        let (place, started) = self.ready(run, order, memory);
        // The gate has the sender until then.
        let _ = started.await;
        Ok(place)
    }

    /// Adds a step of the run `run`. It starts in an isolate of the run (`Isolate::next_step`) or in a new one
    /// (`new_isolate`).
    pub fn add_step(&self, run: u64, order: Order) {
        let mut state = self.state();
        state.add(run, order, Need::Step, None);
        self.look(&mut state);
    }

    /// Waits until a step of the run `run` starts with a new isolate. `None`: the run ended. `ended` says so, and it
    /// changes only before a call of `end_steps`.
    pub fn new_isolate(&self, run: u64, ended: impl Fn() -> bool) -> Option<Isolate<'_>> {
        let wait = |state: &mut State| state.of(run).fresh == 0 && !ended();
        let mut state =
            self.changed.wait_while(self.state(), wait).unwrap_or_else(PoisonError::into_inner);
        let of = state.of(run);
        (of.fresh > 0).then(|| {
            of.fresh -= 1;
            Isolate { gate: self, run, works: Cell::new(true) }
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
        state.used -= fresh as u64 * self.isolate;
        self.look(&mut state);
    }

    /// Starts all the work that can start now.
    fn look(&self, state: &mut State) {
        while let Some(at) = self.next(state) {
            self.start(state, at);
        }
        state.runs.retain(|_, of| *of != Of::default());
        self.changed.notify_all();
    }

    /// The memory that `one` takes when it starts now.
    fn takes(&self, state: &State, one: &Waiting) -> u64 {
        match one.need {
            Need::Memory(memory) => memory,
            Need::Step if state.runs.get(&one.run).is_some_and(|of| of.idle > 0) => 0,
            Need::Step => self.isolate,
        }
    }

    /// The place in `waiting` of the piece of work that starts now.
    ///
    /// The next piece is that of the run with the fewest places, and the first one of that run ([`Order`]). A run with no
    /// place waits for none. When the next piece does not fit in the memory, it stays the next one, and the isolates with
    /// no step end. Until it starts, only a run with no place starts a piece, and only while the run of the next piece has
    /// a place. So all the memory comes free for the next piece in the end, because each piece that runs has an end.
    fn next(&self, state: &mut State) -> Option<usize> {
        let running: usize = state.runs.values().map(|of| of.places).sum();
        let fits = |one: &Waiting| state.used + self.takes(state, one) <= self.budget;
        let turn = |one: &Waiting| (state.places(one.run), self.turn(one.order, one.ticket));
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
            end_an_isolate(state);
        }
        other
    }

    fn start(&self, state: &mut State, at: usize) {
        let takes = self.takes(state, &state.waiting[at]);
        let Waiting { ticket, run, need, starts, .. } = state.waiting.remove(at);
        state.next.take_if(|next| *next == ticket);
        state.used += takes;
        let of = state.of(run);
        of.places += 1;
        match need {
            // With no receiver, the drop of the place waits for the lock.
            Need::Memory(_) => drop(starts.map(|starts| starts.send(()))),
            Need::Step if of.idle > 0 => {
                of.idle -= 1;
                of.again += 1;
            }
            Need::Step => of.fresh += 1,
        }
    }
}

/// Tells one isolate with no step to end, when no other one ends now. The gate looks again at its end.
fn end_an_isolate(state: &mut State) {
    if state.runs.values().any(|of| of.ending > 0) {
        return;
    }
    if let Some(of) = state.runs.values_mut().find(|of| of.idle > 0) {
        of.idle -= 1;
        of.ending += 1;
    }
}

impl Isolate<'_> {
    /// The step ended. Waits for the next step of the run. `false`: the isolate ends, because its run ended (as in
    /// `new_isolate`)
    /// or because other work needs its memory.
    pub fn next_step(&self, ended: impl Fn() -> bool) -> bool {
        let Self { gate, run, works } = self;
        let mut state = gate.state();
        let of = state.of(*run);
        of.places -= 1;
        works.set(false);
        if of.fresh > 0 {
            // The step came before the end of this one, and no thread has it yet. Perhaps this thread is the only one.
            of.fresh -= 1;
            of.again += 1;
            state.used -= gate.isolate;
        } else {
            of.idle += 1;
        }
        gate.look(&mut state);
        let wait = |state: &mut State| {
            let of = state.of(*run);
            of.again == 0 && of.ending == 0 && !ended()
        };
        let mut state =
            gate.changed.wait_while(state, wait).unwrap_or_else(PoisonError::into_inner);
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

impl Drop for Isolate<'_> {
    fn drop(&mut self) {
        let mut state = self.gate.state();
        state.of(self.run).places -= usize::from(self.works.get());
        state.used -= self.gate.isolate;
        self.gate.look(&mut state);
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut state = self.gate.state();
        if let Some(at) = state.waiting.iter().position(|one| one.ticket == self.ticket) {
            state.waiting.remove(at);
        } else {
            state.of(self.run).places -= 1;
            state.used -= self.memory;
        }
        self.gate.look(&mut state);
    }
}

#[cfg(test)]
mod tests {
    use aula_check::export::VideoFormat;
    use futures_util::FutureExt;

    use super::*;
    use crate::draw::clip_memory;
    use crate::isolates::ISOLATE_MEMORY;
    use crate::order::Layer;

    const ANY: Order = Order::first(Layer::Check);
    const MB: u64 = 1 << 20;
    const GB: u64 = 1 << 30;

    /// A gate that can give `budget` bytes to work.
    fn gate(budget: u64, places: usize) -> Arc<Gate> {
        Arc::new(Gate::new(places, NO_WORK + budget, ISOLATE_MEMORY))
    }

    trait Tickets {
        fn waits(&self, run: u64, memory: u64) -> u64;
        fn ends(&self, run: u64, memory: u64);
        fn started(&self, ticket: u64) -> bool;
        fn count(&self) -> usize;
    }

    impl Tickets for Arc<Gate> {
        /// Native work of the run `run` becomes ready: its ticket.
        fn waits(&self, run: u64, memory: u64) -> u64 {
            let (place, _) = self.ready(run, ANY, memory);
            let ticket = place.ticket;
            // `ends` gives it back.
            std::mem::forget(place);
            ticket
        }

        /// The work of the run `run` ends.
        fn ends(&self, run: u64, memory: u64) {
            drop(Place { gate: Self::clone(self), ticket: 0, run, memory });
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
        let gate = gate(40 * GB, 2);
        gate.waits(1, MB);
        gate.waits(1, MB);
        assert!(gate.started(gate.waits(2, MB)), "a run with no place does not wait");
        let (first, second) = (gate.waits(1, MB), gate.waits(2, MB));
        let started = || (gate.started(first), gate.started(second));
        gate.ends(1, MB);
        assert_eq!(started(), (false, false), "there are two places");
        gate.ends(2, MB);
        assert_eq!(started(), (false, true), "the run 1 waits longer, and it has a place");
        gate.ends(1, MB);
        assert_eq!(started(), (true, true));
        gate.ends(1, MB);
        gate.ends(2, MB);
        assert!(gate.state().runs.is_empty());
        assert_eq!(gate.state().used, 0);
    }

    /// One place, and work that comes in the wrong order. The order of a run is not that of another run.
    #[test]
    fn a_run_starts_its_checks_then_its_last_layer() {
        let gate = gate(40 * GB, 1);
        let first = Order::first;
        let mut order = [
            first(Layer::Check),
            first(Layer::Save),
            Order { chapter: 1, ..first(Layer::Save) },
            Order { voice: 1, ..first(Layer::Save) },
            Order { video: 1, ..first(Layer::Save) },
            first(Layer::Draw),
            first(Layer::Speech),
            Order { sentence: 1, ..first(Layer::Speech) },
        ];
        let running = gate.ready(1, ANY, MB);
        order.reverse();
        let mut waiting: Vec<_> =
            order.into_iter().map(|one| (one, gate.ready(1, one, MB))).collect();
        drop(running);
        order.reverse();
        for next in order {
            let started = |(_, (place, _)): &(Order, (Place, _))| gate.started(place.ticket);
            let at = waiting.iter().position(started).expect("one starts");
            assert_eq!(waiting.remove(at).0, next);
        }
    }

    /// The chapters of an export that run at the same time on 8 cores, by the height of the file, with 4 GB for the process.
    #[test]
    fn the_size_of_the_file_and_the_memory_give_the_number_of_chapters() {
        let count = |height| {
            let gate = gate(4 * GB - NO_WORK, 8);
            let memory = clip_memory(VideoFormat::new(Some(height), None));
            for _ in 0..10 {
                gate.waits(1, memory);
            }
            gate.count()
        };
        assert_eq!([720, 1080, 1440, 2160].map(count), [8, 8, 4, 2]);
    }

    /// The large piece of a run does not fit yet: only the first piece of another run starts.
    #[test]
    fn only_a_run_with_no_place_starts_before_the_next_piece() {
        let gate = gate(3 * GB, 8);
        gate.waits(1, GB);
        let (large, small) = (gate.waits(1, 5 * GB / 2), gate.waits(1, MB));
        assert!(!gate.started(large) && !gate.started(small));
        let (check, second) = (gate.waits(2, GB), gate.waits(2, MB));
        assert!(gate.started(check) && !gate.started(second));
        // The run of the large piece has no place now: nothing starts before it.
        gate.ends(1, GB);
        let late = gate.waits(3, MB);
        assert!(!gate.started(large) && !gate.started(late));
        gate.ends(2, GB);
        assert!([large, small, second, late].into_iter().all(|one| gate.started(one)));
    }

    /// Each time that a piece ends, small pieces of the same run and of a new run come.
    #[test]
    fn a_large_piece_starts_while_small_ones_come() {
        let gate = gate(3 * GB, 4);
        let small = GB / 2;
        gate.waits(1, small);
        gate.waits(2, small);
        let large = gate.waits(1, 3 * GB);
        for new in 3..20 {
            gate.waits(new, small);
            gate.waits(1, small);
            if gate.started(large) {
                return;
            }
            let first = gate.state().runs.iter().find(|(_, of)| of.places > 0).map(|(run, _)| *run);
            gate.ends(first.expect("a piece runs"), small);
        }
        panic!("the large piece waits");
    }

    /// A piece that never ends, for example an `ffmpeg` that hangs. The work of the other runs goes on.
    #[test]
    fn work_with_no_end_does_not_stop_the_other_runs() {
        let gate = gate(3 * GB, 2);
        gate.waits(1, GB);
        for run in 2..10 {
            assert!(gate.started(gate.waits(run, 2 * GB)));
            gate.ends(run, 2 * GB);
        }
    }

    /// The command has the answer of a step before the isolate waits for the next one. The run has only one thread.
    #[test]
    fn a_step_that_comes_before_the_isolate_waits_starts_in_it() {
        let gate = gate(40 * GB, 8);
        let (done, does) = std::sync::mpsc::channel();
        let of_thread = Arc::clone(&gate);
        std::thread::spawn(move || {
            of_thread.add_step(1, ANY);
            let isolate = of_thread.new_isolate(1, || false).unwrap();
            of_thread.add_step(1, ANY);
            let next = isolate.next_step(|| false);
            drop(isolate);
            done.send(next).unwrap();
        });
        assert_eq!(does.recv_timeout(std::time::Duration::from_secs(5)), Ok(true));
        let state = gate.state();
        assert!(state.runs.values().all(|of| *of == Of::default()));
        assert_eq!(state.used, 0);
    }

    /// Eight chapters of an export have all the places, and a check has none.
    #[test]
    fn a_check_starts_during_the_renders() {
        let gate = gate(4 * GB, 8);
        let memory = clip_memory(VideoFormat::new(Some(720), None));
        for _ in 0..9 {
            gate.waits(1, memory);
        }
        assert_eq!(gate.count(), 8);
        gate.add_step(2, ANY);
        assert!(gate.new_isolate(2, || true).is_some());
    }

    #[test]
    fn an_isolate_with_no_step_ends_when_work_needs_its_memory() {
        let gate = gate(GB + ISOLATE_MEMORY, 4);
        gate.add_step(1, ANY);
        let isolate = gate.new_isolate(1, || true).expect("the step starts");
        let native = gate.waits(2, GB);
        assert!(gate.started(native));
        let more = gate.waits(2, 512 * MB);
        assert!(!gate.started(more));
        assert!(!isolate.next_step(|| false));
        drop(isolate);
        gate.ends(2, GB);
        assert!(gate.started(more));
    }

    #[test]
    fn a_step_gets_the_isolate_of_its_run_that_has_no_step() {
        let gate = gate(ISOLATE_MEMORY, 4);
        (0..3).for_each(|_| gate.add_step(1, ANY));
        let isolate = gate.new_isolate(1, || true).expect("the step starts");
        assert!(gate.new_isolate(1, || true).is_none(), "the memory holds one isolate");
        assert!(isolate.next_step(|| false) && isolate.next_step(|| false));
        assert!(!isolate.next_step(|| true));
        drop(isolate);
        assert_eq!(gate.state().used, 0);
    }

    #[test]
    fn work_that_never_fits_is_an_error() {
        let gate = Arc::new(Gate::new(8, GB, ISOLATE_MEMORY));
        assert!(gate.holds("a chapter", 600 * MB, "").is_ok());
        let error = gate.holds("a chapter at --resolution 2160", 1000 * MB, "use less");
        let error = error.expect_err("it never fits");
        assert_eq!(
            error.message,
            "a chapter at --resolution 2160 needs about 1.3 GB of memory, and aula can use 1.0 GB here"
        );
        let entered = gate.enter(1, ANY, 1000 * MB).now_or_never().expect("it does not wait");
        assert!(entered.is_err());
    }
}
