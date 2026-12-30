//! The daemon and its clients, on a socket in a temporary folder. Each command is `aula draw`, and the program is a
//! small one: the code on stdin has only the name of a function of it. A test
//! waits for a message, for a line of the log, for the end of a file or for the end of the daemon.

use std::io::{self, Write};
use std::num::NonZeroU32;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime};
use std::{env, fs, process};

use aula_command::{Command, CommandName};
use aula_daemon::{Commands, Daemon};
use aula_daemon_contract::{Answer, Place, Request, Run, Status, Stream, read, write};
use aula_mobject::shapes::square;
use aula_scene::Recording;
use rustix::fs::Mode;
use rustix::process::umask;

const LONG: Duration = Duration::from_secs(3600);
const MAX_MEMORY: u64 = 4 << 30;
/// The most time of a wait for a line of the log or for a message.
const SOON: Duration = Duration::from_secs(5);

/// The default export of the code on stdin is the name of the function that runs. `SCENE` is a scene file.
const COMMANDS: &str = "
    const { setTimeout } = globalThis;
    const error = { severity: 'error', message: 'no picture', stack: [], related: [] };
    const no = { value: { diagnostics: [error], pictures: [] } };
    const commands = {
        prints: () => { console.log('out'); return no; },
        draws: () => ({ value: { diagnostics: [], pictures: [] }, bytes: [new Uint8Array(SCENE)] }),
        throws: () => { throw new Error('no'); },
        endless: () => { console.log('started'); for (;;); },
        waits: async () => { console.log('started'); await new Promise((done) => setTimeout(done, 3.6e6)); },
        floods: () => { for (;;) console.log('a'.repeat(1e5)); },
    };
    export const provided = {};
    export const drawing = async ({ file }, host) => commands[(await host.project.load(file)).default]();";

/// The program of the commands.
fn program() -> String {
    let mut recording = Recording::default();
    recording.frame(&[square(2.0)]);
    let scene = recording.scene([0.0; 3]).to_bytes();
    COMMANDS.replace("SCENE", &format!("{scene:?}"))
}

/// The folder of the native TypeScript of aula, from npm.
fn typescript() -> PathBuf {
    let os = if cfg!(target_os = "macos") { "darwin" } else { "linux" };
    let cpu = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join(format!("../../packages/aula-cli/node_modules/@typescript/typescript-{os}-{cpu}/lib"))
}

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
        Self::start_at(test, idle, SystemTime::now)
    }

    /// `now` is the clock of the daemon.
    fn start_at(test: &str, idle: Duration, now: fn() -> SystemTime) -> Self {
        // As the process of the daemon.
        umask(Mode::empty());
        let folder = env::temp_dir().join(format!("aula-daemon-{test}-{}", process::id()));
        fs::create_dir_all(&folder).expect("a folder");
        let place = Place::beside(&folder.join("s.sock"));
        let listener = UnixListener::bind(&place.socket).expect("a socket");
        let program = folder.join("aula");
        fs::write(&program, "").expect("a file");
        symlink(typescript(), folder.join("typescript")).expect("a link");
        for (name, text) in [
            (
                "aula.json",
                r#"{ "theme": "./index.ts", "language": "en", "title": "All", "playlists": [{ "id": "all", "title": "All", "videos": [{ "localId": "v", "title": "V", "music": false, "theme": "index.ts", "thumbnail": "index.ts", "chapters": [] }] }] }"#,
            ),
            ("index.ts", "export default {};\n"),
        ] {
            fs::write(folder.join(name), text).expect("a file");
        }
        let panics = Arc::<AtomicBool>::default();
        let for_files = Arc::clone(&panics);
        let commands = Commands {
            modules: [("main.js".to_owned(), self::program().into())].into(),
            entry: "main.js",
            version: "1.0.0".to_owned(),
            build_id: "0123".to_owned(),
            files: Box::new(move |files| {
                assert!(!for_files.load(Ordering::Relaxed), "a panic of the test");
                files
            }),
            program,
            step: LONG,
        };
        let daemon = Daemon {
            commands,
            typescript: "7.0.0",
            place,
            max_memory: MAX_MEMORY,
            idle,
            give_back: || (),
            now,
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

    fn send(&self, umask: u32, name: &str, picture: &str) -> UnixStream {
        self.ask(&Request::Run(Box::new(self.command(umask, name, picture))))
    }

    fn command(&self, umask: u32, name: &str, picture: &str) -> Run {
        let positional = vec![picture.to_owned()];
        Run {
            command: Command { positional, ..Command::new(CommandName::Draw) },
            args: vec![name.to_owned()],
            cwd: self.folder.to_string_lossy().into_owned(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            terminal: false,
            variables: [("AULA_CACHE", "cache"), ("XDG_CONFIG_HOME", "config")]
                .map(|(name, folder)| {
                    let folder = self.folder.join(folder);
                    (name.to_owned(), folder.to_string_lossy().into_owned())
                })
                .into(),
            umask,
            stdin: Some(format!("export default '{name}';")),
            sandbox: false,
            max_memory: MAX_MEMORY,
            speech_requests_at_once: NonZeroU32::MIN,
            cloud: None,
        }
    }

    fn draw(&self, umask: u32, name: &str, picture: &str) -> UnixStream {
        let mut client = self.send(umask, name, picture);
        assert_eq!(next(&mut client), Some(Answer::Started));
        client
    }

    fn run(&self, name: &str) -> UnixStream {
        self.draw(0o022, name, "a.png")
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
    out(Stream::Stdout, "started\n")
}

fn end(code: i32) -> Option<Answer> {
    Some(Answer::End { code })
}

#[test]
fn a_command_gives_its_output_and_its_exit_code() {
    let daemon = Served::start("output", LONG);
    let mut client = daemon.run("prints");
    assert_eq!(next(&mut client), out(Stream::Stdout, "out\n"));
    assert_eq!(next(&mut client), out(Stream::Stderr, "error: no picture\n"));
    assert_eq!(next(&mut client), end(1));
    assert_eq!(next(&mut client), None);
    daemon.stop();
    daemon.ends("stop");
}

/// The picture and its folder come from the current folder of the client.
#[test]
fn a_file_has_the_rights_of_the_umask_of_its_client() {
    let daemon = Served::start("umask", LONG);
    for (umask, file, folder) in [(0o022, 0o644, 0o755), (0o077, 0o600, 0o700)] {
        let at = format!("{umask:o}/a.png");
        let picture = daemon.folder.join(&at);
        let mut client = daemon.draw(umask, "draws", &at);
        assert_eq!(next(&mut client), out(Stream::Stdout, &format!("{}\n", picture.display())));
        assert_eq!(next(&mut client), end(0));
        let mode = |at: &Path| fs::metadata(at).expect("it is there").permissions().mode() & 0o777;
        assert_eq!([mode(&picture), mode(picture.parent().expect("a folder"))], [file, folder]);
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
    let mut panics = daemon.run("prints");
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

/// The clock of the daemon is 40 days later than that of the files. The person gives another limit only for the speech.
#[test]
fn it_cleans_the_asset_cache_of_a_command() {
    let later = || SystemTime::now() + Duration::from_secs(40 * 24 * 3600);
    let daemon = Served::start_at("cleans", LONG, later);
    let write = |file: &str, text: &str| {
        let file = daemon.folder.join(file);
        fs::create_dir_all(file.parent().expect("a folder")).expect("a folder");
        fs::write(&file, text).expect("a file");
        file
    };
    let limit =
        "{ \"cache\": { \"speech\": { \"maxGigabytes\": 1, \"unusedDays\": 35 } } } // for all";
    write("config/aula/config.jsonc", limit);
    let files = [
        "cache/cdn/a",
        "cache/aula-speech/a",
        "cache/aula-measured/a",
        "cache/aula-check/a",
        "cache/aula-draw/a",
        "cache/aula-mix/a",
        "cache/aula-render/a",
        "cache/aula-sound/a",
    ]
    .map(|at| write(at, "a"));
    let mut client = daemon.run("prints");
    while next(&mut client).is_some() {}
    let start = Instant::now();
    while files[1..].iter().any(|file| file.exists()) {
        assert!(start.elapsed() < SOON, "the results stay");
        thread::sleep(Duration::from_millis(5));
    }
    assert!(files[0].exists());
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
    assert_eq!(next(&mut daemon.send(0o022, "prints", "a.png")), Some(Answer::OtherDaemon));
    assert!(!daemon.folder.join("s.sock").exists());
    drop(waits);
    daemon.ends("the program file was replaced");
}

/// The memory of the process is one number for all its commands. The log has the reason before the daemon ends: the client
/// shows the log when its second daemon is also at its end.
#[test]
fn a_command_with_another_limit_of_memory_ends_the_daemon() {
    let daemon = Served::start("memory", LONG);
    let mut waits = daemon.run("waits");
    assert_eq!(next(&mut waits), started());
    let other = Run { max_memory: MAX_MEMORY / 2, ..daemon.command(0o022, "prints", "a.png") };
    assert_eq!(next(&mut daemon.ask(&Request::Run(Box::new(other)))), Some(Answer::OtherDaemon));
    daemon.logs("takes no new command: a command has another limits.maxMemoryGigabytes");
    drop(waits);
    daemon.ends("a command has another limits.maxMemoryGigabytes");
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
