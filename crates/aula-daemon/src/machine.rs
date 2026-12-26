//! The cores and the memory of the computer.

use std::{io, thread};

use sysinfo::System;

/// The physical cores that this process can use: two threads of one core do not make the work faster.
///
/// # Errors
///
/// The system does not say how many threads the process can use.
pub fn cores() -> io::Result<u32> {
    let threads = thread::available_parallelism()?.get();
    let cores = System::physical_core_count().map_or(threads, |cores| cores.min(threads));
    Ok(u32::try_from(cores).unwrap_or(u32::MAX))
}

/// The memory of the computer now.
fn memory() -> System {
    let mut system = System::new();
    system.refresh_memory();
    system
}

/// The free memory in bytes.
#[must_use]
pub fn free_memory() -> u64 {
    memory().available_memory()
}

/// The memory that this process can have in bytes: that of its container, or of the computer.
#[must_use]
pub fn most_memory() -> u64 {
    let system = memory();
    let computer = system.total_memory();
    system.cgroup_limits().map_or(computer, |container| container.total_memory.min(computer))
}
