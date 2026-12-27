//! The work of a run: each piece is one future, and what a piece takes is an `await` of another one. The futures of a command
//! run on one thread. Its native work runs on other threads, when the gate of the process has a place for it (`gate`).
//!
//! The end of a command drops its future. The work that waits then never starts, and the work that runs ends its piece: it
//! has its place and its memory until then.

use std::any::Any;
use std::cell::Cell;
use std::future::{Future, pending, poll_fn};
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::pin::pin;
use std::sync::Arc;
use std::task::Poll;

use futures_util::future::{Either, FutureExt, select};
use futures_util::stream::{FuturesOrdered, StreamExt};
use tokio::sync::oneshot::Receiver;
use tokio::task::{JoinHandle, spawn_blocking};

use crate::chapters::Failed;
use crate::gate::Gate;
use crate::kept::Kept;
use crate::order::Order;

/// Starts the native work of a run.
#[derive(Clone)]
pub struct Runner {
    gate: Arc<Gate>,
    run: u64,
}

impl Runner {
    /// That of the run `run`.
    pub fn new(kept: &Kept, run: u64) -> Self {
        Self { gate: Arc::clone(&kept.gate), run }
    }

    /// Does `work`, which needs `memory` bytes, on a thread of its own, when the gate lets it start. `order` is its place in the
    /// command. A panic is its error.
    ///
    /// The work has no place before this call. So all that it waits for, such as a download or the result of other work, is an
    /// `await` before the call.
    pub async fn run<T: Send + 'static>(
        &self,
        order: Order,
        memory: u64,
        work: impl FnOnce() -> Result<T, Failed> + Send + 'static,
    ) -> Result<T, Failed> {
        let place = self.gate.enter(self.run, order, memory).await;
        let made = joined(spawn_blocking(move || {
            let made = catch_unwind(AssertUnwindSafe(work));
            (made.unwrap_or_else(|panic| Err(Failed::Isolate(defect(&*panic)))), place)
        }));
        // The place comes back here, on the thread of the futures: no work starts between an error and `in_order`.
        let (made, _place) = made.await.unwrap_or_else(|panic| resume_unwind(panic));
        made
    }
}

/// Does `works` at the same time: what each one gave, in their order. The error is the first one in that order, so it is the
/// same in each run. After an error, the works after it do not start, and the works before it end.
pub async fn in_order<T, F: Future<Output = Result<T, Failed>>>(
    works: impl IntoIterator<Item = F>,
) -> Result<Vec<T>, Failed> {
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
pub async fn both<A, B, E>(
    first: impl Future<Output = Result<A, E>>,
    second: impl Future<Output = Result<B, E>>,
) -> Result<(A, B), E> {
    match select(pin!(first), pin!(second)).await {
        Either::Left((first, second)) => Ok((first?, second.await?)),
        Either::Right((second, first)) => Ok((first.await?, second?)),
    }
}

/// What `work` gives. A panic is a defect of aula.
pub async fn guarded<T>(work: impl Future<Output = Result<T, Failed>>) -> Result<T, Failed> {
    let made = AssertUnwindSafe(work).catch_unwind().await;
    made.unwrap_or_else(|panic| Err(Failed::Isolate(defect(&*panic))))
}

/// The error of a panic.
pub fn defect(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<String>().map(String::as_str);
    let text = text.or_else(|| panic.downcast_ref::<&str>().copied());
    format!("a defect of aula: {}", text.unwrap_or("a thread panicked"))
}

/// What the sender of `got` sends. It goes with no value only when the run ended: the future of the command is dropped then,
/// so this one does not go on.
pub async fn received<T>(got: Receiver<T>) -> T {
    match got.await {
        Ok(got) => got,
        Err(_) => pending().await,
    }
}

/// What `task` gives, or its panic. It is cancelled only when the run ended, as in [`received`].
pub async fn joined<T>(task: JoinHandle<T>) -> Result<T, Box<dyn Any + Send>> {
    match task.await.map_err(tokio::task::JoinError::try_into_panic) {
        Ok(made) => Ok(made),
        Err(Ok(panic)) => Err(panic),
        Err(Err(_)) => pending().await,
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Mutex, mpsc};
    use std::time::Duration;

    use tokio::sync::oneshot::channel;
    use tokio::time::timeout;

    use super::*;
    use crate::gate::{Memory, MemoryNow};
    use crate::order::Layer;
    use crate::outside::new_runtime;

    const ANY: Order = Order::first(Layer::Check);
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
    fn runner(cores: u32) -> Runner {
        let now = Box::new(|| MemoryNow { free: 16 << 30, own: 0 });
        Runner::new(&Kept::new(cores, Memory { all: 16 << 30, now }), 1)
    }

    /// What `work` gives. It fails when `what` does not come.
    fn ends<T>(what: &str, work: impl Future<Output = T>) -> T {
        let runtime = new_runtime().map_err(|failure| failure.message).expect("a runtime");
        let made = runtime.block_on(async { timeout(MOST, work).await });
        made.unwrap_or_else(|_| panic!("{what} did not come in {MOST:?}"))
    }

    fn text<T>(made: Result<T, Failed>) -> String {
        match made {
            Err(Failed::Isolate(text)) => text,
            _ => panic!("no error of an isolate"),
        }
    }

    #[test]
    fn a_stop_drops_the_work_that_waits_and_the_work_that_runs_keeps_its_place() {
        let (runner, log) = (runner(1), Log::default());
        let (starts, started) = channel();
        let (ends_first, end) = mpsc::channel();
        ends("the end of the next work", async {
            let first = {
                let log = log.clone();
                runner.run(ANY, MB, move || {
                    let _ = starts.send(());
                    end.recv_timeout(MOST).expect("the test ends the first work");
                    log.add("the first work ends");
                    Ok(())
                })
            };
            let waits = || {
                let log = log.clone();
                runner.run(ANY, MB, move || {
                    log.add("work that waited starts");
                    Ok(())
                })
            };
            let command =
                in_order([first.boxed_local(), waits().boxed_local(), waits().boxed_local()]);
            // The stop comes while one work runs and two wait: it drops the future of the command.
            let stopped = select(command.boxed_local(), started).await;
            assert!(matches!(stopped, Either::Right(_)), "the first work does not end");
            drop(stopped);
            let next = runner.run(ANY, MB, {
                let log = log.clone();
                move || {
                    log.add("the next work starts");
                    Ok(())
                }
            });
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
                let made = runner.run(ANY, MB, move || match chapter {
                    1 => {
                        let failed = failed.expect("the chapter 1 has it");
                        failed.recv_timeout(MOST).expect("the chapter 3 fails");
                        Err(Failed::Isolate("the chapter 1".to_owned()))
                    }
                    2 => {
                        log.add("the chapter 2 ends");
                        Ok(())
                    }
                    3 => Err(Failed::Isolate("the chapter 3".to_owned())),
                    _ => {
                        log.add("the chapter 4 starts");
                        Ok(())
                    }
                });
                let made = made.await;
                if chapter == 3 {
                    fails.send(()).expect("the chapter 1 waits");
                }
                made
            }
        });
        let made = ends("the error", in_order(chapters));
        assert_eq!(text(made), "the chapter 1");
        assert_eq!(log.take(), ["the chapter 2 ends"]);
    }

    #[test]
    fn a_panic_is_the_error_of_its_work_and_gives_the_place_back() {
        let runner = runner(1);
        let (made, next) = ends("the next work", async {
            let made = runner.run(ANY, MB, || -> Result<(), Failed> { panic!("no chapter {}", 7) });
            (made.await, runner.run(ANY, MB, || Ok(1)).await)
        });
        assert_eq!(text(made), "a defect of aula: no chapter 7");
        assert!(matches!(next, Ok(1)));
        let made = ends("the error of the future", guarded(async { panic!("no video") }));
        assert_eq!(text::<()>(made), "a defect of aula: no video");
    }
}
