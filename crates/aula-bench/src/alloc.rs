//! A global allocator that counts the allocations of the benchmark.

// The counter wraps the system allocator: the only unsafe code of the workspace.
#![allow(unsafe_code)]

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

static COUNT: AtomicUsize = AtomicUsize::new(0);
static BYTES: AtomicUsize = AtomicUsize::new(0);
static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

/// The system allocator, with a count of its calls and of the bytes it gave.
pub struct Counting;

fn grow(by: usize) {
    BYTES.fetch_add(by, Relaxed);
    let live = LIVE.fetch_add(by, Relaxed) + by;
    PEAK.fetch_max(live, Relaxed);
}

// SAFETY: every call goes to `System` with the same arguments; the counters only observe.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        COUNT.fetch_add(1, Relaxed);
        grow(layout.size());
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        COUNT.fetch_add(1, Relaxed);
        grow(layout.size());
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size(), Relaxed);
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        COUNT.fetch_add(1, Relaxed);
        if new_size >= layout.size() {
            grow(new_size - layout.size());
        } else {
            LIVE.fetch_sub(layout.size() - new_size, Relaxed);
        }
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

/// What a measured piece of code allocated.
#[derive(Clone, Copy, Debug, Default)]
pub struct Allocations {
    /// Calls to the allocator (`alloc` and `realloc`).
    pub count: usize,
    /// Bytes asked for, and never given back counted twice: a growing `realloc` counts its growth.
    pub bytes: usize,
    /// The most bytes live above the start of the piece.
    pub peak: usize,
}

/// Runs `f` and counts its allocations.
pub fn measure<T>(f: impl FnOnce() -> T) -> (T, Allocations) {
    let (count, bytes, live) = (COUNT.load(Relaxed), BYTES.load(Relaxed), LIVE.load(Relaxed));
    PEAK.store(live, Relaxed);
    let out = f();
    let used = Allocations {
        count: COUNT.load(Relaxed) - count,
        bytes: BYTES.load(Relaxed) - bytes,
        peak: PEAK.load(Relaxed).saturating_sub(live),
    };
    (out, used)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measure_counts_what_the_code_allocates() {
        // Other tests allocate at the same time, so the counts are lower bounds.
        let (v, used) = measure(|| vec![7u8; 4096]);
        assert_eq!(v.len(), 4096);
        assert!(used.count >= 1);
        assert!(used.bytes >= 4096);
        assert!(used.peak >= 4096);
    }
}
