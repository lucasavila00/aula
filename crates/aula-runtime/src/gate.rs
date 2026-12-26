//! The places of a process for work that uses a core. Each piece of work of each run takes a place first, so the runs of
//! a process together do no more at the same time than the computer has cores.

use std::collections::HashMap;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

/// A number of places. The next free place goes to the run that has the fewest places. Of two such runs, it goes to the
/// one that waits longer. So a run with one piece of work does not wait for all the work of a large run.
pub struct Gate {
    places: usize,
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
    gate: &'a Gate,
    run: u64,
}

impl Gate {
    pub fn new(places: usize) -> Self {
        Self { places, state: Mutex::default(), changed: Condvar::new() }
    }

    /// The number of places.
    pub fn places(&self) -> usize {
        self.places
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Waits for a place for the run `run`. `None`: the run ended. `ended` says so, and it changes only before a call of
    /// `wake`.
    pub fn enter(&self, run: u64, ended: impl Fn() -> bool) -> Option<Place<'_>> {
        let mut state = self.state();
        state.last_ticket += 1;
        let ticket = state.last_ticket;
        state.waiting.push(Waiting { ticket, run });
        let wait = |state: &mut State| {
            let free = state.taken.values().sum::<usize>() < self.places;
            !ended() && !(free && state.next() == Some(ticket))
        };
        let mut state =
            self.changed.wait_while(state, wait).unwrap_or_else(PoisonError::into_inner);
        state.waiting.retain(|one| one.ticket != ticket);
        let place = (!ended()).then(|| {
            *state.taken.entry(run).or_default() += 1;
            Place { gate: self, run }
        });
        drop(state);
        // Another one is the next now.
        self.changed.notify_all();
        place
    }

    /// Wakes those that wait: a run ended.
    pub fn wake(&self) {
        // With the lock, no one is between its look at `ended` and its wait.
        drop(self.state());
        self.changed.notify_all();
    }
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        let mut state = self.gate.state();
        if let Some(taken) = state.taken.get_mut(&self.run) {
            *taken -= 1;
            if *taken == 0 {
                state.taken.remove(&self.run);
            }
        }
        drop(state);
        self.gate.changed.notify_all();
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::channel;
    use std::thread;

    use super::*;

    /// Waits until `count` threads wait for a place.
    fn until_waiting(gate: &Gate, count: usize) {
        while gate.state().waiting.len() < count {
            thread::yield_now();
        }
    }

    #[test]
    fn the_run_with_the_fewest_places_is_next() {
        let gate = Gate::new(2);
        let first = gate.enter(1, || false).expect("a place");
        let second = gate.enter(1, || false).expect("a place");
        let (enters, entered) = channel();
        thread::scope(|scope| {
            for (waiting, run) in [1, 2].into_iter().enumerate() {
                let (gate, enters) = (&gate, enters.clone());
                scope.spawn(move || {
                    let place = gate.enter(run, || false);
                    enters.send(run).expect("the test reads");
                    drop(place);
                });
                until_waiting(gate, waiting + 1);
            }
            assert!(entered.try_recv().is_err(), "there are two places");
            // The run 1 waits longer, and it has one place.
            drop(first);
            assert_eq!(entered.recv(), Ok(2));
            assert_eq!(entered.recv(), Ok(1));
        });
        drop(second);
        assert!(gate.state().taken.is_empty());
    }

    #[test]
    fn a_run_that_ended_does_not_wait() {
        let gate = Gate::new(1);
        let _place = gate.enter(1, || false).expect("a place");
        let ended = AtomicBool::new(false);
        thread::scope(|scope| {
            let waits = scope.spawn(|| gate.enter(2, || ended.load(Ordering::Relaxed)).is_none());
            until_waiting(&gate, 1);
            ended.store(true, Ordering::Relaxed);
            gate.wake();
            assert!(waits.join().expect("no panic"));
        });
        assert!(gate.state().waiting.is_empty());
    }
}
