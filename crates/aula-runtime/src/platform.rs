//! V8 in this process: its start, and the work that other threads give to the thread of an isolate (the end of an
//! asynchronous WebAssembly compilation, the result of a job, the answer of a server).

use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::{Condvar, Mutex, MutexGuard, Once, PoisonError};
use std::time::{Duration, Instant};

/// Work for the thread of an isolate.
pub enum Arrival {
    /// A task of V8.
    Task(v8::Task),
    /// A call of another thread.
    Call(Box<dyn FnOnce(&mut v8::PinScope<'_, '_>) + Send>),
}

/// The waiting work of each open isolate, by its address, with the time when it can run.
static ARRIVALS: Mutex<Option<HashMap<usize, Vec<(Instant, Arrival)>>>> = Mutex::new(None);
/// Work arrived.
static ARRIVED: Condvar = Condvar::new();

/// Starts V8, one time for the process.
pub fn start() {
    static START: Once = Once::new();
    START.call_once(|| {
        // Out-of-bounds accesses of WebAssembly are found by the pages of the memory, as in Node: the
        // code then has no check at each access.
        v8::V8::enable_web_assembly_trap_handler(true);
        // Unprotected: an isolate can run on a thread that is not a child of this one.
        let platform = v8::new_custom_platform(0, false, true, Tasks).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

fn arrivals() -> MutexGuard<'static, Option<HashMap<usize, Vec<(Instant, Arrival)>>>> {
    ARRIVALS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The work of `isolate` that can run now. With none, it waits for some until `until`, or with no end.
pub fn wait(isolate: usize, until: Option<Instant>) -> Vec<Arrival> {
    let mut all = arrivals();
    loop {
        let now = Instant::now();
        let mut next = until;
        if let Some(own) = all.as_mut().and_then(|all| all.get_mut(&isolate)) {
            let ready: Vec<Arrival> =
                own.extract_if(.., |(due, _)| *due <= now).map(|(_, work)| work).collect();
            if !ready.is_empty() {
                return ready;
            }
            next = own.iter().map(|(due, _)| *due).chain(next).min();
        }
        if until.is_some_and(|until| now >= until) {
            return Vec::new();
        }
        all = match next {
            Some(next) => {
                ARRIVED.wait_timeout(all, next - now).unwrap_or_else(PoisonError::into_inner).0
            }
            None => ARRIVED.wait(all).unwrap_or_else(PoisonError::into_inner),
        };
    }
}

/// From now on, `isolate` gets work.
pub fn open(isolate: usize) {
    arrivals().get_or_insert_default().insert(isolate, Vec::new());
}

/// Drops the work of `isolate`, which gets no more. Call it before the drop of the isolate: after it, an isolate of another
/// thread can have the address.
pub fn close(isolate: usize) {
    let gone = arrivals().as_mut().and_then(|all| all.remove(&isolate));
    drop(gone);
}

/// Gives `work` to the thread of `isolate`, which can do it from `due` on. An isolate that is not open gets none.
fn post(isolate: usize, work: Arrival, due: Instant) {
    let mut all = arrivals();
    if let Some(own) = all.as_mut().and_then(|all| all.get_mut(&isolate)) {
        own.push((due, work));
        ARRIVED.notify_all();
    } else {
        // The drop of the work can post other work.
        drop(all);
        drop(work);
    }
}

/// Calls `work` on the thread of `isolate`, with its context.
pub fn post_call(isolate: usize, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
    post(isolate, Arrival::Call(Box::new(work)), Instant::now());
}

struct Tasks;

impl Tasks {
    fn add(isolate: *mut c_void, task: v8::Task, delay: f64) {
        let due = Instant::now() + Duration::try_from_secs_f64(delay).unwrap_or_default();
        post(isolate as usize, Arrival::Task(task), due);
    }
}

impl v8::PlatformImpl for Tasks {
    fn post_task(&self, isolate: *mut c_void, task: v8::Task) {
        Self::add(isolate, task, 0.0);
    }
    fn post_non_nestable_task(&self, isolate: *mut c_void, task: v8::Task) {
        Self::add(isolate, task, 0.0);
    }
    fn post_delayed_task(&self, isolate: *mut c_void, task: v8::Task, delay: f64) {
        Self::add(isolate, task, delay);
    }
    fn post_non_nestable_delayed_task(&self, isolate: *mut c_void, task: v8::Task, delay: f64) {
        Self::add(isolate, task, delay);
    }
}
