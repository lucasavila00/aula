//! The limits of a process, on real processes of the shell.

use std::process::{Child, Command, Stdio};
use std::sync::mpsc::channel;
use std::thread;
use std::time::{Duration, Instant};

use aula_daemon::{Limits, watch};

/// JavaScript has no part here: a shell takes 200 MB of text.
const TAKE: &str = "text=$(head -c 200000000 /dev/zero | tr '\\0' a)";
/// Longer than each test needs, and shorter than the 10 s of a wait.
const LONG: Duration = Duration::from_secs(8);

fn sh(script: &str) -> Child {
    Command::new("sh").args(["-c", script]).stdin(Stdio::null()).spawn().expect("sh starts")
}

/// The answer of `watch` for `script`, which ends before the script would.
fn over(script: &str, limits: Limits) -> Option<String> {
    let (_running, ended) = channel();
    let start = Instant::now();
    let over = watch(sh(script), limits, &ended).expect("the watch works");
    assert!(start.elapsed() < Duration::from_secs(10), "{script}: the child was not killed");
    over
}

#[test]
fn a_process_over_its_time_is_killed() {
    let limits = Limits { memory: u64::MAX, time: Duration::from_millis(300) };
    let error = "error: the run took more than its 0.005 minutes";
    assert_eq!(over("exec sleep 20", limits).as_deref(), Some(error));
}

#[test]
fn a_process_over_its_memory_is_killed() {
    let limits = Limits { memory: 100 << 20, time: LONG };
    let error = "error: the run used more than its 100 MB of memory";
    assert_eq!(over(&format!("{TAKE}; sleep 20"), limits).as_deref(), Some(error));
    // The memory of a process that the process started. That process ends as soon as it has the text, so the watch must see
    // it while it is new.
    assert_eq!(over(&format!("({TAKE}) & sleep 20"), limits).as_deref(), Some(error));
}

/// Another process of the person has much memory. The watch does not count it and does not end it.
#[test]
fn a_process_in_its_limits_goes_to_its_end() {
    let mut other = sh(&format!("{TAKE}; sleep 20"));
    let (running, ended) = channel();
    let limits = Limits { memory: 100 << 20, time: LONG };
    let child = sh("sleep 0.5");
    let watched = thread::spawn(move || watch(child, limits, &ended).expect("the watch works"));
    thread::sleep(Duration::from_secs(1));
    drop(running);
    assert_eq!(watched.join().expect("no panic"), None);
    assert_eq!(other.try_wait().expect("the other process is there"), None);
    other.kill().expect("the other process ends");
    other.wait().expect("the other process ends");
}
