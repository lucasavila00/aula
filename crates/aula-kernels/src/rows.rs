//! The split of the rows of an output between the threads of the program.
//!
//! Only the WebAssembly module with threads (the target `wasm32-wasip1-threads`) has them. In each other program, the
//! thread of the caller does all the rows, and this file is only a call. A row does not read another row, so the values are
//! the same.

/// The multiply-adds that a part must have: the start of a part on another thread takes about as long as 20,000 of them.
#[cfg(target_os = "wasi")]
const PART: usize = 100_000;

/// The parts for each thread: a thread that is late gets fewer of them.
#[cfg(target_os = "wasi")]
const PARTS: usize = 3;

#[cfg(target_os = "wasi")]
thread_local! {
    /// This thread does a part. The loops inside it do not split: each thread has a part already.
    static IN_PART: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Starts the threads of the program: `count`, with the one that calls.
#[cfg(target_os = "wasi")]
pub fn start_threads(count: usize) {
    rayon::ThreadPoolBuilder::new()
        .num_threads(count)
        .use_current_thread()
        .build_global()
        .expect("the program starts its threads one time");
}

/// Calls `work` for all rows of `y`, each of `width` values, in one call or in several at the same time. A call gets work
/// space of its own, the number of its first row, and its rows of `y`. The first row is a multiple of `step`, and a row
/// takes about `cost` multiply-adds. The work space is `own`, or `another()` for a call on another thread.
#[cfg_attr(not(target_os = "wasi"), expect(unused_variables))]
#[inline(always)]
pub fn each_rows<T: Send, S>(
    y: &mut [T],
    width: usize,
    step: usize,
    cost: usize,
    own: &mut S,
    another: impl Fn() -> S + Send + Sync,
    work: impl Fn(&mut S, usize, &mut [T]) + Send + Sync,
) {
    #[cfg(target_os = "wasi")]
    if !IN_PART.get() {
        use rayon::prelude::*;
        let rows = y.len() / width;
        let parts = (rows * cost / PART).min(PARTS * rayon::current_num_threads());
        if parts > 1 {
            let size = rows.div_ceil(parts).next_multiple_of(step);
            y.par_chunks_mut(size * width).enumerate().for_each_init(
                another,
                |space, (part, y)| {
                    IN_PART.set(true);
                    work(space, part * size, y);
                    IN_PART.set(false);
                },
            );
            return;
        }
    }
    work(own, 0, y);
}
