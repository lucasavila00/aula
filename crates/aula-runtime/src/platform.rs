//! V8 in this process: its start, the work that other threads give to the thread of an isolate (the end
//! of an asynchronous WebAssembly compilation, the result of a job, the answer of a server), and the size of the WebAssembly memories, which is in no
//! statistic of V8.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard, Once, PoisonError};
use std::time::{Duration, Instant};

/// Work for the thread of an isolate.
pub enum Arrival {
    /// A task of V8.
    Task(v8::Task),
    /// A call of another thread.
    Call(Box<dyn FnOnce(&mut v8::PinScope<'_, '_>) + Send>),
}

/// The waiting work of each isolate, by its address, with the time when it can run.
static ARRIVALS: Mutex<Option<HashMap<usize, Vec<(Instant, Arrival)>>>> = Mutex::new(None);
/// Work arrived.
static ARRIVED: Condvar = Condvar::new();

/// The bytes of the WebAssembly memories of one isolate.
pub type Memories = Arc<AtomicUsize>;

/// The memories that V8 reserved, by their address: the count of their isolate, and their bytes now.
static RESERVED: Mutex<Option<HashMap<usize, (Memories, usize)>>> = Mutex::new(None);

thread_local! {
    /// The count of the isolate that runs on this thread.
    static COUNT: RefCell<Option<Memories>> = const { RefCell::new(None) };
}

/// Counts the memories that this thread makes from now on in `count`; with `None`, in no count.
pub fn count_memories(count: Option<Memories>) {
    COUNT.set(count);
}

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

fn reserved() -> MutexGuard<'static, Option<HashMap<usize, (Memories, usize)>>> {
    RESERVED.lock().unwrap_or_else(PoisonError::into_inner)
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

/// Drops the work of an isolate that is gone.
pub fn forget(isolate: usize) {
    let gone = arrivals().as_mut().and_then(|all| all.remove(&isolate));
    drop(gone);
}

/// Gives `work` to the thread of `isolate`, which can do it from `due` on.
fn post(isolate: usize, work: Arrival, due: Instant) {
    arrivals().get_or_insert_default().entry(isolate).or_default().push((due, work));
    ARRIVED.notify_all();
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
    // V8 reserves the address space of a WebAssembly memory with no access, on the thread of its
    // isolate. Then it gives access to the bytes that the memory has, from its start, and again when
    // the memory grows. A resizable `ArrayBuffer` does the same: it counts here and in the heap
    // statistics of V8. V8 permits no panic in these functions.
    fn wrap_page_allocator(&self) -> bool {
        true
    }
    fn on_pages_allocated(&self, at: *mut c_void, _: usize, permissions: v8::PagePermission) {
        if at.is_null() || permissions != v8::PagePermission::NoAccess {
            return;
        }
        let count = COUNT.try_with(|count| count.try_borrow().ok().and_then(|count| count.clone()));
        if let Ok(Some(count)) = count {
            reserved().get_or_insert_default().insert(at as usize, (count, 0));
        }
    }
    fn on_set_permissions(
        &self,
        at: *mut c_void,
        length: usize,
        permissions: v8::PagePermission,
    ) -> bool {
        if permissions == v8::PagePermission::ReadWrite
            && let Some((count, bytes)) =
                reserved().as_mut().and_then(|all| all.get_mut(&(at as usize)))
        {
            count.fetch_add(length.saturating_sub(*bytes), Ordering::Relaxed);
            *bytes = length.max(*bytes);
        }
        true
    }
    fn on_free_pages(&self, at: *mut c_void, _: usize) {
        if let Some((count, bytes)) = reserved().as_mut().and_then(|all| all.remove(&(at as usize)))
        {
            count.fetch_sub(bytes, Ordering::Relaxed);
        }
    }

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
