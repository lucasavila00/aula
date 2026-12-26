//! The daemon and its clients, on a socket in a temporary folder. The commands are small JavaScript programs. No test
//! sleeps: each one waits for a message, for a line of the log or for the end of the daemon.

use std::io::{self, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use std::{env, fs, process};

use aula_command::{Command, CommandName};
use aula_daemon::{Commands, Daemon};
use aula_daemon_contract::{Answer, Place, Request, Run, Status, Stream, read, write};
use rustix::fs::Mode;
use rustix::process::umask;

const LONG: Duration = Duration::from_secs(3600);
/// The most time of a wait for a line of the log or for a message.
const SOON: Duration = Duration::from_secs(5);

/// The first argument is the name of the function that runs.
const COMMANDS: &str = "
    const commands = {
        print: (args, host) => { host.stdout('out'); host.stderr('err'); return 3; },
        shows: (args, host) => { host.stdout([host.env.cwd, host.env.temp, host.stdin()].join()); return 0; },
        writes: (args, host) => { host.fs.writeFile(args[1], new Uint8Array(1)); host.fs.mkdir(args[1] + '-folder'); return 0; },
        throws: () => { throw new Error('no'); },
        endless: (args, host) => { host.stdout('started'); for (;;); },
        waits: async (args, host) => { host.stdout('started'); await new Promise((done) => setTimeout(done, 3.6e6)); },
        floods: (args, host) => { for (;;) host.stdout('a'.repeat(1e5)); },
    };
    export const run = ({ positional }, host) => commands[positional[0]](positional, host);";

/// Sends each line of the log to the test.
struct Lines(Sender<String>);

impl Write for Lines {
    fn write(&mut self, line: &[u8]) -> io::Result<usize> {
        // The test can be at its end.
        let _ = self.0.send(String::from_utf8_lossy(line).trim_end().to_owned());
        Ok(line.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// A daemon that runs.
struct Served {
    folder: PathBuf,
    log: Receiver<String>,
    thread: JoinHandle<io::Result<()>>,
    /// The next commands panic.
    panics: Arc<AtomicBool>,
}

impl Served {
    fn start(test: &str, idle: Duration) -> Self {
        // As the process of the daemon.
        umask(Mode::empty());
        let folder = env::temp_dir().join(format!("aula-daemon-{test}-{}", process::id()));
        fs::create_dir_all(&folder).expect("a folder");
        let place = Place::beside(&folder.join("s.sock"));
        let listener = UnixListener::bind(&place.socket).expect("a socket");
        let program = folder.join("aula");
        fs::write(&program, "").expect("a file");
        let panics = Arc::<AtomicBool>::default();
        let for_files = Arc::clone(&panics);
        let commands = Commands {
            modules: [("main.js".to_owned(), COMMANDS.to_owned().into())].into(),
            entry: "main.js",
            version: "1.0.0".to_owned(),
            files: Box::new(move |files| {
                assert!(!for_files.load(Ordering::Relaxed), "a panic of the test");
                files
            }),
            program,
            step: LONG,
        };
        let daemon = Daemon {
            commands,
            build_id: "0123".to_owned(),
            typescript: "7.0.0",
            place,
            idle,
            give_back: || (),
        };
        let (lines, log) = channel();
        let thread = thread::spawn(move || daemon.serve(listener, Lines(lines)));
        Self { folder, log, thread, panics }
    }

    fn ask(&self, request: &Request) -> UnixStream {
        let mut client = UnixStream::connect(self.folder.join("s.sock")).expect("a connection");
        client.set_read_timeout(Some(SOON)).expect("a limit");
        write(&mut client, request).expect("the request goes");
        client
    }

    fn send(&self, umask: u32, args: &[&str]) -> UnixStream {
        let args: Vec<_> = args.iter().map(|arg| (*arg).to_owned()).collect();
        self.ask(&Request::Run(Box::new(Run {
            command: Command { positional: args.clone(), ..Command::new(CommandName::Check) },
            args,
            cwd: "/work".to_owned(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            terminal: false,
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
            umask,
            stdin: Some("in".to_owned()),
            sandbox: false,
            cloud: None,
        })))
    }

    fn run_with(&self, umask: u32, args: &[&str]) -> UnixStream {
        let mut client = self.send(umask, args);
        assert_eq!(next(&mut client), Some(Answer::Started));
        client
    }

    fn run(&self, command: &str) -> UnixStream {
        self.run_with(0o022, &[command])
    }

    /// Waits for a line of the log that has `text`.
    fn logs(&self, text: &str) {
        while !self.log.recv_timeout(SOON).expect("the daemon runs").contains(text) {}
    }

    /// Asks the daemon to stop: the connection.
    fn stop(&self) -> UnixStream {
        let mut client = self.ask(&Request::Stop);
        assert_eq!(next(&mut client), Some(Answer::Stopping));
        client
    }

    /// Waits for the end of the daemon.
    fn ends(self, why: &str) {
        self.logs(&format!("ended: {why}"));
        self.thread.join().expect("no panic").expect("the daemon ends");
        fs::remove_dir_all(&self.folder).expect("the folder goes");
    }
}

fn next(client: &mut UnixStream) -> Option<Answer> {
    read(client).expect("a message")
}

fn out(to: Stream, text: &str) -> Option<Answer> {
    Some(Answer::Out { to, text: text.to_owned() })
}

fn started() -> Option<Answer> {
    out(Stream::Stdout, "started")
}

fn end(code: i32) -> Option<Answer> {
    Some(Answer::End { code })
}

#[test]
fn a_command_gives_its_output_and_its_exit_code() {
    let daemon = Served::start("output", LONG);
    let mut client = daemon.run("print");
    assert_eq!(next(&mut client), out(Stream::Stdout, "out"));
    assert_eq!(next(&mut client), out(Stream::Stderr, "err"));
    assert_eq!(next(&mut client), end(3));
    assert_eq!(next(&mut client), None);
    daemon.stop();
    daemon.ends("stop");
}

#[test]
fn the_environment_and_stdin_are_those_of_the_client() {
    let daemon = Served::start("environment", LONG);
    let mut client = daemon.run("shows");
    assert_eq!(next(&mut client), out(Stream::Stdout, "/work,/tmp,in"));
    assert_eq!(next(&mut client), end(0));
    daemon.stop();
    daemon.ends("stop");
}

#[test]
fn a_file_has_the_rights_of_the_umask_of_its_client() {
    let daemon = Served::start("umask", LONG);
    for (umask, file, folder) in [(0o022, 0o644, 0o755), (0o077, 0o600, 0o700)] {
        let at = daemon.folder.join(format!("{umask:o}")).display().to_string();
        assert_eq!(next(&mut daemon.run_with(umask, &["writes", &at])), end(0));
        let mode = |at: &str| fs::metadata(at).expect("it is there").permissions().mode() & 0o777;
        assert_eq!([mode(&at), mode(&format!("{at}-folder"))], [file, folder]);
    }
    daemon.stop();
    daemon.ends("stop");
}

#[test]
fn a_command_that_throws_does_not_end_the_others() {
    let daemon = Served::start("throws", LONG);
    let mut waits = daemon.run("waits");
    assert_eq!(next(&mut waits), started());
    let mut throws = daemon.run("throws");
    let Some(Answer::Out { to: Stream::Stderr, text }) = next(&mut throws) else {
        panic!("no error");
    };
    assert!(text.starts_with("Error: no\n"), "{text}");
    assert_eq!(next(&mut throws), end(1));
    daemon.logs("run 2: ended with 1 ");
    daemon.panics.store(true, Ordering::Relaxed);
    let mut panics = daemon.run("print");
    let Some(Answer::Out { to: Stream::Stderr, text }) = next(&mut panics) else {
        panic!("no error");
    };
    let log = daemon.folder.join("s.log");
    assert!(
        text.starts_with("a defect of aula: ") && text.contains("a panic of the test"),
        "{text}"
    );
    assert!(text.ends_with(&format!("\nthe log: {}\n", log.display())), "{text}");
    assert_eq!(next(&mut panics), end(1));
    // A command gives its exit code before the daemon takes it out of the status.
    daemon.logs("run 3: ended with 1 ");
    let answer = next(&mut daemon.ask(&Request::Status));
    let Some(Answer::Status(Status { pid, running, build_id, .. })) = answer else {
        panic!("no status");
    };
    assert_eq!((pid, &*build_id), (process::id(), "0123"));
    assert_eq!(running.iter().map(|one| &*one.args[0]).collect::<Vec<_>>(), ["waits"]);
    daemon.stop();
    daemon.ends("stop");
}

/// The commands of this test end only when the daemon stops them.
#[test]
fn a_client_that_goes_away_stops_its_command() {
    let daemon = Served::start("away", LONG);
    for command in ["endless", "waits", "floods"] {
        let mut client = daemon.run(command);
        assert!(next(&mut client).is_some());
        drop(client);
        daemon.logs(": stopped");
    }
    daemon.stop();
    daemon.ends("stop");
}

#[test]
fn it_ends_when_no_command_runs() {
    let daemon = Served::start("idle", Duration::ZERO);
    daemon.logs("ended: idle");
    assert!(!daemon.folder.join("s.sock").exists());
    daemon.thread.join().expect("no panic").expect("the daemon ends");
    fs::remove_dir_all(&daemon.folder).expect("the folder goes");
}

/// Each command gets the end of its connection, and no exit code. One of them writes to a client that does not read. The
/// client of the stop sees the end of the daemon.
#[test]
fn a_stop_ends_the_commands() {
    let daemon = Served::start("stop", LONG);
    let mut clients = ["endless", "waits", "floods"].map(|command| daemon.run(command));
    for client in &mut clients {
        assert!(next(client).is_some());
    }
    let mut stop = daemon.stop();
    let [endless, waits, _] = &mut clients;
    assert_eq!(next(endless), None);
    assert_eq!(next(waits), None);
    assert_eq!(next(&mut stop), None);
    daemon.ends("stop");
}

/// A command that runs goes on to its end. A new one runs in the next daemon.
#[test]
fn a_replaced_program_file_ends_the_daemon() {
    let daemon = Served::start("replaced", LONG);
    let mut waits = daemon.run("waits");
    assert_eq!(next(&mut waits), started());
    let other = daemon.folder.join("other");
    fs::write(&other, "").expect("a file");
    fs::rename(&other, daemon.folder.join("aula")).expect("the program is another file");
    assert_eq!(next(&mut daemon.send(0o022, &["print"])), Some(Answer::OtherProgram));
    assert!(!daemon.folder.join("s.sock").exists());
    drop(waits);
    daemon.ends("the program file was replaced");
}

#[test]
fn it_does_not_remove_the_socket_of_a_newer_daemon() {
    let daemon = Served::start("newer", LONG);
    let mut client = UnixStream::connect(daemon.folder.join("s.sock")).expect("a connection");
    client.set_read_timeout(Some(SOON)).expect("a limit");
    let socket = daemon.folder.join("s.sock");
    // The daemon looked at its own socket before this line.
    daemon.logs(&format!("{}", daemon.folder.join("aula").display()));
    fs::rename(&socket, daemon.folder.join("old")).expect("the old socket moves");
    let _newer = UnixListener::bind(&socket).expect("a socket");
    write(&mut client, &Request::Stop).expect("the request goes");
    assert_eq!(next(&mut client), Some(Answer::Stopping));
    daemon.logs("ended: stop");
    assert!(socket.exists());
    daemon.thread.join().expect("no panic").expect("the daemon ends");
    fs::remove_dir_all(&daemon.folder).expect("the folder goes");
}
