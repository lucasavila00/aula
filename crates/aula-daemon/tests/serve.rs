//! The daemon and its clients, on a socket in a temporary folder. The commands are small JavaScript programs. No test
//! sleeps: each one waits for a message, or for the end of the daemon.

use std::io;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use std::{env, fs, process};

use aula_daemon::Daemon;
use aula_daemon_contract::{Answer, Output, Request, Run, Status, read, write};
use aula_runtime::Disk;

const LONG: Duration = Duration::from_secs(3600);

/// The first argument is the name of the function that runs.
const COMMANDS: &str = "
    const commands = {
        print: (args, host) => { host.stdout('out'); host.stderr('err'); return 3; },
        shows: (args, host) => { host.stdout([host.env.cwd, host.env.variables.NAME, host.stdin()].join()); return 0; },
        throws: () => { throw new Error('no'); },
        endless: (args, host) => { host.stdout('started'); for (;;); },
        waits: async (args, host) => { host.stdout('started'); await new Promise((done) => setTimeout(done, 3.6e6)); },
        floods: (args, host) => { for (;;) host.stdout('a'.repeat(1e5)); },
    };
    export const run = (args, host) => commands[args[0]](args, host);";

/// A daemon that runs.
struct Served {
    folder: PathBuf,
    left: Arc<AtomicBool>,
    thread: JoinHandle<io::Result<()>>,
}

impl Served {
    fn start(test: &str, idle: Duration) -> Self {
        let folder = env::temp_dir().join(format!("aula-daemon-{test}-{}", process::id()));
        fs::create_dir_all(&folder).expect("a folder");
        let listener = UnixListener::bind(folder.join("s")).expect("a socket");
        let daemon = Daemon {
            modules: [("main.js".to_owned(), COMMANDS.to_owned().into())].into(),
            entry: "main.js",
            files: Arc::new(Disk),
            tsc: PathBuf::from("/nonexistent/tsc"),
            cores: 2,
            idle,
        };
        let left = Arc::new(AtomicBool::new(false));
        let leaves = Arc::clone(&left);
        let leave = move || {
            leaves.store(true, Ordering::Relaxed);
            Ok(())
        };
        let thread = thread::spawn(move || daemon.serve(listener, leave, io::sink()));
        Self { folder, left, thread }
    }

    fn ask(&self, request: &Request) -> UnixStream {
        let mut client = UnixStream::connect(self.folder.join("s")).expect("a connection");
        write(&mut client, request).expect("the request goes");
        client
    }

    fn run(&self, command: &str) -> UnixStream {
        self.ask(&Request::Run(Run {
            args: vec![command.to_owned()],
            cwd: "/work".to_owned(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            terminal: false,
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
            stdin: Some("in".to_owned()),
        }))
    }

    /// Waits for the end of the daemon.
    fn ends(self) {
        self.thread.join().expect("no panic").expect("the daemon ends");
        assert!(self.left.load(Ordering::Relaxed));
        remove(&self.folder);
    }
}

fn remove(folder: &Path) {
    fs::remove_dir_all(folder).expect("the folder goes");
}

fn next(client: &mut UnixStream) -> Option<Answer> {
    read(client).expect("a message")
}

fn out(to: Output, text: &str) -> Option<Answer> {
    Some(Answer::Output { to, text: text.to_owned() })
}

fn started() -> Option<Answer> {
    out(Output::Stdout, "started")
}

#[test]
fn a_command_gives_its_output_and_its_exit_code() {
    let daemon = Served::start("output", LONG);
    let mut client = daemon.run("print");
    assert_eq!(next(&mut client), out(Output::Stdout, "out"));
    assert_eq!(next(&mut client), out(Output::Stderr, "err"));
    assert_eq!(next(&mut client), Some(Answer::End { code: 3 }));
    assert_eq!(next(&mut client), None);
    let mut client = daemon.run("shows");
    assert_eq!(next(&mut client), out(Output::Stdout, "/work,é,in"));
    assert_eq!(next(&mut client), Some(Answer::End { code: 0 }));
    assert_eq!(next(&mut daemon.ask(&Request::Stop)), Some(Answer::Stopped));
    daemon.ends();
}

#[test]
fn a_command_that_throws_does_not_end_the_others() {
    let daemon = Served::start("throws", LONG);
    let mut waits = daemon.run("waits");
    assert_eq!(next(&mut waits), started());
    let mut throws = daemon.run("throws");
    let Some(Answer::Output { to: Output::Stderr, text }) = next(&mut throws) else {
        panic!("no error");
    };
    assert!(text.starts_with("Error: no\n"), "{text}");
    assert_eq!(next(&mut throws), Some(Answer::End { code: 1 }));
    let Some(Answer::Status(Status { running, .. })) = next(&mut daemon.ask(&Request::Status))
    else {
        panic!("no status");
    };
    assert_eq!(running.iter().map(|one| &*one.args[0]).collect::<Vec<_>>(), ["waits"]);
    assert_eq!(next(&mut daemon.ask(&Request::Stop)), Some(Answer::Stopped));
    daemon.ends();
}

/// With no time to wait for the next command, the daemon ends when its command ends. The commands of this test end only
/// when the daemon stops them.
#[test]
fn a_client_that_goes_away_stops_its_command() {
    for command in ["endless", "waits", "floods"] {
        let daemon = Served::start(command, Duration::from_secs(1));
        let mut client = daemon.run(command);
        assert!(next(&mut client).is_some());
        drop(client);
        daemon.ends();
    }
}

#[test]
fn it_ends_when_no_command_runs() {
    Served::start("idle", Duration::ZERO).ends();
}

/// Each command gets the end of its connection, and no exit code. One of them writes to a client that does not read.
#[test]
fn a_stop_ends_the_commands() {
    let daemon = Served::start("stop", LONG);
    let mut clients = ["endless", "waits", "floods"].map(|command| daemon.run(command));
    for client in &mut clients {
        assert!(next(client).is_some());
    }
    assert_eq!(next(&mut daemon.ask(&Request::Stop)), Some(Answer::Stopped));
    let [endless, waits, _] = &mut clients;
    assert_eq!(next(endless), None);
    assert_eq!(next(waits), None);
    daemon.ends();
}
