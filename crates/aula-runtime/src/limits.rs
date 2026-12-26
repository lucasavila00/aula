//! The limits of a run, which are for all its isolates together. A thread for each isolate looks at the clock and
//! asks the isolate for its memory; V8 calls `near_heap_limit` when the JavaScript heap is full. Each one ends the
//! code of the isolates of the run: JavaScript cannot catch that end.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::platform::{self, Memories};
use crate::{Limits, RunError, RunStop};

/// The time between two looks at the memory.
const LOOK: Duration = Duration::from_millis(10);

/// The heap that V8 gets when it is at the limit, to go on until the code ends: more than its largest
/// array (1 GB). With no room for the allocation that it is in, V8 aborts the process.
const LAST_ROOM: usize = 4 << 30;

/// The looks at too much memory, one after the other, that end a run of several isolates: each one collects its garbage
/// at its own look.
const LOOKS: usize = 5;

/// The limits of the code of one isolate, and what the isolates of a run share.
#[derive(Clone)]
pub struct Own {
    /// The number of the run in its process.
    pub run: u64,
    pub limits: Limits,
    /// The most time of one step.
    step: Duration,
    /// The time and the error of the end of a run that has a time limit.
    deadline: Option<(Instant, RunError)>,
    /// The limit that the code went over.
    over: Arc<OnceLock<RunError>>,
    /// The bytes that all the isolates of the run hold, and those of native code (`hold_native`).
    held: Arc<AtomicUsize>,
    /// Another thread sets it to end the code of the isolate.
    pub stop: Arc<AtomicBool>,
    /// The caller of the run uses it to end the code of all its isolates.
    run_stop: RunStop,
}

impl Own {
    /// Those of the code of the run `run`, which starts now and which `run_stop` ends. A step has the time `step`.
    pub fn new(run: u64, limits: Limits, step: Duration, run_stop: RunStop) -> Self {
        let deadline = match limits {
            Limits::Machine { .. } => None,
            Limits::Run { time, .. } => Some((Instant::now() + time, RunError::Time(time))),
        };
        Self {
            run,
            limits,
            step,
            deadline,
            over: Arc::default(),
            held: Arc::default(),
            stop: Arc::default(),
            run_stop,
        }
    }

    /// Those of other isolates that do work of the run: a limit of one of them ends all.
    pub fn of_others(&self) -> Self {
        Self { stop: Arc::default(), ..self.clone() }
    }

    /// Whether the code must end: the run is over one of its limits, or another thread stops the code.
    pub fn ended(&self) -> bool {
        if let Some((_, error)) = self.deadline.as_ref().filter(|(end, _)| Instant::now() >= *end) {
            let _ = self.over.set(error.clone());
        }
        self.over.get().is_some() || self.stopped() || self.stop.load(Ordering::Relaxed)
    }

    /// Whether the caller of the run stopped it.
    pub fn stopped(&self) -> bool {
        self.run_stop.stopped()
    }

    /// Counts the memory of native code that grew from `before` to `now` bytes. The isolates of the run share it.
    pub fn hold_native(&self, before: usize, now: usize) {
        self.held.fetch_add(now, Ordering::Relaxed);
        self.held.fetch_sub(before, Ordering::Relaxed);
    }

    /// The time at which the run must end.
    pub fn deadline(&self) -> Option<Instant> {
        self.deadline.as_ref().map(|(end, _)| *end)
    }

    /// The limit that the code went over.
    pub fn over(&self) -> Option<RunError> {
        self.over.get().cloned()
    }
}

/// The time that an isolate used for its step.
///
/// | Isolate | A step |
/// | --- | --- |
/// | The first one of a run | What its code does from one wait for other work to the next one |
/// | Each other one | All that it does while it holds one place |
#[derive(Default)]
pub struct StepClock(Mutex<Option<Used>>);

/// The time of a step.
struct Used {
    /// The time before the last pause.
    before: Duration,
    /// The time of the start, or of the end of the last pause. `None`: the clock is in a pause.
    since: Option<Instant>,
}

impl StepClock {
    fn used(&self) -> MutexGuard<'_, Option<Used>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A step starts.
    pub fn start(&self) {
        *self.used() = Some(Used { before: Duration::ZERO, since: Some(Instant::now()) });
    }

    /// The step ended.
    pub fn stop(&self) {
        *self.used() = None;
    }

    /// The step waits for a job, for a person or for another program: its code does nothing then.
    pub fn pause(&self) {
        if let Some(Used { before, since }) = &mut *self.used() {
            *before += since.take().map_or(Duration::ZERO, |since| since.elapsed());
        }
    }

    /// The wait is over.
    pub fn go_on(&self) {
        if let Some(Used { since, .. }) = &mut *self.used() {
            since.get_or_insert_with(Instant::now);
        }
    }

    /// Whether the step used more than `most`.
    fn over(&self, most: Duration) -> bool {
        self.used().as_ref().is_some_and(|Used { before, since }| {
            *before + since.map_or(Duration::ZERO, |since| since.elapsed()) > most
        })
    }
}

/// What the thread and the callbacks of V8 share.
struct Shared {
    own: Own,
    step: Arc<StepClock>,
    memories: Memories,
    /// The bytes of this isolate in `Own::held`.
    held: AtomicUsize,
    isolate: v8::IsolateHandle,
    /// A `look_at_memory` waits for the isolate.
    asked: AtomicBool,
    /// The last looks that found too much memory in the run.
    full: AtomicUsize,
}

impl Shared {
    /// The bytes that the isolates of the run hold: their heaps, array buffers and WebAssembly memories.
    fn held(&self, isolate: &mut v8::Isolate) -> usize {
        let heap = isolate.get_heap_statistics();
        let memories = self.memories.load(Ordering::Relaxed);
        self.hold(heap.used_heap_size() + heap.external_memory() + memories)
    }

    /// Counts `now` bytes for this isolate: the bytes of the run.
    fn hold(&self, now: usize) -> usize {
        let before = self.held.swap(now, Ordering::Relaxed);
        let all = &self.own.held;
        all.fetch_add(now, Ordering::Relaxed);
        all.fetch_sub(before, Ordering::Relaxed) - before
    }

    fn end(&self, error: RunError) {
        let _ = self.own.over.set(error);
        self.isolate.terminate_execution();
    }
}

/// Holds the code of one isolate to the limits of its run. Drop it after the isolate: V8 has pointers to it.
pub struct Watch {
    shared: Arc<Shared>,
    watch: Option<(Sender<()>, JoinHandle<()>)>,
}

impl Watch {
    /// Starts to watch `isolate`, which has the address `address` and the clock `step`.
    pub fn start(
        isolate: &mut v8::Isolate,
        address: usize,
        own: &Own,
        step: Arc<StepClock>,
    ) -> Self {
        let shared = Arc::new(Shared {
            own: own.clone(),
            step,
            memories: Memories::default(),
            held: AtomicUsize::new(0),
            isolate: isolate.thread_safe_handle(),
            asked: AtomicBool::new(false),
            full: AtomicUsize::new(0),
        });
        platform::count_memories(Some(Arc::clone(&shared.memories)));
        isolate.add_near_heap_limit_callback(near_heap_limit, pointer(&shared));
        let (stop, stopped) = channel::<()>();
        let watched = Arc::clone(&shared);
        let thread = std::thread::spawn(move || {
            let mut woken = false;
            while stopped.recv_timeout(LOOK) == Err(RecvTimeoutError::Timeout) {
                if watched.step.over(watched.own.step) {
                    watched.end(RunError::Step(watched.own.step));
                }
                // Again until the run is over: code that a callback calls after the first end runs.
                if watched.own.ended() {
                    watched.isolate.terminate_execution();
                    if !woken {
                        // The thread of the isolate can wait for work that does not come: it looks at `ended` again.
                        platform::post_call(address, |_| {});
                        woken = true;
                    }
                } else if matches!(watched.own.limits, Limits::Run { .. })
                    && !watched.asked.swap(true, Ordering::AcqRel)
                {
                    watched.isolate.request_interrupt(look_at_memory, pointer(&watched));
                }
            }
        });
        Self { shared, watch: Some((stop, thread)) }
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        platform::count_memories(None);
        if let Some((stop, thread)) = self.watch.take() {
            drop(stop);
            let _ = thread.join();
        }
        self.shared.hold(0);
    }
}

fn pointer(shared: &Arc<Shared>) -> *mut c_void {
    Arc::as_ptr(shared).cast_mut().cast()
}

/// Ends the run when it holds more memory than its limit after a garbage collection.
#[expect(unsafe_code, reason = "V8 gives the isolate and the data as raw pointers")]
unsafe extern "C" fn look_at_memory(isolate: v8::UnsafeRawIsolatePtr, data: *mut c_void) {
    // SAFETY: `data` is the `Shared` of the `Watch` of this isolate, which lives longer than it.
    let shared = unsafe { &*data.cast::<Shared>() };
    // SAFETY: V8 calls this on the thread of the isolate, which is alive and entered.
    let mut isolate = unsafe { v8::Isolate::from_raw_isolate_ptr(isolate) };
    shared.asked.store(false, Ordering::Release);
    let Limits::Run { memory, .. } = shared.own.limits else { return };
    if shared.held(&mut isolate) <= memory {
        return shared.full.store(0, Ordering::Relaxed);
    }
    isolate.low_memory_notification();
    let held = shared.held(&mut isolate);
    let looks = shared.full.fetch_add(1, Ordering::Relaxed) + 1;
    let alone = held == shared.held.load(Ordering::Relaxed);
    if held > memory && (alone || looks >= LOOKS) {
        shared.end(RunError::Memory(memory));
    }
}

/// The JavaScript heap is full, also after garbage collections: ends the run, and gives V8 the room to
/// get there.
#[expect(unsafe_code, reason = "V8 gives the data as a raw pointer")]
unsafe extern "C" fn near_heap_limit(data: *mut c_void, limit: usize, _first: usize) -> usize {
    // SAFETY: as in `look_at_memory`.
    let shared = unsafe { &*data.cast::<Shared>() };
    let memory = match shared.own.limits {
        Limits::Machine { .. } => limit,
        Limits::Run { memory, .. } => memory,
    };
    shared.end(RunError::Memory(memory));
    limit + LAST_ROOM
}
