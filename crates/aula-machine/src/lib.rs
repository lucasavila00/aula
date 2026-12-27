//! The cores and the memory of the computer, or of the container of the process.
//!
//! It is a separate crate because two programs need them: the `aula` program (`crates/aula-daemon`), and the git + build server
//! of aula-cloud (`crates/aula-cloud-git-build`), which does not have the runtime of the commands.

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

/// `limit`, or the memory of the computer or of its container when that is less, in bytes. A process asks one time, at its
/// start.
#[must_use]
pub fn memory_within(limit: u64) -> u64 {
    limit.min(most_memory())
}

/// The memory that this process can have in bytes: that of the computer or of its container.
#[must_use]
pub fn most_memory() -> u64 {
    let mut system = System::new();
    system.refresh_memory();
    let computer = system.total_memory();
    system.cgroup_limits().map_or(computer, |container| container.total_memory.min(computer))
}
