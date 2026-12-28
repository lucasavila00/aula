//! The turns at the speech servers, for all of them together: `speechRequestsAtOnce` of the settings, for all the builds and the narration URLs.

use std::collections::HashMap;
use std::num::NonZeroU32;
use std::sync::{Arc, Mutex, PoisonError, Weak};

use tokio::sync::{OwnedMutexGuard, OwnedSemaphorePermit, Semaphore};

/// One lock for each name, while a request uses it.
#[derive(Default)]
pub struct Locks(Mutex<HashMap<String, Weak<tokio::sync::Mutex<()>>>>);

impl Locks {
    /// Waits for the lock `name`.
    pub async fn lock(&self, name: &str) -> OwnedMutexGuard<()> {
        self.of(name).lock_owned().await
    }

    fn of(&self, name: &str) -> Arc<tokio::sync::Mutex<()>> {
        // Each change of the map is one statement, so a panic leaves it whole.
        let mut locks = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(lock) = locks.get(name).and_then(Weak::upgrade) {
            return lock;
        }
        locks.retain(|_, lock| lock.strong_count() > 0);
        let lock = Arc::default();
        locks.insert(name.to_owned(), Arc::downgrade(&lock));
        lock
    }
}

/// The places at the speech servers. They go to the requests in the order in which these came, but only one request of each
/// asker is in that line. So a build with many sentences does not keep the others waiting.
pub struct Turns {
    places: Arc<Semaphore>,
    askers: Locks,
}

impl Turns {
    pub fn new(at_once: NonZeroU32) -> Self {
        let places = Arc::new(Semaphore::new(at_once.get() as usize));
        Self { places, askers: Locks::default() }
    }

    /// Waits for a place for `asker`. Its drop gives the place to the next one.
    pub async fn take(&self, asker: &str) -> OwnedSemaphorePermit {
        let _in_line = self.askers.lock(asker).await;
        let place = self.places.clone().acquire_owned().await;
        place.expect("nothing closes the semaphore")
    }
}

#[cfg(test)]
mod tests {
    use futures_util::StreamExt as _;
    use futures_util::stream::FuturesUnordered;

    use super::*;

    #[tokio::test]
    async fn each_asker_gets_its_turn() {
        let turns = Turns::new(NonZeroU32::MIN);
        // One build asks for all its sentences before the two others come.
        let waiting: FuturesUnordered<_> = ["long", "long", "long", "long", "short", "url"]
            .into_iter()
            .map(async |asker| {
                let _place = turns.take(asker).await;
                tokio::task::yield_now().await;
                asker
            })
            .collect();
        let served: Vec<_> = waiting.collect().await;
        assert_eq!(served, ["long", "long", "short", "url", "long", "long"]);
    }
}
