//! The places for work that uses a core. Each piece of work of each run takes a place first, so the runs together do no
//! more at the same time than the computer has cores.

use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::{io, process, thread};

use crate::slots::Slots;

/// Who shares the places.
#[derive(Debug)]
pub enum Limit {
    /// The runs of this process: it has this number of places.
    Process(usize),
    /// The runs of all processes that use the same lock files.
    Computer(Slots),
}

/// A number of places. The next free place of the process goes to the run that has the fewest places. Of two such runs, it
/// goes to the one that waits longer. So a run with one piece of work does not wait for all the work of a large run.
///
/// With `Limit::Computer`, a thread gets the lock files one by one, and only while a run waits. So each process has one
/// place in the queue of the computer, and the processes take turns.
pub struct Gate(Arc<Shared>);

struct Shared {
    limit: Limit,
    state: Mutex<State>,
    /// `state` changed, or a run ended.
    changed: Condvar,
}

#[derive(Default)]
struct State {
    /// The places that each run has, by the number of the run. A run with none is not there.
    taken: HashMap<u64, usize>,
    /// Who waits, in the order of their arrival.
    waiting: Vec<Waiting>,
    last_ticket: u64,
    /// The lock file that the thread took for those that wait.
    spare: Option<usize>,
}

struct Waiting {
    ticket: u64,
    run: u64,
}

impl State {
    /// The ticket of the one that gets the next place.
    fn next(&self) -> Option<u64> {
        // The first one of those with the fewest places.
        let next = self.waiting.iter().min_by_key(|one| self.taken.get(&one.run).unwrap_or(&0));
        next.map(|one| one.ticket)
    }
}

/// A place of a run. The drop gives it back.
pub struct Place<'a> {
    shared: &'a Shared,
    run: u64,
    /// Its lock file, with `Limit::Computer`.
    slot: Option<usize>,
}

impl Gate {
    /// # Errors
    ///
    /// The system starts no thread.
    pub fn new(limit: Limit) -> io::Result<Self> {
        let of_computer = matches!(limit, Limit::Computer(_));
        let shared = Arc::new(Shared { limit, state: Mutex::default(), changed: Condvar::new() });
        if of_computer {
            let takes = Arc::clone(&shared);
            thread::Builder::new().spawn(move || takes.take_slots())?;
        }
        Ok(Self(shared))
    }

    /// Waits for a place for the run `run`. `None`: the run ended. `ended` says so, and it changes only before a call of
    /// `wake`.
    pub fn enter(&self, run: u64, ended: impl Fn() -> bool) -> Option<Place<'_>> {
        let shared = &*self.0;
        let mut state = shared.state();
        state.last_ticket += 1;
        let ticket = state.last_ticket;
        state.waiting.push(Waiting { ticket, run });
        // The thread of the lock files can wait for this one.
        shared.changed.notify_all();
        let wait = |state: &mut State| {
            let free = match shared.limit {
                Limit::Process(places) => state.taken.values().sum::<usize>() < places,
                Limit::Computer(_) => state.spare.is_some(),
            };
            !ended() && !(free && state.next() == Some(ticket))
        };
        let mut state =
            shared.changed.wait_while(state, wait).unwrap_or_else(PoisonError::into_inner);
        state.waiting.retain(|one| one.ticket != ticket);
        let place = (!ended()).then(|| {
            *state.taken.entry(run).or_default() += 1;
            Place { shared, run, slot: state.spare.take() }
        });
        if state.waiting.is_empty() {
            shared.give_back(state.spare.take());
        }
        drop(state);
        // Another one is the next now.
        shared.changed.notify_all();
        place
    }

    /// Wakes those that wait: a run ended.
    pub fn wake(&self) {
        // With the lock, no one is between its look at `ended` and its wait.
        drop(self.0.state());
        self.0.changed.notify_all();
    }
}

impl Shared {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes a lock file each time that a run waits and none is spare. The process ends while this waits.
    fn take_slots(&self) {
        let Limit::Computer(slots) = &self.limit else { return };
        loop {
            let idle = |state: &mut State| state.waiting.is_empty() || state.spare.is_some();
            let state = self.changed.wait_while(self.state(), idle);
            drop(state.unwrap_or_else(PoisonError::into_inner));
            let slot = or_end(slots.take());
            let mut state = self.state();
            if state.waiting.is_empty() {
                // The run ended while this waited.
                self.give_back(Some(slot));
            } else {
                state.spare = Some(slot);
            }
            drop(state);
            self.changed.notify_all();
        }
    }

    /// Gives a lock file back to the computer.
    fn give_back(&self, slot: Option<usize>) {
        if let (Limit::Computer(slots), Some(slot)) = (&self.limit, slot) {
            or_end(slots.give_back(slot));
        }
    }
}

/// The value of `done`. An error of a lock file ends the process: nobody knows then which places are free. The system
/// releases those of this process.
fn or_end<T>(done: io::Result<T>) -> T {
    done.unwrap_or_else(|error| {
        eprintln!("aula cannot use its lock files: {error}");
        process::exit(1)
    })
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        self.shared.give_back(self.slot);
        let mut state = self.shared.state();
        if let Some(taken) = state.taken.get_mut(&self.run) {
            *taken -= 1;
            if *taken == 0 {
                state.taken.remove(&self.run);
            }
        }
        drop(state);
        self.shared.changed.notify_all();
    }
}

#[cfg(test)]
mod tests;
