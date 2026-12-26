//! The `aula` program: the commands of a release in an executable file, with no Node.
//!
//! The program has all the files of its release in it: the JavaScript of the commands, the WebAssembly
//! and the player. The JavaScript has the commands and their arguments (`run(args, host)`), and
//! [`aula-runtime`](../aula-runtime) runs it. This crate gives it the terminal, the environment and the
//! files:
//!
//! | Path | Files |
//! | --- | --- |
//! | `/dev/null/aula/…` | The files of the release, from the memory of the program. No disk can have a file at such a path. |
//! | Each other path | The disk, or the folders of the sandbox |
//!
//! `aula install` starts the package manager and makes links, which JavaScript cannot do here: `src/install.rs`
//! does its steps.
//!
//! It starts two other programs:
//!
//! | Program | For | Where it is |
//! | --- | --- | --- |
//! | `tsc`, the native TypeScript | The types of the videos ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)) | `typescript/tsc`, next to the `aula` program, with the types of the language |
//! | `ffmpeg` | `aula export` | On `PATH` |
//!
//! With the variable `AULA_SERVER`, the program runs a build of a server, whose code other people wrote: it
//! has only its folders, the servers that it needs, and its limits, and it starts no program but `tsc`, which gets
//! the files of these folders from it.
//! [The contract](../../docs/contracts/build-play.md#the-variable-aula_server) has the variable.
//!
//! ## The arguments that this crate reads
//!
//! The JavaScript reads all the other ones.
//!
//! | Arguments | What they do |
//! | --- | --- |
//! | `aula --commit` | It prints the hash of the commit that the program is made from. |
//! | `aula --host <function>` | It reads the arguments of the function of `host` as a JSON array on stdin, and prints its answer as JSON. The functions are `highlight` and `voice.script`: the tests that run in Node use them. |
//! | `--isolation <none, process or sandbox>` | On a command that runs the code of a video: the process that runs it (below). The default is `none`. |
//! | `--cloud <origin>` | The aula-cloud install of the hosted files, in place of the `cloud` of `aula.json`. |
//! | `aula daemon run <socket>` | It is the daemon ([`aula-daemon`](../aula-daemon)): a process that stays open and runs the commands of its clients. Its stdin is the socket at the path `<socket>`, on which it listens. |
//! | `aula daemon run --once` | It is a daemon for one command. The messages are on its stdin and its stdout, and it ends with the command. |
//! | `aula daemon status` | It shows the daemon of this build of the program. |
//! | `aula daemon stop` | It ends that daemon. |
//!
//! ## Where a command runs
//!
//! | Command | Where it runs |
//! | --- | --- |
//! | `check`, `timeline`, `preview`, `draw`, `build`, `export` and `mix`: they run the code of a video | In a daemon |
//! | `install`, `narrate`, `--help` and `--version` | In the process of the command |
//!
//! The first ones always send one message to a daemon and print its answers (`src/client.rs`). The trait `Runner` is the
//! daemon. Each runner gets the same bytes ([`aula-daemon-contract`](../aula-daemon-contract)), and the same code runs
//! the command ([`aula-daemon`](../aula-daemon)):
//!
//! | Runner | When | The connection |
//! | --- | --- | --- |
//! | `SharedDaemon` | `--isolation none`, the default | A socket. The command starts the daemon when none runs (`src/daemon.rs`). |
//! | `OwnDaemon` | `--isolation process`, and `AULA_SERVER` | The stdin and the stdout of `aula daemon run --once`, a child of the command. It makes no socket, because the sandbox of an agent can forbid them. |
//!
//! `--isolation sandbox` uses `OwnDaemon` too. The command gets only the files and the addresses of `Permissions` (`aula-daemon`), and the command
//! ends the daemon when it goes over its memory or its time (`src/sandbox.rs`).
//!
//! ## The time zone and the language
//!
//! The code of a video sees the time zone UTC and the language `en-US` on each computer. V8 reads them from the
//! environment of the process, so the program sets `TZ` and `LC_ALL` at its start. `ffmpeg` and `host.env` get the values
//! of the person.
//!
//! ## Systems
//!
//! | System | CPU | The oldest version |
//! | --- | --- | --- |
//! | Linux | x64, arm64 | Each distribution: the program is static, with musl in it |
//! | macOS | arm64 | macOS 15 |
//!
//! There is no program for Windows (WSL runs the Linux one) and none for a Mac with an Intel processor.
//! `packages/dev-scripts/pack-program.sh` builds the program of a release. Linux builds the one for macOS too,
//! with Zig and the names of the functions in `macos-sdk/` (`packages/dev-scripts/build-aula.ts`). CI runs all
//! the tests on Linux x64, and one export of a video on each of the other two. On a Mac it also runs the tests of the
//! daemon, one time each day.
//!
//! ## The start
//!
//! The program for Linux has its JavaScript as bytecode of V8 too, next to the text. So a
//! command does not compile it. The V8 of the program makes the bytecode in the build of the program. The bytecode
//! does not depend on the CPU of the computer. V8 refuses the bytecode of another version, of other flags or of another
//! text: each command then fails with an error, and the build of the program is wrong.
//!
//! The program for macOS has no bytecode: Linux builds it, and cannot start its V8. It compiles the JavaScript at each
//! start.
//!
//! Each isolate loads the JavaScript. The text has only ASCII characters (`packages/aula-cli/scripts/build-bare.ts`), so
//! V8 reads it in the memory of the program, with no copy for each isolate.
//!
//! V8 compiles the WebAssembly of the engine one time at each start, for all the isolates of the command.
//!
//! ## Limits
//!
//! Only `--isolation sandbox` has a limit of the memory and of the time of a command. The code of a chapter that runs for 60 s with no end stops the command. The JavaScript heap has the limit that
//! Node has on the same machine (4 GB with 16 GB of memory or more). The array buffers and the
//! WebAssembly memories have no limit, as in Node.
//!
//! ## Work on this crate
//!
//! ```sh
//! pnpm install
//! pnpm build:aula                  # makes target/aula and target/typescript
//! ```
//!
//! It writes the files of the release into `crates/aula-cli/dist` (`pnpm build:bare`), it compiles their JavaScript
//! (`aula-compile`), and then it builds the program. The build of the crate stops when `dist` is not there, or when git does not give the commit.
//!
//! `pnpm test rust` runs the tests of `aula-runtime`. The tests of the commands (the tag `program` of
//! Vitest, `packages/aula-cli/test/program/`) start `target/aula`: run `pnpm build:aula` first. No test
//! uses the internet.

mod client;
mod daemon;
mod install;
mod isolation;
mod release;
mod sandbox;

use std::collections::BTreeMap;
use std::error::Error;
use std::ffi::OsString;
use std::io::{self, ErrorKind, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use std::{env, process};

use aula_daemon::{Permissions, Server, machine};
use aula_runtime::{
    Disk, Env, Files, FreeMemory, Host, Kept, MayFetch, Program, RunStop, StepResult,
};
use rustix::process::{getpriority_process, setpriority_process};
use signal_hook::consts::SIGTERM;
use signal_hook::flag;

use client::{OwnDaemon, SharedDaemon};
use isolation::{Options, RunsIn};
use release::{ENTRY, Release};

/// The allocator of the program. The one of musl gives each large block back to the system, and gets it again at the next
/// call. The feature `override` gives this one to V8 and to the C code too.
#[cfg(target_os = "linux")]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// The priority of the program (nice): the desktop and the other programs stay responsive.
const LOW_PRIORITY: i32 = 10;

/// The most time of a step of the code. A step takes some seconds: one that takes a minute has a loop with no end.
const STEP: Duration = Duration::from_secs(60);

/// The environment variables of the person.
fn variables() -> BTreeMap<String, String> {
    let text = |text: OsString| text.to_string_lossy().into_owned();
    env::vars_os().map(|(name, value)| (text(name), text(value))).collect()
}

/// The code of a video gets the same time and the same language on each computer. V8 reads them from the environment of
/// the process. The message of a command has the variables of the person, which `ffmpeg` and `host.env` get.
#[expect(unsafe_code, reason = "V8 has no other way for the language")]
fn fix_time_zone_and_language() {
    // SAFETY: the process has one thread.
    unsafe {
        env::set_var("TZ", "UTC");
        env::set_var("LC_ALL", "en_US.UTF-8");
    }
}

fn lower_priority() -> io::Result<()> {
    if getpriority_process(None)? < LOW_PRIORITY {
        setpriority_process(None, LOW_PRIORITY)?;
    }
    Ok(())
}

fn environment() -> io::Result<Env> {
    let text = |path: &Path| path.to_string_lossy().into_owned();
    let home = env::home_dir()
        .ok_or_else(|| io::Error::new(ErrorKind::NotFound, "the person has no home folder"))?;
    Ok(Env {
        cwd: text(&env::current_dir()?),
        home: text(&home),
        temp: text(&env::temp_dir()),
        cores: machine::cores()?,
        terminal: io::stderr().is_terminal(),
        variables: variables(),
        cloud: None,
    })
}

/// Writes `text` now. A closed pipe (`aula preview … | head -1`) does not stop the work: the command
/// writes its files, and its later output goes nowhere.
fn print(mut to: impl Write, text: &str) -> io::Result<()> {
    match to.write_all(text.as_bytes()).and_then(|()| to.flush()) {
        Err(error) if error.kind() == ErrorKind::BrokenPipe => Ok(()),
        written => written,
    }
}

/// The host of a command that runs no code of a video: `install`, `narrate`, `--help` and `--version`.
struct Terminal {
    env: Env,
    files: Arc<dyn Files>,
    may_fetch: MayFetch,
    /// `SIGTERM` sets it. `None`: the command did not ask for it, so the signal kills the process.
    stopping: Option<Arc<AtomicBool>>,
}

impl Host for Terminal {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn free_memory(&self) -> FreeMemory {
        Arc::new(machine::free_memory)
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        print(io::stdout().lock(), text)
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        print(io::stderr().lock(), text)
    }
    fn stdin(&mut self) -> io::Result<String> {
        Err(only_with_a_video())
    }
    fn install(&mut self, folder: &str, version: &str, dry_run: bool) -> io::Result<StepResult> {
        Ok(install::install(folder, version, dry_run))
    }
    fn stopping(&mut self) -> io::Result<bool> {
        if let Some(stopping) = &self.stopping {
            return Ok(stopping.load(Ordering::Relaxed));
        }
        let stopping = Arc::default();
        flag::register(SIGTERM, Arc::clone(&stopping))?;
        self.stopping = Some(stopping);
        Ok(false)
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::clone(&self.may_fetch)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        Err(only_with_a_video())
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Err(only_with_a_video())
    }
}

fn only_with_a_video() -> io::Error {
    io::Error::new(ErrorKind::Unsupported, "only a command that runs the code of a video has this")
}

/// Runs `aula <args>`, which runs no code of a video: the exit code. `cloud` is the origin of `--cloud`.
fn here(args: &[String], cloud: Option<String>) -> Result<i32, Box<dyn Error>> {
    lower_priority()?;
    let mut env = environment()?;
    fix_time_zone_and_language();
    let server = Server::of(&env.variables)?;
    env.cloud = server.as_ref().map(|server| server.cloud.clone()).or(cloud);
    let permissions = server.map(Server::permissions);
    let files = match &permissions {
        Some(_) => Permissions::files(&env)?,
        None => Arc::new(Disk::default()),
    };
    let program = Program {
        modules: &release::modules()?,
        entry: ENTRY,
        memory: machine::most_memory(),
        step: STEP,
        kept: Arc::new(Kept::new(env.cores)),
        stop: RunStop::default(),
    };
    let files = Arc::new(Release(files));
    let may_fetch = match &permissions {
        Some(permissions) => permissions.may_fetch(),
        None => Arc::new(|_: &str| Ok(())),
    };
    Ok(program.run(args, Terminal { env, files, may_fetch, stopping: None })?)
}

/// Runs `aula <args>`: the exit code.
fn aula(mut args: Vec<String>) -> Result<i32, Box<dyn Error>> {
    if args == ["--commit"] {
        println!("{}", env!("AULA_COMMIT"));
        return Ok(0);
    }
    if let [option, name] = args.as_slice()
        && option == "--host"
    {
        let given = serde_json::from_reader(io::stdin().lock())?;
        println!("{}", aula_runtime::host_call(&Disk::default(), name, given)?);
        return Ok(0);
    }
    if args.first().is_some_and(|first| first == "daemon") {
        return daemon::command(&args[1..]);
    }
    let Options { runs_in, cloud } = isolation::take(&mut args, &variables())?;
    match runs_in {
        RunsIn::SharedDaemon => client::run(args, cloud, &SharedDaemon::new()?),
        RunsIn::OwnDaemon => client::run(args, cloud, &OwnDaemon),
        RunsIn::Sandbox => sandbox::run(args, cloud),
        RunsIn::ThisProcess => here(&args, cloud),
    }
}

fn main() {
    let args: Vec<String> =
        env::args_os().skip(1).map(|arg| arg.to_string_lossy().into_owned()).collect();
    let code = aula(args).unwrap_or_else(|error| {
        eprintln!("{error}");
        1
    });
    process::exit(code);
}
