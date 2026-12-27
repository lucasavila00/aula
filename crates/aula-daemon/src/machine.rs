//! The cores and the memory of the computer.

use std::{io, thread};

use aula_runtime::Memory;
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

/// The memory that this process can have in bytes: that of the computer or of its container.
#[must_use]
pub fn most_memory() -> u64 {
    let mut system = System::new();
    system.refresh_memory();
    let computer = system.total_memory();
    system.cgroup_limits().map_or(computer, |container| container.total_memory.min(computer))
}

/// The memory of this process, for `Kept::new`. `limit` is the most of it now.
pub fn memory(limit: impl Fn() -> u64 + Send + Sync + 'static) -> Memory {
    let most = most_memory();
    Box::new(move || most.min(limit()))
}
