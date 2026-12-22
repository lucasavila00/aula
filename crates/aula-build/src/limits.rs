//! The two limits of a run. A thread looks at the clock and asks the isolate for its memory; V8 calls
//! `near_heap_limit` when the JavaScript heap is full. Each one ends the code of the isolate:
//! JavaScript cannot catch that end.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::BuildError;
use crate::platform::{self, Memories};

/// The time between two looks at the memory.
const LOOK: Duration = Duration::from_millis(10);

/// The heap that V8 gets when it is at the limit, to go on until the code ends: more than its largest
/// array (1 GB). With no room for the allocation that it is in, V8 aborts the process.
const LAST_ROOM: usize = 4 << 30;

/// What the thread and the callbacks of V8 share.
struct Shared {
    memory: usize,
    memories: Memories,
    isolate: v8::IsolateHandle,
    /// The limit that the run went over.
    over: OnceLock<BuildError>,
    /// A `look_at_memory` waits for the isolate.
    asked: AtomicBool,
}

impl Shared {
    /// The bytes that the isolate holds: its heap, its array buffers and its WebAssembly memories.
    fn held(&self, isolate: &mut v8::Isolate) -> usize {
        let heap = isolate.get_heap_statistics();
        heap.used_heap_size() + heap.external_memory() + self.memories.load(Ordering::Relaxed)
    }

    fn end(&self, error: BuildError) {
        let _ = self.over.set(error);
        self.isolate.terminate_execution();
    }
}

/// The limits of the run of one isolate. Drop it after the isolate: V8 has pointers to it.
pub struct Limits {
    shared: Arc<Shared>,
    pub deadline: Instant,
    time: Duration,
    watch: Option<(Sender<()>, JoinHandle<()>)>,
}

impl Limits {
    /// Starts to watch `isolate`.
    pub fn watch(isolate: &mut v8::Isolate, memory: usize, time: Duration) -> Self {
        let shared = Arc::new(Shared {
            memory,
            memories: Memories::default(),
            isolate: isolate.thread_safe_handle(),
            over: OnceLock::new(),
            asked: AtomicBool::new(false),
        });
        platform::count_memories(Some(Arc::clone(&shared.memories)));
        isolate.add_near_heap_limit_callback(near_heap_limit, pointer(&shared));
        let deadline = Instant::now() + time;
        let (stop, stopped) = channel::<()>();
        let watched = Arc::clone(&shared);
        let thread = std::thread::spawn(move || {
            while stopped.recv_timeout(LOOK) == Err(RecvTimeoutError::Timeout) {
                // Again until the run is over: code that a callback calls after the first end runs.
                if watched.over.get().is_some() || Instant::now() >= deadline {
                    watched.end(BuildError::Time(time));
                } else if !watched.asked.swap(true, Ordering::AcqRel) {
                    watched.isolate.request_interrupt(look_at_memory, pointer(&watched));
                }
            }
        });
        Self { shared, deadline, time, watch: Some((stop, thread)) }
    }

    /// Whether the run must end: it is over one of its limits.
    pub fn ended(&self) -> bool {
        if Instant::now() >= self.deadline {
            let _ = self.shared.over.set(BuildError::Time(self.time));
        }
        self.shared.over.get().is_some()
    }

    /// The limit that the run went over.
    pub fn over(&self) -> Option<BuildError> {
        self.shared.over.get().cloned()
    }
}

impl Drop for Limits {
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
    // SAFETY: `data` is the `Shared` of the `Limits` of this isolate, which lives longer than it.
    let shared = unsafe { &*data.cast::<Shared>() };
    // SAFETY: V8 calls this on the thread of the isolate, which is alive and entered.
    let mut isolate = unsafe { v8::Isolate::from_raw_isolate_ptr(isolate) };
    shared.asked.store(false, Ordering::Release);
    if shared.held(&mut isolate) <= shared.memory {
        return;
    }
    isolate.low_memory_notification();
    if shared.held(&mut isolate) > shared.memory {
        shared.end(BuildError::Memory(shared.memory));
    }
}

/// The JavaScript heap is full, also after garbage collections: ends the run, and gives V8 the room to
/// get there.
#[expect(unsafe_code, reason = "V8 gives the data as a raw pointer")]
unsafe extern "C" fn near_heap_limit(data: *mut c_void, limit: usize, _first: usize) -> usize {
    // SAFETY: as in `look_at_memory`.
    let shared = unsafe { &*data.cast::<Shared>() };
    shared.end(BuildError::Memory(shared.memory));
    limit + LAST_ROOM
}
