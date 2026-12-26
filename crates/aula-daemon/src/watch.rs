//! The limits of a process that runs code that the person does not trust. The process that started it looks from outside:
//! so the limits hold in each case, also when the code runs in a function of V8 or when a native thread hangs.

use std::io;
use std::process::Child;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

/// The time between two looks at the time and the memory.
const LOOK: Duration = Duration::from_millis(50);
/// The time between two searches for the processes that the child started. A search reads each process of the computer, so
/// it costs much more than a look.
const SEARCH: Duration = Duration::from_secs(2);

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
    let mut run = Processes::new(Pid::from_u32(child.id()));
    let over = loop {
        if ended.recv_timeout(LOOK) != Err(RecvTimeoutError::Timeout) {
            break None;
        }
        if start.elapsed() > limits.time {
            let minutes = limits.time.as_secs_f64() / 60.0;
            break Some(format!("error: the run took more than its {minutes} minutes"));
        }
        if run.resident() > limits.memory {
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

/// A process and the processes that it started.
struct Processes {
    system: System,
    parent: Pid,
    /// The parent, and its children at the last search.
    known: Vec<Pid>,
    searched: Instant,
}

impl Processes {
    fn new(parent: Pid) -> Self {
        Self { system: System::new(), parent, known: vec![parent], searched: Instant::now() }
    }

    /// Their resident memory together, in bytes. A child that is younger than `SEARCH` can be absent.
    fn resident(&mut self) -> u64 {
        if self.searched.elapsed() > SEARCH {
            self.search();
        }
        let memory = ProcessRefreshKind::nothing().with_memory().without_tasks();
        self.system.refresh_processes_specifics(ProcessesToUpdate::Some(&self.known), true, memory);
        let known = self.known.iter().filter_map(|process| self.system.process(*process));
        known.map(sysinfo::Process::memory).sum()
    }

    fn search(&mut self) {
        let parents = ProcessRefreshKind::nothing().without_tasks();
        self.system.refresh_processes_specifics(ProcessesToUpdate::All, true, parents);
        let all = self.system.processes().values();
        let children =
            all.filter(|one| one.parent() == Some(self.parent)).map(sysinfo::Process::pid);
        self.known = [self.parent].into_iter().chain(children).collect();
        self.searched = Instant::now();
    }
}
