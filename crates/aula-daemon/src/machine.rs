//! The cores and the memory of the computer.

use std::{io, process, thread};

use aula_runtime::{Memory, MemoryNow};
use sysinfo::{CGroupLimits, System};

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

/// The memory that this process can have in bytes: that of the computer or of its container.
#[must_use]
pub fn most_memory() -> u64 {
    let (system, container) = memory_now();
    most(&system, container.as_ref())
}

fn most(system: &System, container: Option<&CGroupLimits>) -> u64 {
    let computer = system.total_memory();
    container.map_or(computer, |container| container.total_memory.min(computer))
}

/// The memory of this process, for `Kept::new`. `limit` is the most of it now: the gate counts it as all the memory.
pub fn memory(limit: impl Fn() -> u64 + Send + Sync + 'static) -> Memory {
    Box::new(move || {
        // With no answer of the system, the process counts only its estimates.
        let own = resident(&mut System::new(), process::id()).unwrap_or(0);
        let (system, container) = memory_now();
        let limit = limit();
        let mut free = system.available_memory().min(limit.saturating_sub(own));
        if let Some(container) = &container {
            // Its own number for the free memory counts the file cache as used.
            free = free.min(container.total_memory.saturating_sub(container.rss));
        }
        MemoryNow { all: most(&system, container.as_ref()).min(limit), free, own }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_process_with_a_limit_has_no_more_memory_than_it() {
        let now = memory(|| 1 << 30);
        let MemoryNow { all, free, own } = now();
        assert_eq!(all, 1 << 30);
        assert!(own > 0 && free + own <= all, "{free} {own}");
    }
}
