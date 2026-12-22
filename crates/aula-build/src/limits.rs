//! The limits of a run. A thread looks at the clock and asks the isolate for its memory; V8 calls
//! `near_heap_limit` when the JavaScript heap is full. Each one ends the code of the isolate:
//! JavaScript cannot catch that end.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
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

/// What the thread and the callbacks of V8 share.
struct Shared {
    limits: Limits,
    memories: Memories,
    isolate: v8::IsolateHandle,
    /// The limit that the run went over.
    over: OnceLock<RunError>,
    /// A `look_at_memory` waits for the isolate.
    asked: AtomicBool,
}

impl Shared {
    /// The bytes that the isolate holds: its heap, its array buffers and its WebAssembly memories.
    fn held(&self, isolate: &mut v8::Isolate) -> usize {
        let heap = isolate.get_heap_statistics();
        heap.used_heap_size() + heap.external_memory() + self.memories.load(Ordering::Relaxed)
    }

    fn end(&self, error: RunError) {
        let _ = self.over.set(error);
        self.isolate.terminate_execution();
    }
}

/// Holds the run of one isolate to its limits. Drop it after the isolate: V8 has pointers to it.
pub struct Watch {
    shared: Arc<Shared>,
    /// The time and the error of the end of a run that has a time limit.
    deadline: Option<(Instant, RunError)>,
    watch: Option<(Sender<()>, JoinHandle<()>)>,
}

impl Watch {
    /// Starts to watch `isolate`.
    pub fn start(isolate: &mut v8::Isolate, limits: Limits) -> Self {
        let shared = Arc::new(Shared {
            limits,
            memories: Memories::default(),
            isolate: isolate.thread_safe_handle(),
            over: OnceLock::new(),
            asked: AtomicBool::new(false),
        });
        platform::count_memories(Some(Arc::clone(&shared.memories)));
        isolate.add_near_heap_limit_callback(near_heap_limit, pointer(&shared));
        let deadline = match limits {
            Limits::Machine { .. } => None,
            Limits::Run { time, .. } => Some((Instant::now() + time, RunError::Time(time))),
        };
        let (stop, stopped) = channel::<()>();
        let watched = Arc::clone(&shared);
        let end = deadline.clone();
        let thread = std::thread::spawn(move || {
            while stopped.recv_timeout(LOOK) == Err(RecvTimeoutError::Timeout) {
                // Again until the run is over: code that a callback calls after the first end runs.
                if let Some(over) = watched.over.get() {
                    watched.end(over.clone());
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

    /// Whether the run must end: it is over one of its limits.
    pub fn ended(&self) -> bool {
        if let Some((_, error)) = self.deadline.as_ref().filter(|(end, _)| Instant::now() >= *end) {
            let _ = self.shared.over.set(error.clone());
        }
        self.shared.over.get().is_some()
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
    let Limits::Run { memory, .. } = shared.limits else { return };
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
    let memory = match shared.limits {
        Limits::Machine { .. } => limit,
        Limits::Run { memory, .. } => memory,
    };
    shared.end(RunError::Memory(memory));
    limit + LAST_ROOM
}
