//! The cores and the memory of the computer.

use std::{io, process, thread};

use aula_runtime::{Memory, MemoryNow};
use sysinfo::{CGroupLimits, System};

use crate::SANDBOX;
use crate::watch::resident;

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

/// The memory of the computer now, and of the container of this process.
fn memory_now() -> (System, Option<CGroupLimits>) {
    let mut system = System::new();
    system.refresh_memory();
    let container = system.cgroup_limits();
    (system, container)
}

/// The memory that this process can have in bytes: that of the computer, of its container, or of the `sandbox`.
#[must_use]
pub fn most_memory(sandbox: bool) -> u64 {
    let (system, container) = memory_now();
    let computer = system.total_memory();
    let most = container.map_or(computer, |container| container.total_memory.min(computer));
    if sandbox { most.min(SANDBOX.memory) } else { most }
}

/// The memory of this process, for `Kept::new`.
#[must_use]
pub fn memory(sandbox: bool) -> Memory {
    let now = move || {
        // With no answer of the system, the process counts only its estimates.
        let own = resident(&mut System::new(), process::id()).unwrap_or(0);
        let (system, container) = memory_now();
        let mut free = system.available_memory();
        if let Some(container) = container {
            // Its own number for the free memory counts the file cache as used.
            free = free.min(container.total_memory.saturating_sub(container.rss));
        }
        if sandbox {
            free = free.min(SANDBOX.memory.saturating_sub(own));
        }
        MemoryNow { free, own }
    };
    Memory { all: most_memory(sandbox), now: Box::new(now) }
}
