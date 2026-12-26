use std::fs::File;
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;
use std::{env, fs, thread};

use super::*;

/// Waits until `count` threads wait for a place.
fn until_waiting(gate: &Gate, count: usize) {
    while gate.0.state().waiting.len() < count {
        thread::yield_now();
    }
}

#[test]
fn the_run_with_the_fewest_places_is_next() {
    let gate = Gate::new(Limit::Process(2)).expect("it starts no thread");
    let first = gate.enter(1, || false).expect("a place");
    let second = gate.enter(1, || false).expect("a place");
    let (enters, entered) = channel();
    thread::scope(|scope| {
        for (waiting, run) in [1, 2].into_iter().enumerate() {
            let (gate, enters) = (&gate, enters.clone());
            scope.spawn(move || {
                let place = gate.enter(run, || false);
                enters.send(run).expect("the test reads");
                drop(place);
            });
            until_waiting(gate, waiting + 1);
        }
        assert!(entered.try_recv().is_err(), "there are two places");
        // The run 1 waits longer, and it has one place.
        drop(first);
        assert_eq!(entered.recv(), Ok(2));
        assert_eq!(entered.recv(), Ok(1));
    });
    drop(second);
    assert!(gate.0.state().taken.is_empty());
}

#[test]
fn a_run_that_ended_does_not_wait() {
    let gate = Gate::new(Limit::Process(1)).expect("it starts no thread");
    let _place = gate.enter(1, || false).expect("a place");
    let ended = AtomicBool::new(false);
    thread::scope(|scope| {
        let waits = scope.spawn(|| gate.enter(2, || ended.load(Ordering::Relaxed)).is_none());
        until_waiting(&gate, 1);
        ended.store(true, Ordering::Relaxed);
        gate.wake();
        assert!(waits.join().expect("no panic"));
    });
    assert!(gate.0.state().waiting.is_empty());
}

/// Waits until one process has the queue of the computer and another one is the next.
fn until_next(folder: &Path) {
    for name in ["step.queue", "step.next"] {
        let file = File::options().append(true).open(folder.join(name)).expect("it is there");
        while file.try_lock().is_ok() {
            file.unlock().expect("the lock goes");
            thread::yield_now();
        }
    }
}

/// The most time of a wait.
const SOON: Duration = Duration::from_secs(5);
/// The variables of `holder`: its folder, and how many places it asks for.
const FOLDER: &str = "AULA_TEST_FOLDER";
const REQUESTS: &str = "AULA_TEST_REQUESTS";

/// The gate of a process on a computer with two places, whose lock files are in `folder`.
fn of_computer(folder: &Path) -> Gate {
    let slots = Slots::open(folder, "step", 2).expect("the files open");
    Gate::new(Limit::Computer(slots)).expect("a thread")
}

/// The other process of the tests. It asks for its places at the same time, says `entered` for each one that it gets, and
/// gives one back for each line that it reads.
#[test]
#[ignore = "the other tests start it"]
fn holder() {
    let gate = of_computer(Path::new(&env::var_os(FOLDER).expect("a folder")));
    let requests: usize = env::var(REQUESTS).expect("a number").parse().expect("a number");
    let (gives, given) = channel::<()>();
    let given = Mutex::new(given);
    thread::scope(|scope| {
        for _ in 0..requests {
            scope.spawn(|| {
                let place = gate.enter(1, || false);
                println!("entered");
                // An error: the test is at its end.
                let _ = given.lock().expect("no panic").recv();
                drop(place);
            });
        }
        for line in io::stdin().lines() {
            line.expect("a line");
            gives.send(()).expect("the threads read");
        }
        drop(gives);
    });
}

/// Who got a place.
#[derive(Debug, PartialEq, Eq)]
enum Got {
    Holder,
    Test,
}

/// A folder of lock files, and a process that holds its two places.
struct Computer {
    folder: PathBuf,
    holder: Child,
    gets: Sender<Got>,
    got: Receiver<Got>,
}

impl Computer {
    /// The holder asks for `requests` places.
    fn start(test: &str, requests: usize) -> Self {
        let folder = env::temp_dir().join(format!("aula-gate-{test}-{}", process::id()));
        fs::create_dir_all(&folder).expect("a folder");
        let mut holder = Command::new(env::current_exe().expect("this program"))
            .args(["--exact", "gate::tests::holder", "--ignored", "--nocapture"])
            .env(FOLDER, &folder)
            .env(REQUESTS, requests.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("the holder starts");
        let lines = BufReader::new(holder.stdout.take().expect("a pipe")).lines();
        let (gets, got) = channel();
        let of_holder = gets.clone();
        thread::spawn(move || {
            // The name of the test is in front of the first one.
            for line in lines.map_while(Result::ok).filter(|line| line.ends_with("entered")) {
                drop(line);
                let _ = of_holder.send(Got::Holder);
            }
        });
        let computer = Self { folder, holder, gets, got };
        assert_eq!([computer.next(), computer.next()], [Got::Holder, Got::Holder]);
        computer
    }

    fn next(&self) -> Got {
        self.got.recv_timeout(SOON).expect("one gets a place")
    }

    /// The holder gives one place back.
    fn give(&mut self) {
        self.holder.stdin.as_mut().expect("a pipe").write_all(b"\n").expect("the holder reads");
    }
}

impl Drop for Computer {
    fn drop(&mut self) {
        // An error: it ended.
        let _ = self.holder.kill();
        let _ = self.holder.wait();
        let _ = fs::remove_dir_all(&self.folder);
    }
}

#[test]
fn two_processes_share_the_places() {
    for killed in [false, true] {
        let mut computer = Computer::start(if killed { "killed" } else { "given" }, 2);
        let gate = &of_computer(&computer.folder);
        let gets = computer.gets.clone();
        // The scope has the computer: a panic ends the holder, and the thread gets its place.
        thread::scope(move |scope| {
            scope.spawn(move || {
                let _place = gate.enter(1, || false).expect("a place");
                gets.send(Got::Test).expect("the test reads");
            });
            until_waiting(gate, 1);
            assert!(computer.got.try_recv().is_err(), "the holder has the two places");
            if killed {
                computer.holder.kill().expect("the holder ends");
            } else {
                computer.give();
            }
            assert_eq!(computer.next(), Got::Test);
        });
    }
}

/// The holder has four more pieces of work, and it asked first.
#[test]
fn the_processes_take_turns() {
    let mut computer = Computer::start("turns", 6);
    let gate = &of_computer(&computer.folder);
    let gets = computer.gets.clone();
    thread::scope(move |scope| {
        scope.spawn(move || {
            let _place = gate.enter(1, || false).expect("a place");
            gets.send(Got::Test).expect("the test reads");
        });
        until_next(&computer.folder);
        let mut of_holder = 0;
        loop {
            computer.give();
            if computer.next() == Got::Test {
                break;
            }
            of_holder += 1;
            assert!(of_holder < 3, "the holder does not give a turn");
        }
    });
}

/// The process with all places waits for one of its own.
#[test]
fn a_process_with_all_places_gets_its_own_again() {
    let mut computer = Computer::start("own", 3);
    computer.give();
    assert_eq!(computer.next(), Got::Holder);
}

#[test]
fn a_place_for_a_run_that_ended_goes_back() {
    let mut computer = Computer::start("ended", 3);
    let gate = of_computer(&computer.folder);
    let ended = AtomicBool::new(false);
    thread::scope(|scope| {
        let waits = scope.spawn(|| gate.enter(1, || ended.load(Ordering::Relaxed)).is_none());
        until_waiting(&gate, 1);
        ended.store(true, Ordering::Relaxed);
        gate.wake();
        assert!(waits.join().expect("no panic"));
    });
    computer.give();
    assert_eq!(computer.next(), Got::Holder);
}
