//! One bump allocator for a model's work space.
//!
//! [`Arena`] implements [`std::alloc::Allocator`] (stable in Rust 1.100). A model sizes the
//! block once, at load, with one system allocation. Every later buffer is a slice of that
//! block. A request that does not fit is an error. This allocator does not ask the system
//! for more memory.

#![allow(unsafe_code)]

use std::alloc::{AllocError, Allocator, Layout, System};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};

/// Every block this arena hands out is aligned to at most this.
const ALIGN: usize = 16;

struct Inner {
    ptr: NonNull<u8>,
    cap: usize,
    at: AtomicUsize,
}

// SAFETY: the block is owned by `Inner`. Each handed-out range is exclusive until the
// arena drops. The cursor is an atomic. The type is shared only through `Arena`.
unsafe impl Send for Inner {}
unsafe impl Sync for Inner {}

impl Drop for Inner {
    fn drop(&mut self) {
        if self.cap == 0 {
            return;
        }
        let layout = Layout::from_size_align(self.cap, ALIGN).expect("arena layout");
        // SAFETY: `ptr` came from `System::allocate` with this layout, and every user of a
        // sub-range has dropped (this is the last `Arena` clone).
        unsafe { System.deallocate(self.ptr, layout) };
    }
}

/// A block of memory sized once. A clone shares the block. The clone is a pointer.
#[derive(Clone)]
pub struct Arena {
    inner: Arc<Inner>,
}

impl Default for Arena {
    /// An empty block, shared by every default. `Vec::new_in` of this block does not allocate.
    /// The first call builds it. Later calls copy a pointer.
    fn default() -> Self {
        static EMPTY: OnceLock<Arena> = OnceLock::new();
        EMPTY.get_or_init(Arena::empty).clone()
    }
}

impl Arena {
    fn empty() -> Self {
        let layout = Layout::from_size_align(0, ALIGN).expect("empty layout");
        Self {
            inner: Arc::new(Inner { ptr: layout.dangling_ptr(), cap: 0, at: AtomicUsize::new(0) }),
        }
    }

    /// One block of `bytes`, aligned to 16. This is the only system allocation.
    /// Zero bytes holds nothing and does not allocate.
    pub fn with_bytes(bytes: usize) -> Self {
        // Build the empty default now, so a later empty `Vec` during inference does not.
        let _ = Self::default();
        if bytes == 0 {
            return Self::empty();
        }
        let layout = Layout::from_size_align(bytes, ALIGN).expect("arena size");
        let block =
            System.allocate(layout).unwrap_or_else(|_| std::alloc::handle_alloc_error(layout));
        Self { inner: Arc::new(Inner { ptr: block.cast(), cap: bytes, at: AtomicUsize::new(0) }) }
    }

    /// Bytes of the block.
    pub fn capacity(&self) -> usize {
        self.inner.cap
    }

    fn contains(&self, ptr: *mut u8) -> bool {
        if self.inner.cap == 0 {
            return false;
        }
        let start = self.inner.ptr.as_ptr() as usize;
        let at = ptr as usize;
        at >= start && at < start + self.inner.cap
    }

    fn exhausted(&self, layout: Layout) -> AllocError {
        let used = self.inner.at.load(Ordering::Relaxed);
        panic!(
            "the arena is too small for {} bytes (align {}): {} of {} bytes are already in use",
            layout.size(),
            layout.align(),
            used,
            self.inner.cap
        );
    }
}

// SAFETY: `allocate` returns a unique range inside the block, or panics.
// `deallocate` does not free a range early. The block is freed when the last clone drops.
// This allocator never calls the system allocator except for that one block.
unsafe impl Allocator for Arena {
    fn allocate(&self, layout: Layout) -> Result<NonNull<[u8]>, AllocError> {
        if layout.size() == 0 {
            return Ok(NonNull::slice_from_raw_parts(layout.dangling_ptr(), 0));
        }
        if layout.align() > ALIGN {
            return Err(self.exhausted(layout));
        }
        let inner = &self.inner;
        let mut at = inner.at.load(Ordering::Relaxed);
        loop {
            let align = layout.align();
            let Some(sum) = at.checked_add(align - 1) else {
                return Err(self.exhausted(layout));
            };
            let aligned = sum & !(align - 1);
            let Some(end) = aligned.checked_add(layout.size()) else {
                return Err(self.exhausted(layout));
            };
            if end > inner.cap {
                return Err(self.exhausted(layout));
            }
            match inner.at.compare_exchange_weak(at, end, Ordering::Relaxed, Ordering::Relaxed) {
                Ok(_) => {
                    // SAFETY: `aligned..end` is inside the live block. This call owns that range.
                    let ptr = unsafe { NonNull::new_unchecked(inner.ptr.as_ptr().add(aligned)) };
                    return Ok(NonNull::slice_from_raw_parts(ptr, layout.size()));
                }
                Err(now) => at = now,
            }
        }
    }

    unsafe fn deallocate(&self, ptr: NonNull<u8>, layout: Layout) {
        if layout.size() == 0 {
            return;
        }
        assert!(
            self.contains(ptr.as_ptr()),
            "the arena was asked to free memory it did not hand out"
        );
    }

    unsafe fn grow(
        &self,
        ptr: NonNull<u8>,
        old_layout: Layout,
        new_layout: Layout,
    ) -> Result<NonNull<[u8]>, AllocError> {
        if new_layout.size() <= old_layout.size() && new_layout.align() <= old_layout.align() {
            return Ok(NonNull::slice_from_raw_parts(ptr, new_layout.size()));
        }
        // The buffers are sized when the block is built. Growing one means the size was wrong.
        Err(self.exhausted(new_layout))
    }

    unsafe fn grow_zeroed(
        &self,
        ptr: NonNull<u8>,
        old_layout: Layout,
        new_layout: Layout,
    ) -> Result<NonNull<[u8]>, AllocError> {
        // SAFETY: same pointer and layouts as `grow`.
        unsafe { self.grow(ptr, old_layout, new_layout) }
    }

    unsafe fn shrink(
        &self,
        ptr: NonNull<u8>,
        _old_layout: Layout,
        new_layout: Layout,
    ) -> Result<NonNull<[u8]>, AllocError> {
        Ok(NonNull::slice_from_raw_parts(ptr, new_layout.size()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_past_the_block_is_an_error() {
        let arena = Arena::with_bytes(32);
        let mut fitted = Vec::<u8, _>::with_capacity_in(16, arena.clone());
        fitted.resize(16, 1);
        let too_big = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            Vec::<u8, _>::with_capacity_in(32, arena);
        }));
        assert!(too_big.is_err(), "a short arena must not take more heap memory");
    }
}
