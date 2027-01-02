//! What ends the code of a run. A thread for each isolate looks at the time of its step and at `RunStop`; V8 calls
//! `near_heap_limit` when the JavaScript heap is full. Each one ends the code of all the isolates of the run: JavaScript
//! cannot catch that end.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::command::CommandName;
use crate::speech_server::Turns;
use crate::types::found::Found;
use crate::{Program, RunError, RunStop, lock, platform};

/// The time between two looks at an isolate.
pub const LOOK: Duration = Duration::from_millis(10);

/// The heap that V8 gets when it is at the limit, to go on until the code ends: more than its largest
/// array (1 GB). With no room for the allocation that it is in, V8 aborts the process.
const LAST_ROOM: usize = 4 << 30;

/// The most text that the code of a project writes with `console`, in bytes.
const PRINTED: usize = 16_000_000;

/// The limits of the code of one isolate, and what the isolates of a run share.
#[derive(Clone)]
pub struct Own {
    /// The number of the run in its process.
    pub run: u64,
    /// The memory of the computer (`Program::memory`).
    pub memory: u64,
    /// The most time of one step.
    step: Duration,
    /// Those of the sentences that the run asks of the speech server.
    pub turns: Arc<Turns>,
    /// The limit that the code went over.
    over: Arc<OnceLock<RunError>>,
    /// Another thread sets it to end the code of the isolate.
    pub stop: Arc<AtomicBool>,
    /// The bytes that the code of the project wrote with `console`.
    printed: Arc<AtomicUsize>,
    /// What the check of the types found.
    pub types: Arc<Found>,
    /// `Program::notice`.
    pub notice: Arc<OnceLock<String>>,
    /// The caller of the run uses it to end the code of all its isolates.
    run_stop: RunStop,
}

impl Own {
    /// Those of the code of a run of `program` with the command `name`, which starts now.
    pub fn new(program: &Program<'_>, name: CommandName) -> Self {
        Self {
            run: program.kept.new_run(),
            memory: program.memory,
            step: program.step,
            turns: Arc::new(Turns::new(program.speech_requests_at_once)),
            over: Arc::default(),
            stop: Arc::default(),
            printed: Arc::default(),
            types: Arc::new(Found::of(name)),
            notice: Arc::clone(&program.notice),
            run_stop: program.stop.clone(),
        }
    }

    /// Those of other isolates that do work of the run: a limit of one of them ends all.
    pub fn of_others(&self) -> Self {
        Self { stop: Arc::default(), ..self.clone() }
    }

    /// Whether the code must end: the run is over one of its limits, or another thread stops the code.
    pub fn ended(&self) -> bool {
        self.over.get().is_some() || self.stopped() || self.stop.load(Ordering::Relaxed)
    }

    /// Counts `bytes` more of `console`. `false`: it is over the limit, and the run ends.
    pub fn prints(&self, bytes: usize) -> bool {
        let fits = self.printed.fetch_add(bytes, Ordering::Relaxed) + bytes <= PRINTED;
        if !fits {
            let _ = self.over.set(RunError::Printed(PRINTED));
        }
        fits
    }

    /// Whether the caller of the run stopped it.
    pub fn stopped(&self) -> bool {
        self.run_stop.stopped()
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
        lock(&self.0)
    }

    /// A step starts.
    pub fn start(&self) {
        *self.used() = Some(Used { before: Duration::ZERO, since: Some(Instant::now()) });
    }

    /// The step ended.
    pub fn stop(&self) {
        *self.used() = None;
    }

    /// The step waits for native work, for a person or for another program: its code does nothing then.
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
    isolate: v8::IsolateHandle,
}

impl Shared {
    fn end(&self, error: RunError) {
        let _ = self.own.over.set(error);
        self.isolate.terminate_execution();
    }
}

/// Ends the code of one isolate. Drop it after the isolate: V8 has pointers to it.
pub struct Watch {
    /// The pointers of V8 are to it.
    _shared: Arc<Shared>,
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
        let shared =
            Arc::new(Shared { own: own.clone(), step, isolate: isolate.thread_safe_handle() });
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
                    watched.own.types.wake();
                    if !woken {
                        // The thread of the isolate can wait for work that does not come: it looks at `ended` again.
                        platform::post_call(address, |_| {});
                        woken = true;
                    }
                }
            }
        });
        Self { _shared: shared, watch: Some((stop, thread)) }
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        if let Some((stop, thread)) = self.watch.take() {
            drop(stop);
            let _ = thread.join();
        }
    }
}

fn pointer(shared: &Arc<Shared>) -> *mut c_void {
    Arc::as_ptr(shared).cast_mut().cast()
}

/// The JavaScript heap is full, also after garbage collections: ends the run, and gives V8 the room to
/// get there.
#[expect(unsafe_code, reason = "V8 gives the data as a raw pointer")]
unsafe extern "C" fn near_heap_limit(data: *mut c_void, limit: usize, _first: usize) -> usize {
    // SAFETY: `data` is the `Shared` of the `Watch` of this isolate, which lives longer than it.
    let shared = unsafe { &*data.cast::<Shared>() };
    shared.end(RunError::Memory(limit));
    limit + LAST_ROOM
}
