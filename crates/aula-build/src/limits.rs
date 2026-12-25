//! The limits of a run. A thread looks at the clock and asks the isolate for its memory; V8 calls
//! `near_heap_limit` when the JavaScript heap is full. Each one ends the code of the isolate:
//! JavaScript cannot catch that end.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::platform::{self, Memories};
use crate::{Limits, RunError};

/// The time between two looks at the memory.
const LOOK: Duration = Duration::from_millis(10);

/// The heap that V8 gets when it is at the limit, to go on until the code ends: more than its largest
/// array (1 GB). With no room for the allocation that it is in, V8 aborts the process.
const LAST_ROOM: usize = 4 << 30;

/// The limits of one isolate of a run. A run has one or two: its code, and its guard. The two share the
/// memory and the end of the time.
#[derive(Clone)]
pub struct Own {
    pub limits: Limits,
    deadline: Option<Instant>,
    /// Another thread sets it to end the code of the isolate.
    pub stop: Arc<AtomicBool>,
    /// The bytes that each isolate of the run holds.
    held: Arc<[AtomicUsize; 2]>,
    /// The place of this isolate in `held`.
    place: usize,
}

impl Own {
    /// Those of the code of a run that starts now.
    pub fn new(limits: Limits) -> Self {
        let deadline = match limits {
            Limits::Machine { .. } => None,
            Limits::Run { time, .. } => Some(Instant::now() + time),
        };
        Self { limits, deadline, stop: Arc::default(), held: Arc::default(), place: 0 }
    }

    /// Those of the code of the same run, which starts again.
    pub fn again(&self) -> Self {
        Self { stop: Arc::default(), ..self.clone() }
    }

    /// Those of its guard.
    pub fn of_guard(&self) -> Self {
        Self { place: 1, ..self.again() }
    }
}

/// What the thread and the callbacks of V8 share.
struct Shared {
    own: Own,
    memories: Memories,
    isolate: v8::IsolateHandle,
    /// The limit that the run went over.
    over: OnceLock<RunError>,
    /// A `look_at_memory` waits for the isolate.
    asked: AtomicBool,
}

impl Shared {
    /// The bytes that the isolates of the run hold: their heaps, array buffers and WebAssembly memories.
    fn held(&self, isolate: &mut v8::Isolate) -> usize {
        let heap = isolate.get_heap_statistics();
        let memories = self.memories.load(Ordering::Relaxed);
        let own = heap.used_heap_size() + heap.external_memory() + memories;
        self.own.held[self.own.place].store(own, Ordering::Relaxed);
        self.own.held.iter().map(|held| held.load(Ordering::Relaxed)).sum()
    }

    fn end(&self, error: RunError) {
        let _ = self.over.set(error);
        self.isolate.terminate_execution();
    }
}

/// Holds the code of one isolate to its limits. Drop it after the isolate: V8 has pointers to it.
pub struct Watch {
    shared: Arc<Shared>,
    /// The time and the error of the end of a run that has a time limit.
    deadline: Option<(Instant, RunError)>,
    watch: Option<(Sender<()>, JoinHandle<()>)>,
}

impl Watch {
    /// Starts to watch `isolate`.
    pub fn start(isolate: &mut v8::Isolate, own: &Own) -> Self {
        let limits = own.limits;
        let shared = Arc::new(Shared {
            own: own.clone(),
            memories: Memories::default(),
            isolate: isolate.thread_safe_handle(),
            over: OnceLock::new(),
            asked: AtomicBool::new(false),
        });
        platform::count_memories(Some(Arc::clone(&shared.memories)));
        isolate.add_near_heap_limit_callback(near_heap_limit, pointer(&shared));
        let deadline = match limits {
            Limits::Machine { .. } => None,
            Limits::Run { time, .. } => own.deadline.map(|end| (end, RunError::Time(time))),
        };
        let (stop, stopped) = channel::<()>();
        let watched = Arc::clone(&shared);
        let end = deadline.clone();
        let thread = std::thread::spawn(move || {
            while stopped.recv_timeout(LOOK) == Err(RecvTimeoutError::Timeout) {
                // Again until the run is over: code that a callback calls after the first end runs.
                if let Some(over) = watched.over.get() {
                    watched.end(over.clone());
                } else if watched.own.stop.load(Ordering::Relaxed) {
                    watched.isolate.terminate_execution();
                } else if let Some((_, error)) =
                    end.as_ref().filter(|(end, _)| Instant::now() >= *end)
                {
                    watched.end(error.clone());
                } else if matches!(limits, Limits::Run { .. })
                    && !watched.asked.swap(true, Ordering::AcqRel)
                {
                    watched.isolate.request_interrupt(look_at_memory, pointer(&watched));
                }
            }
        });
        Self { shared, deadline, watch: Some((stop, thread)) }
    }

    /// Whether the code must end: the run is over one of its limits, or another thread stops the code.
    pub fn ended(&self) -> bool {
        if let Some((_, error)) = self.deadline.as_ref().filter(|(end, _)| Instant::now() >= *end) {
            let _ = self.shared.over.set(error.clone());
        }
        self.shared.over.get().is_some() || self.shared.own.stop.load(Ordering::Relaxed)
    }

    /// The time at which the run must end.
    pub fn deadline(&self) -> Option<Instant> {
        self.deadline.as_ref().map(|(end, _)| *end)
    }

    /// The limit that the run went over.
    pub fn over(&self) -> Option<RunError> {
        self.shared.over.get().cloned()
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        platform::count_memories(None);
        if let Some((stop, thread)) = self.watch.take() {
            drop(stop);
            let _ = thread.join();
        }
        let Own { held, place, .. } = &self.shared.own;
        held[*place].store(0, Ordering::Relaxed);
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
        return;
    }
    isolate.low_memory_notification();
    if shared.held(&mut isolate) > memory {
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
