//! The limits of a process that runs code that the person does not trust. The process that started it looks from outside:
//! so the limits hold in each case, also when the code runs in a function of V8 or when a native thread hangs.

#[cfg(target_os = "linux")]
use std::fs;
use std::io;
#[cfg(target_os = "linux")]
use std::path::Path;
use std::process::Child;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use aula_contract::MaxMemoryGigabytes;
use aula_diagnostic::duration_text;
#[cfg(target_os = "macos")]
use nix::libc;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

/// The most that a process can use.
#[derive(Clone, Copy, Debug)]
pub struct ProcessLimits {
    /// The most resident memory in GB (1024³ bytes), as the setting has it: of the process, and of the processes that it started.
    pub gigabytes: f64,
    /// The most time, if there is one.
    pub time: Option<Duration>,
    /// The time between two looks. A run can be over a limit for this time before it is ended, and a program that lives for
    /// less than this can be missed.
    pub look: Duration,
}

impl ProcessLimits {
    /// Those of `--isolation sandbox` and of `aula export-cloud`, with the most memory `most` and no most time.
    #[must_use]
    pub fn new(most: MaxMemoryGigabytes) -> Self {
        Self { gigabytes: most.into(), time: None, look: Duration::from_secs(5) }
    }
}

/// Waits for the end of `child`, which started now. It kills the child when it goes over one of `limits`: the error for the
/// person. After `ended` is closed, it only waits.
///
/// It looks at the child and at the processes whose parent is the child. The process group can have other programs of the
/// person, for example in `aula build … | tee log`.
///
/// # Errors
///
/// The system does not give the memory of the child: the child is then killed too, because nothing limits it. Or the
/// system does not kill the child, or does not give its end.
pub fn watch(
    mut child: Child,
    limits: ProcessLimits,
    ended: &Receiver<()>,
) -> io::Result<Option<String>> {
    let over = until_over(child.id(), limits, ended);
    if !matches!(over, Ok(None)) {
        child.kill()?;
    }
    child.wait()?;
    over
}

/// Looks at `process` until it goes over one of `limits`: the error for the person. `None`: `ended` is closed.
///
/// # Errors
///
/// The system does not give the memory of the process.
pub fn until_over(
    process: u32,
    limits: ProcessLimits,
    ended: &Receiver<()>,
) -> io::Result<Option<String>> {
    let start = Instant::now();
    let mut look = Instant::now() + limits.look;
    let mut system = System::new();
    let memory = (limits.gigabytes * f64::from(1 << 30)) as u64;
    loop {
        let end = ended.recv_timeout(look.saturating_duration_since(Instant::now()));
        if end != Err(RecvTimeoutError::Timeout) {
            return Ok(None);
        }
        look = Instant::now() + limits.look;
        if let Some(most) = limits.time
            && start.elapsed() > most
        {
            let most = duration_text(most.as_secs_f64(), 1);
            return Ok(Some(format!("error: the run took more than its {most}")));
        }
        if resident(&mut system, process)? > memory {
            let gigabytes = limits.gigabytes;
            return Ok(Some(format!(
                "error: the run used more than its {gigabytes} GB of memory. The setting limits.maxMemoryGigabytes has this limit"
            )));
        }
    }
}

/// The resident memory of the process `parent` and of its children together, in bytes.
pub fn resident(system: &mut System, parent: u32) -> io::Result<u64> {
    let mut run = children(parent)?;
    run.push(parent);
    let run: Vec<Pid> = run.into_iter().map(Pid::from_u32).collect();
    let memory = ProcessRefreshKind::nothing().with_memory().without_tasks();
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&run), true, memory);
    let run = run.iter().filter_map(|process| system.process(*process));
    Ok(run.map(sysinfo::Process::memory).sum())
}

/// The processes whose parent is `parent` now. It asks only for these: a search in all processes of the computer costs
/// more for each look. A kernel without `CONFIG_PROC_CHILDREN` has no file `children`, and only there it searches in all.
#[cfg(target_os = "linux")]
fn children(parent: u32) -> io::Result<Vec<u32>> {
    // The files of `parent` cannot tell this: they are also not there when it ended. This thread is always there.
    if !Path::new("/proc/thread-self/children").exists() {
        return by_parent(parent);
    }
    let first = parent.to_string();
    let mut children = Vec::new();
    for thread in fs::read_dir(format!("/proc/{parent}/task"))? {
        let thread = thread?;
        let ids = fs::read_to_string(thread.path().join("children"));
        // Another thread can end after the list. The first one is there until the end of the process is read.
        if ids.is_err() && *thread.file_name() != *first {
            continue;
        }
        children.extend(ids?.split_whitespace().filter_map(|id| id.parse::<u32>().ok()));
    }
    Ok(children)
}

/// The processes whose parent is `parent` now, from the parent that each process of the computer names.
#[cfg(target_os = "linux")]
fn by_parent(parent: u32) -> io::Result<Vec<u32>> {
    let mut children = Vec::new();
    for entry in fs::read_dir("/proc")? {
        let name = entry?.file_name();
        let Some(id) = name.to_str().and_then(|name| name.parse::<u32>().ok()) else { continue };
        // A process can end after the list.
        let Ok(stat) = fs::read(format!("/proc/{id}/stat")) else { continue };
        // `<id> (<name>) <state> <parent> …`: the name can have spaces, `)` and bytes that are not UTF-8.
        let stat = String::from_utf8_lossy(&stat);
        let of = stat.rsplit(')').next().and_then(|rest| rest.split_whitespace().nth(1));
        if of.and_then(|of| of.parse().ok()) == Some(parent) {
            children.push(id);
        }
    }
    Ok(children)
}

#[cfg(target_os = "macos")]
#[expect(unsafe_code, reason = "a function of the system that has no safe form")]
fn children(parent: u32) -> io::Result<Vec<u32>> {
    /// The daemon starts `tsc`, and no other program in the sandbox.
    const MOST: usize = 1024;
    let mut ids = [0_i32; MOST];
    let parent = parent.try_into().map_err(io::Error::other)?;
    let bytes = size_of_val(&ids).try_into().map_err(io::Error::other)?;
    // SAFETY: the system writes at most `bytes` bytes, the size of `ids`.
    let count = unsafe { libc::proc_listchildpids(parent, ids.as_mut_ptr().cast(), bytes) };
    if count < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(ids.into_iter().filter_map(|id| u32::try_from(id).ok()).filter(|id| *id > 0).collect())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use std::process::{Command, id};

    use super::*;

    /// The kernel of CI has the file `children`, so the tests of `watch` do not come here.
    #[test]
    fn a_search_in_all_processes_finds_the_children() {
        let mut child = Command::new("sleep").arg("5").spawn().expect("sleep starts");
        let found = by_parent(id()).expect("the search works");
        assert!(found.contains(&child.id()) && !found.contains(&id()), "{found:?}");
        child.kill().expect("the child ends");
        child.wait().expect("the child ends");
        assert!(!by_parent(id()).expect("the search works").contains(&child.id()));
    }
}
