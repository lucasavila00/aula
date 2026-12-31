//! The `aula` program: the commands of a release in an executable file, with no Node.
//!
//! The program has all the files of its release in it: the JavaScript that runs the code of a project, the WebAssembly
//! and the player. [`aula-runtime`](../aula-runtime) does the commands. This crate gives it the terminal, the environment
//! and the files:
//!
//! | Path | Files |
//! | --- | --- |
//! | `/dev/null/aula/…` | The files of the release, from the memory of the program. No disk can have a file at such a path. |
//! | Each other path | The disk, or the folders of the sandbox |
//!
//! `src/install.rs` does the steps of `aula install`: it starts the package manager and makes links.
//!
//! It starts two other programs:
//!
//! | Program | For | Where it is |
//! | --- | --- | --- |
//! | `tsc`, the native TypeScript | The types of the videos ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)) | `typescript/tsc`, next to the `aula` program, with the types of the language |
//! | `ffmpeg` | `aula export` and `aula export-cloud` | On `PATH` |
//!
//! ## The arguments that this crate reads
//!
//! `command` of [`aula-runtime`](../aula-runtime) reads all the other ones.
//!
//! | Arguments | What they do |
//! | --- | --- |
//! | `aula --commit` | It prints the hash of the commit that the program is made from. |
//! | `aula --host <function>` | It reads the arguments of the function as a JSON array on stdin, and prints its answer as JSON. The functions are `highlight`, `hosted`, `narrations`, `speech.join`, `speech.name`, `voice.files` and `voice.script`: the tests that run in Node use them. |
//! | `aula daemon run <socket>` | It is the daemon ([`daemon` of `aula-runtime`](../aula-runtime/src/daemon.rs)): a process that stays open and runs the commands of its clients. Its stdin is the socket at the path `<socket>`, on which it listens. |
//! | `aula daemon run --once` | It is a daemon for one command. The messages are on its stdin and its stdout, and it ends with the command. |
//!
//! Each command first reads the settings of the computer, `~/.config/aula/config.jsonc` (`Config` of
//! [`daemon` of `aula-runtime`](../aula-runtime/src/daemon.rs)). When this file is wrong, the command stops.
//!
//! ## Where a command runs
//!
//! | Command | Where it runs |
//! | --- | --- |
//! | `check`, `timeline`, `preview`, `speak`, `draw`, `build`, `export` and `build-cloud`: they run the code of a video | In a daemon |
//! | `install`, `music`, `player`, `export-cloud` and `daemon` | In the process of the command |
//! | `--help`, `--version` and wrong arguments | In the process of the command, with no JavaScript |
//!
//! The first ones always send one message to a daemon and print its answers (`src/client.rs`). The trait `Runner` is the
//! daemon. Each runner gets the same bytes (`contract` of [`daemon` of `aula-runtime`](../aula-runtime/src/daemon.rs)), and the same code of that
//! crate runs the command:
//!
//! | Runner | When | The connection |
//! | --- | --- | --- |
//! | `SharedDaemon` | `--isolation none`, the default | A socket. The command starts the daemon when none runs (`src/daemon.rs`). |
//! | `OwnDaemon` | `--isolation process` and `sandbox` | The stdin and the stdout of `aula daemon run --once`, a child of the command. It makes no socket, because the sandbox of an agent can forbid them. |
//!
//! `build-cloud` is always in the sandbox, and it takes no `--isolation`. It says when each of its steps starts, and the process
//! of the command then starts its clock again. The speech has no limit of its time. Only native code reaches the folder that it
//! writes, and the speech server.
//!
//! With `--isolation sandbox`, the code of the video gets only the files and the addresses of `Permissions`
//! (`daemon` of `aula-runtime`), and no program but `tsc`, which gets its files from aula. The process of the command ends the daemon
//! when it goes over its memory or its time (`src/sandbox.rs`). aula-cloud runs its builds in this way.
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
//! with Zig and the names of the functions in `packages/aula-cli/macos-sdk/` (`packages/aula-cli/scripts/build-aula.ts`). CI runs all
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
//! | What | Limit |
//! | --- | --- |
//! | The memory of a process | The setting `limits.maxMemoryGigabytes`. `--isolation sandbox` and `aula export-cloud` end when they use more. The other commands only start less work at the same time. |
//! | The time of a command | Only `--isolation sandbox` has one: 60 minutes. |
//! | One step of the code | The code of a chapter that runs for 60 s with no end stops the command. |
//! | The JavaScript heap | What V8 chooses for the memory of the computer: 4 GB with 16 GB or more. |
//!
//! ## Work on this crate
//!
//! ```sh
//! pnpm install
//! pnpm build:aula                  # makes target/aula and target/typescript
//! ```
//!
//! It writes the files of the release into `target/aula-files` (`pnpm build:bare`), it compiles their JavaScript
//! (`aula-compile`), and then it builds the program. The build of the crate stops when that folder is not there, or when git does not give the commit.
//!
//! `pnpm test rust` runs the tests of `aula-runtime`. The tests of the commands (the tag `program` of
//! Vitest, `packages/aula-cli/test/program/`) start `target/aula`: run `pnpm build:aula` first. No test
//! uses the internet.

mod client;
mod daemon;
mod install;
mod release;
mod sandbox;

use std::collections::BTreeMap;
use std::error::Error;
use std::ffi::OsString;
use std::io::{self, ErrorKind, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::channel;
use std::time::Duration;
use std::{env, process, thread};

use aula_check::project_rules::paths::resolve;
use aula_diagnostic::report;
use aula_runtime::command::{Command, CommandName, Isolation, Line};
use aula_runtime::daemon::{Config, Limits, until_over};
use aula_runtime::{
    Disk, Env, ExportCloud, Files, Host, Kept, MayFetch, StartFfmpeg, asset_cache, export_cloud,
    write_player,
};
use cached_dag::machine;
use rustix::process::{getpriority_process, setpriority_process};

use client::{OwnDaemon, SharedDaemon};
use release::{PLAYER, Release, SOUNDS};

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

/// The host of `aula --host` and of `aula music`, which run no code of a video.
struct Terminal {
    env: Env,
    files: Arc<dyn Files>,
}

impl Terminal {
    fn new() -> io::Result<Self> {
        let files = Arc::new(Release(Arc::new(Disk::default())));
        Ok(Self { env: environment()?, files })
    }
}

impl Host for Terminal {
    fn env(&self) -> Env {
        self.env.clone()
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
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| Ok(()))
    }
    fn ffmpeg(&self) -> StartFfmpeg {
        Arc::new(|| Err(only_with_a_video()))
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Err(only_with_a_video())
    }
}

fn only_with_a_video() -> io::Error {
    io::Error::new(ErrorKind::Unsupported, "only a command that runs the code of a video has this")
}

/// Runs `aula install`: the exit code.
fn install(command: &Command) -> Result<i32, Box<dyn Error>> {
    lower_priority()?;
    let cwd = env::current_dir()?;
    let folder = resolve(&cwd.to_string_lossy(), command.project.as_deref().unwrap_or("."));
    let done = install::install(&folder, &release::version()?, command.dry_run);
    let lines: String = done.lines.iter().map(|line| format!("{line}\n")).collect();
    print(io::stdout().lock(), &lines)?;
    print(io::stderr().lock(), &report::text(&done.failed))?;
    Ok(i32::from(!done.failed.is_empty()))
}

/// Runs `aula player`: the exit code.
fn player(command: &Command) -> Result<i32, Box<dyn Error>> {
    let cwd = env::current_dir()?;
    let folder = command.positional.first().map_or("", String::as_str);
    let out = resolve(&cwd.to_string_lossy(), folder);
    let files = Release(Arc::new(Disk::default()));
    match write_player(&files, Path::new(PLAYER), Path::new(&out)) {
        Ok(line) => {
            print(io::stdout().lock(), &format!("{line}\n"))?;
            Ok(0)
        }
        Err(problems) => {
            print(io::stderr().lock(), &report::text(&problems))?;
            Ok(1)
        }
    }
}

/// Runs `aula music`: the exit code.
fn music(command: &Command) -> Result<i32, Box<dyn Error>> {
    lower_priority()?;
    let mut host = Terminal::new()?;
    match aula_runtime::music(&mut host, Path::new(SOUNDS), command) {
        Ok(text) => {
            print(io::stdout().lock(), &format!("{text}\n"))?;
            Ok(0)
        }
        Err(problems) => {
            print(io::stderr().lock(), &report::text(&problems))?;
            Ok(1)
        }
    }
}

/// Runs `aula export-cloud`: the exit code. A server reads its progress on stdout. The process ends when it uses more than
/// `max_memory` with its `ffmpeg`.
fn export_of_cloud(command: &Command, max_memory: u64) -> Result<i32, Box<dyn Error>> {
    lower_priority()?;
    let Env { cwd, temp, home, variables, .. } = environment()?;
    let to_stdout: fn(&str) = |text| {
        // A closed output does not stop the work.
        let _ = print(io::stdout().lock(), text);
    };
    let ffmpeg = Arc::new(|| Ok(process::Command::new("ffmpeg")));
    thread::spawn(move || {
        let (_runs, ended) = channel();
        let over = until_over(process::id(), Limits::new(max_memory), &ended);
        eprintln!("{}", over.map_or_else(|error| error.to_string(), Option::unwrap_or_default));
        process::exit(1);
    });
    let files = Arc::new(Disk::default());
    let kept = Arc::new(Kept::new(machine::cores()?, machine::memory_within(max_memory)));
    let cache = asset_cache(&home, &variables);
    let build_id = aula_runtime::daemon::contract::build_id(&daemon::program()?)?;
    let with = ExportCloud { files, cwd, temp, cache, build_id, kept, ffmpeg, print: to_stdout };
    let made = export_cloud(command, &with);
    match made {
        Ok(()) => Ok(0),
        Err(problems) => {
            print(io::stderr().lock(), &report::text(&problems))?;
            Ok(1)
        }
    }
}

/// Runs `aula <args>`: the exit code.
fn aula(args: Vec<String>) -> Result<i32, Box<dyn Error>> {
    // Those that only other programs of aula use.
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["--commit"] => {
            println!("{}", env!("AULA_COMMIT"));
            return Ok(0);
        }
        ["--host", name] => {
            let given = serde_json::from_reader(io::stdin().lock())?;
            println!("{}", aula_runtime::host_call(Terminal::new()?, name, given)?);
            return Ok(0);
        }
        ["daemon", "run", "--once"] => return daemon::once(),
        ["daemon", "run", socket, max_memory] => {
            return daemon::run(Path::new(socket), max_memory.parse()?);
        }
        _ => {}
    }
    let line = aula_runtime::command::read(&args)
        .map_err(|error| report::text(&[error]).trim_end().to_owned())?;
    let command = match line {
        Line::Help(text) => {
            print(io::stdout().lock(), &format!("{text}\n"))?;
            return Ok(0);
        }
        // The command line has nothing to do.
        Line::Nothing(commands) => return Err(commands.into()),
        Line::Version => {
            print(io::stdout().lock(), &format!("{}\n", release::version()?))?;
            return Ok(0);
        }
        Line::Run(command) => *command,
    };
    let home = env::home_dir().unwrap_or_default();
    let config = Config::read(&Config::path(&home.to_string_lossy(), &variables()))?;
    match command.name {
        CommandName::Daemon if command.positional == ["stop"] => daemon::stop(),
        CommandName::Daemon => daemon::status(),
        CommandName::Install => install(&command),
        CommandName::Music => music(&command),
        CommandName::Player => player(&command),
        CommandName::ExportCloud => export_of_cloud(&command, config.max_memory()),
        // A server runs the code of other people: no option changes this.
        CommandName::BuildCloud => sandbox::run(command, args, &config),
        CommandName::Check
        | CommandName::Timeline
        | CommandName::Preview
        | CommandName::Speak
        | CommandName::Draw
        | CommandName::Export
        | CommandName::Build => match command.isolation.unwrap_or(Isolation::None) {
            Isolation::None => {
                let daemon = SharedDaemon::new(config.max_memory())?;
                client::run(command, args, &config, &daemon)
            }
            Isolation::Process => client::run(command, args, &config, &OwnDaemon),
            Isolation::Sandbox => sandbox::run(command, args, &config),
        },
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
