//! # What it is
//!
//! The `aula` program: the commands of a release in one executable file, with no Node. It knows what a process knows: its
//! arguments, its environment, its terminal, its signals and its limits.
//!
//! All the files of the release are in it: the JavaScript that runs the code of a project, the WebAssembly and the player. So
//! it is not in `aula-runtime`: it compiles again after each change of that JavaScript and after each commit.
//!
//! # What it refuses
//!
//! - **The work of a command.** It gives a command its environment and prints its answer. `aula install` is the only work here: it
//!   starts the package manager of the person and makes links, and needs nothing of the other commands.
//! - **The rule of the sandbox.** What the code of a project can reach looks right in `src/sandbox.rs`, but one place has the
//!   whole rule: `daemon` of `aula-runtime`. This crate makes the temporary folder and watches the process.
//!
//! # What it exports
//!
//! It is a program, so it exports no Rust. A person or an agent calls the commands of `aula --help`, and `aula-runtime` reads
//! their arguments. Only other programs of aula call these:
//!
//! | Arguments | What they do | Who calls it |
//! | --- | --- | --- |
//! | `aula --commit` | It prints the hash of the commit that the program is made from. | The scripts that check the packages of a release |
//! | `aula --host <function>` | It reads the arguments of the function as a JSON array on stdin, and prints its answer as JSON. The functions are `clip`, `clipImage`, `highlight`, `hosted`, `narrations`, `speech.join`, `speech.name`, `voice.files` and `voice.script`. | The tests that run in Node |
//! | `aula daemon run <socket> <max memory>` | It is the daemon (`daemon` of `aula-runtime`): a process that stays open and runs the commands of its clients. Its stdin is the socket at the path `<socket>`, on which it listens. Its work uses at most `<max memory>` bytes. | `aula`, when no daemon runs |
//! | `aula daemon run --once` | It is a daemon for one command. The messages are on its stdin and its stdout, and it ends with the command. | `aula --isolation process` and `sandbox` |
//!
//! The example `aula-compile` compiles the JavaScript of the program with its V8. The build of the program runs it.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Read the arguments, and do each command but `install` | `aula-runtime` |
//! | Put the files of the release over the disk | `Release` of `aula-runtime`. This crate gives it the list of the files and their bytes |
//! | Decide what is right in a project, and write the report | `aula-check` |
//! | Make the JavaScript and the pages of the release | `packages/aula-cli` and `packages/aula-player` |
//!
//! # How it works
//!
//! It starts two other programs:
//!
//! | Program | For | Where it is |
//! | --- | --- | --- |
//! | `tsc`, the native TypeScript | The types of the videos ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)) | `typescript/tsc`, next to the `aula` program, with the types of the language |
//! | `ffmpeg` | `aula export` and `aula export-cloud` | On `PATH` |
//!
//! Each command first reads the settings of the computer, `~/.config/aula/config.jsonc` (`ComputerSettings` of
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
//! `build-cloud` is always in the sandbox, and it takes no `--isolation`. Only native code reaches the folder that it
//! writes, and the speech server.
//!
//! With `--isolation sandbox`, the code of the video gets only the files and the addresses of `Permissions`
//! (`daemon` of `aula-runtime`), and no program but `tsc`, which gets its files from aula. The process of the command ends the daemon
//! when it goes over its memory or its time (`src/sandbox.rs`). aula-cloud runs its builds in this way.
//!
//! ## The time zone and the language
//!
//! The code of a video sees the time zone UTC and the language `en-US` on each computer. V8 reads them from the
//! environment of the process, so the daemon sets `TZ` and `LC_ALL` at its start. `ffmpeg` gets the values of the person.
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
mod environment;
mod install;
mod release;
mod sandbox;

use std::error::Error;
use std::io::{self, ErrorKind, Write};
use std::path::Path;
use std::sync::mpsc::channel;
use std::time::Duration;
use std::{env, process, thread};

use aula_check::project_rules::paths::resolve;
use aula_diagnostic::{Diagnostic, report};
use aula_runtime::command::{Command, CommandLine, CommandName, Isolation};
use aula_runtime::daemon::contract::build_id;
use aula_runtime::daemon::{ComputerSettings, ProcessLimits, until_over};
use aula_runtime::{Env, ThisProcess, export_cloud, host_call, music, write_player};
use rustix::process::{getpriority_process, setpriority_process};

use client::{OwnDaemon, SharedDaemon};
use environment::environment;
use release::RELEASE;

/// The allocator of the program. The one of musl gives each large block back to the system, and gets it again at the next
/// call. The feature `override` gives this one to V8 and to the C code too.
#[cfg(target_os = "linux")]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// The priority of the program (nice): the desktop and the other programs stay responsive.
const LOW_PRIORITY: i32 = 10;

/// The most time of a step of the code. A step takes some seconds: one that takes a minute has a loop with no end.
const STEP: Duration = Duration::from_secs(60);

/// The code of a video gets the same time and the same language on each computer. V8 reads them from the environment of
/// the process. The message of a command has the variables of the person, which `ffmpeg` gets.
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

/// Writes `text` now. A closed pipe (`aula preview … | head -1`) does not stop the work: the command
/// writes its files, and its later output goes nowhere.
fn print(mut to: impl Write, text: &str) -> io::Result<()> {
    match to.write_all(text.as_bytes()).and_then(|()| to.flush()) {
        Err(error) if error.kind() == ErrorKind::BrokenPipe => Ok(()),
        written => written,
    }
}

/// This process, for a command that runs no code of a video.
fn this_process(env: Env) -> ThisProcess {
    let stdout = |text: &str| print(io::stdout().lock(), text);
    let stderr = |text: &str| print(io::stderr().lock(), text);
    ThisProcess { release: RELEASE, env, stdout, stderr }
}

/// Prints the result of a command, a text or its errors: the exit code.
fn finish(done: Result<String, Vec<Diagnostic>>) -> Result<i32, Box<dyn Error>> {
    match done {
        Ok(text) => print(io::stdout().lock(), &format!("{text}\n"))?,
        Err(problems) => {
            print(io::stderr().lock(), &report::text(&problems))?;
            return Ok(1);
        }
    }
    Ok(0)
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

/// Ends this process when it goes over one of `limits` with the programs that it starts.
fn end_over(limits: ProcessLimits) {
    thread::spawn(move || {
        let (_runs, ended) = channel();
        let over = until_over(process::id(), limits, &ended);
        eprintln!("{}", over.map_or_else(|error| error.to_string(), Option::unwrap_or_default));
        process::exit(1);
    });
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
            println!("{}", host_call(&this_process(environment()?), name, given)?);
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
        CommandLine::Help(text) => {
            print(io::stdout().lock(), &format!("{text}\n"))?;
            return Ok(0);
        }
        // The command line has nothing to do.
        CommandLine::Nothing(commands) => return Err(commands.into()),
        CommandLine::Version => {
            print(io::stdout().lock(), &format!("{}\n", release::version()?))?;
            return Ok(0);
        }
        CommandLine::Run(command) => *command,
    };
    let env = environment()?;
    let config = ComputerSettings::read(&env.config)?;
    match command.name {
        CommandName::Daemon if command.positional == ["stop"] => daemon::stop(),
        CommandName::Daemon => daemon::status(),
        CommandName::Install => install(&command),
        CommandName::Music => {
            lower_priority()?;
            finish(music(&this_process(env), &command))
        }
        CommandName::Player => finish(write_player(&this_process(env), &command)),
        // A server reads its progress on stdout.
        CommandName::ExportCloud => {
            lower_priority()?;
            let max_memory = config.max_memory();
            end_over(ProcessLimits::new(max_memory));
            let build_id = build_id(&daemon::program()?)?;
            finish(export_cloud(&this_process(env), &command, &build_id, max_memory.bytes()))
        }
        // A server runs the code of other people: no option changes this.
        CommandName::BuildCloud => sandbox::run(command, args, &config, env),
        CommandName::Check
        | CommandName::Timeline
        | CommandName::Preview
        | CommandName::Speak
        | CommandName::Draw
        | CommandName::Export
        | CommandName::Build => match command.isolation.unwrap_or(Isolation::None) {
            Isolation::None => {
                let daemon = SharedDaemon::new(&env, config.max_memory().bytes())?;
                client::run(command, args, &config, env, &daemon)
            }
            Isolation::Process => client::run(command, args, &config, env, &OwnDaemon),
            Isolation::Sandbox => sandbox::run(command, args, &config, env),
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
