//! Allocation peak checks for the counting allocator (#616).
//!
//! This is a separate Cargo test target with `harness = false`, so it always runs as one
//! process with one thread: peak measurements are safe by construction. Put new peak asserts
//! here (call them from `main`), never in the parallel unit-test suite.

use aula_bench::alloc::{Counting, measure};

#[global_allocator]
static ALLOCATOR: Counting = Counting;

fn measure_counts_what_the_code_allocates() {
    let (v, used) = measure(|| vec![7u8; 4096]);
    assert_eq!(v.len(), 4096);
    assert!(used.count >= 1);
    assert!(used.bytes >= 4096);
    assert!(used.peak >= 4096);
}

fn main() {
    measure_counts_what_the_code_allocates();
    println!("test measure_counts_what_the_code_allocates ... ok");
}
