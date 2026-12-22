//! The `aula` program: the commands of a release in one executable file, with no Node.
//!
//! The program has all the files of its release in it: the JavaScript of the commands, the WebAssembly
//! and the player. The JavaScript has the commands and their arguments (`run(args, host)`), and
//! [`aula-build`](../aula-build) runs it. This crate gives it the terminal, the environment and the
//! files:
//!
//! | Path | Files |
//! | --- | --- |
//! | `/dev/null/aula/…` | The files of the release, from the memory of the program. No disk can have a file at such a path. |
//! | Each other path | The disk |
//!
//! `aula install` starts the package manager and makes links, which JavaScript cannot do here: this crate
//! does the plan of [`aula-install`](../aula-install).
//!
//! It also does the parts of `aula dev` that need the system: the HTTP server, the watch of the folders,
//! and the signals. The first SIGINT or SIGTERM ends `aula dev` in order, and the next one ends the program
//! at once.
//!
//! `aula export` starts the `ffmpeg` on `PATH`. The program has no ffmpeg in it.
//!
//! `aula --commit` prints the hash of the commit that the program is made from. It is the only argument
//! that this crate reads.
//!
//! ## Systems
//!
//! | System | CPU | The oldest version |
//! | --- | --- | --- |
//! | Linux | x64, arm64 | glibc 2.28: Debian 10, Ubuntu 20.04, Red Hat Enterprise Linux 8 |
//! | macOS | x64, arm64 | macOS 13 |
//!
//! There is no program for Windows (WSL runs the Linux one) and none for musl (Alpine Linux).
//! `packages/dev-scripts/pack-program.sh` builds the program of a release for its system, and CI runs the
//! tests of this crate and of `aula-build` on each system.
//!
//! ## Limits
//!
//! A person runs their own code, so a command has no time limit. The JavaScript heap has the limit that
//! Node has on the same machine (4 GB with 16 GB of memory or more). The array buffers and the
//! WebAssembly memories have no limit, as in Node.
//!
//! ## Work on this crate
//!
//! ```sh
//! pnpm install
//! pnpm build:bare                  # writes crates/aula-cli/dist: the files of the release
//! cargo build --release -p aula-cli
//! ```
//!
//! After a change to the JavaScript, the WebAssembly or the player, run the last two commands again. The
//! build stops when `dist` is not there, or when git does not give the commit.
//!
//! `pnpm test build-host` makes the files and runs the tests: they compare each command with the Node
//! CLI, and run the tests of the CLI that start it (the tag `program` of Vitest) with this program. No
//! test uses the internet.

mod install;
mod release;
mod serve;
mod stop;
mod watch;

use std::any::Any;
use std::collections::BTreeMap;
use std::io::{self, BufRead, ErrorKind, IsTerminal, Write};
use std::net::SocketAddr;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::{env, process, thread};

use aula_build::{Changed, Env, Files, Host, Limits, MayFetch, Program, Requests, Server};
use aula_install::StepResult;
use rustix::process::{
    Resource, Rlimit, getpriority_process, getrlimit, setpriority_process, setrlimit,
};
use sysinfo::System;

use release::{ENTRY, Release};
use watch::Watcher;

/// The priority of the program (nice): the desktop and the other programs stay responsive.
const LOW_PRIORITY: i32 = 10;

/// The files that the program can have open at one time, if the system permits as many. A terminal of macOS
/// starts a program with a limit of 256, and FSEvents then watches 21 folders. Node raises the limit too.
const OPEN_FILES: u64 = 10_240;

/// The terminal and the environment of the person.
struct Terminal {
    env: Env,
    /// `None` before the first watch.
    watcher: Option<Watcher>,
}

impl Host for Terminal {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> u64 {
        memory().available_memory()
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        write(io::stdout().lock(), text)
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        write(io::stderr().lock(), text)
    }
    fn read_line(&mut self) -> io::Result<Option<String>> {
        io::stdin().lock().lines().next().transpose()
    }
    fn install(&mut self, folder: &str, version: &str, dry_run: bool) -> io::Result<StepResult> {
        Ok(install::install(folder, version, dry_run))
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::new(Release)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        Ok(Command::new("ffmpeg"))
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| true)
    }
    fn listen(&mut self, at: SocketAddr, requests: Requests) -> io::Result<Server> {
        serve::listen(at, requests)
    }
    fn watch(&mut self, folder: &Path, changed: Changed) -> io::Result<Option<Box<dyn Any>>> {
        let watcher = match self.watcher.take() {
            Some(watcher) => watcher,
            None => Watcher::new()?,
        };
        self.watcher.insert(watcher).watch(folder, changed)
    }
    fn stopped(&mut self, then: Box<dyn FnOnce() + Send>) -> io::Result<()> {
        stop::on_signal(then)
    }
}

/// Writes `text` now. A closed pipe (`aula preview … | head -1`) does not stop the work: the command
/// writes its files, and its later output goes nowhere.
fn write(mut to: impl Write, text: &str) -> io::Result<()> {
    match to.write_all(text.as_bytes()).and_then(|()| to.flush()) {
        Err(error) if error.kind() == ErrorKind::BrokenPipe => Ok(()),
        written => written,
    }
}

/// The memory of the machine now.
fn memory() -> System {
    let mut system = System::new();
    system.refresh_memory();
    system
}

/// The memory that the program can have in bytes: that of its container, or of the machine.
fn most_memory() -> u64 {
    let system = memory();
    let machine = system.total_memory();
    system.cgroup_limits().map_or(machine, |container| container.total_memory.min(machine))
}

fn environment() -> io::Result<Env> {
    let text = |path: &Path| path.to_string_lossy().into_owned();
    let home = env::home_dir()
        .ok_or_else(|| io::Error::new(ErrorKind::NotFound, "the person has no home folder"))?;
    // The physical cores: two threads of one core do not make the work faster.
    let cores = thread::available_parallelism()?.get();
    let cores = System::physical_core_count().map_or(cores, |physical| physical.min(cores));
    let variables: BTreeMap<String, String> = env::vars_os()
        .map(|(name, value)| {
            (name.to_string_lossy().into_owned(), value.to_string_lossy().into_owned())
        })
        .collect();
    Ok(Env {
        cwd: text(&env::current_dir()?),
        home: text(&home),
        temp: text(&env::temp_dir()),
        cores: u32::try_from(cores).unwrap_or(u32::MAX),
        terminal: io::stderr().is_terminal(),
        variables,
    })
}

/// Raises the limit of the open files to `OPEN_FILES`, or to the most that the system permits.
fn permit_open_files() -> io::Result<()> {
    let Rlimit { current, maximum } = getrlimit(Resource::Nofile);
    let wanted = maximum.map_or(OPEN_FILES, |most| most.min(OPEN_FILES));
    // `None` is no limit.
    if current.is_some_and(|current| current < wanted) {
        setrlimit(Resource::Nofile, Rlimit { current: Some(wanted), maximum })?;
    }
    Ok(())
}

/// Runs `aula <args>`: the exit code.
fn aula(args: &[String]) -> Result<i32, Box<dyn std::error::Error>> {
    if args == ["--commit"] {
        println!("{}", env!("AULA_COMMIT"));
        return Ok(0);
    }
    if getpriority_process(None)? < LOW_PRIORITY {
        setpriority_process(None, LOW_PRIORITY)?;
    }
    permit_open_files()?;
    let source = String::from_utf8(Release.read(Path::new(ENTRY))?)?;
    let program = Program {
        modules: &BTreeMap::from([(ENTRY.to_owned(), source)]),
        entry: ENTRY,
        limits: Limits::Machine { memory: most_memory() },
    };
    Ok(program.run(args, Terminal { env: environment()?, watcher: None })?)
}

fn main() {
    let args: Vec<String> =
        env::args_os().skip(1).map(|arg| arg.to_string_lossy().into_owned()).collect();
    let code = aula(&args).unwrap_or_else(|error| {
        eprintln!("{error}");
        1
    });
    process::exit(code);
}
