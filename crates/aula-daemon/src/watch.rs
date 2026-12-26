//! The limits of a process that runs code that the person does not trust. The process that started it looks from outside:
//! so the limits hold in each case, also when the code runs in a function of V8 or when a native thread hangs.

use std::io;
use std::process::Child;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

/// The time between two looks.
const LOOK: Duration = Duration::from_millis(50);

/// The most that a process can use.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The most resident memory in bytes: of the process, and of the processes that it started.
    pub memory: u64,
    /// The most time.
    pub time: Duration,
}

/// Those of `--isolation sandbox`.
pub const SANDBOX: Limits = Limits { memory: 4 << 30, time: Duration::from_secs(15 * 60) };

/// Waits for the end of `child`, which started now. It kills the child when it goes over one of `limits`: the error for the
/// person. After `ended` has a message or is closed, it only waits.
///
/// It looks at the child and at the processes whose parent is the child. The process group can have other programs of the
/// person, for example in `aula build … | tee log`.
///
/// # Errors
///
/// The system does not kill the child, or does not give its end.
pub fn watch(mut child: Child, limits: Limits, ended: &Receiver<()>) -> io::Result<Option<String>> {
    let start = Instant::now();
    let mut system = System::new();
    let over = loop {
        if ended.recv_timeout(LOOK) != Err(RecvTimeoutError::Timeout) {
            break None;
        }
        if start.elapsed() > limits.time {
            let minutes = limits.time.as_secs_f64() / 60.0;
            break Some(format!("error: the run took more than its {minutes} minutes"));
        }
        if resident(&mut system, Pid::from_u32(child.id())) > limits.memory {
            let megabytes = limits.memory >> 20;
            break Some(format!("error: the run used more than its {megabytes} MB of memory"));
        }
    };
    if over.is_some() {
        child.kill()?;
    }
    child.wait()?;
    Ok(over)
}

/// The resident memory of `process` and of its children together, in bytes.
fn resident(system: &mut System, process: Pid) -> u64 {
    let memory = ProcessRefreshKind::nothing().with_memory().without_tasks();
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, memory);
    let of_the_run = system
        .processes()
        .values()
        .filter(|one| one.pid() == process || one.parent() == Some(process));
    of_the_run.map(sysinfo::Process::memory).sum()
}
