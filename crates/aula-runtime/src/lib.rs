//! The runtime of the aula commands: native code, and V8 isolates for the code of a project.
//!
//! aula ships as a program with JavaScript modules and the WebAssembly that they load. This crate does the commands for the
//! `aula` command and for the aula-cloud server, with no Node. JavaScript runs only the code of a project, on the engine. The
//! module of the program exports three things:
//!
//! | Export | What it is |
//! | --- | --- |
//! | `provided` | The packages that a project imports from the program: `@beff/aula` and `@beff/aula-method` |
//! | `serve(declared, host)` | Loads the open project, and gives the function that does a step on it (see The steps) |
//! | `drawing(input, host)` | Gives the scene of the code on stdin, for `aula draw` |
//!
//! ```no_run
//! use std::collections::BTreeMap;
//! use std::sync::Arc;
//! use std::time::Duration;
//!
//! use aula_command::{Command, CommandName};
//!
//! # fn example(text: String, my_host: impl aula_runtime::Host + 'static) -> Result<(), aula_runtime::RunError> {
//! let modules = BTreeMap::from([("main.js".to_owned(), text.into())]);
//! let program = aula_runtime::Program {
//!     modules: &modules,
//!     entry: "main.js",
//!     version: "1.0.0",
//!     memory: 16 << 30,
//!     step: Duration::from_secs(10),
//!     kept: Arc::new(aula_runtime::Kept::new(8)),
//!     stop: aula_runtime::RunStop::default(),
//! };
//! let exit_code = program.run(&Command::new(CommandName::Check), my_host)?;
//! # Ok(())
//! # }
//! ```
//!
//! ## What the code can use
//!
//! The isolate has JavaScript, WebAssembly, and these functions: `console`, `TextEncoder`,
//! `TextDecoder` (UTF-8 and UTF-16), `URL` (read-only), `performance.now`, `setTimeout`,
//! `clearTimeout`, `queueMicrotask`, `crypto.getRandomValues` and `crypto.subtle.digest` (SHA-256). An
//! import finds only the modules of the caller and those of the open project: any other import is an error that names it.
//!
//! A module is the only code: `eval` and `new Function` throw an error. There is no `SharedArrayBuffer` and no `Atomics`.
//! The module of the program takes the global `WebAssembly` when it starts, for the engine. The global then goes, before the
//! code of a project runs.
//!
//! `console` writes a text with its control characters escaped (`\u{1b}`): only a newline and a tab stay. The same is true for
//! the message of an error and for the text of a diagnostic.
//!
//! `serve` and `drawing` get `host`, which no global has. It is all that the code of aula in an isolate can call:
//!
//! | Part | What it does |
//! | --- | --- |
//! | `project` | Loads the modules of the open project, and gives the pictures, the clips and the fonts that they import |
//! | `highlight(code)` | Gives the lines of source code with their colours, for `m.Code`. The process compiles each grammar one time. |
//! | `wasm(url)` | Gives the compiled WebAssembly module of a file of aula. The process compiles each file one time. |
//!
//! `aula narrate` and `aula install` run no JavaScript.
//!
//! ### The files
//!
//! The caller gives `Disk`, the whole disk, or `Folders`, some folders and nothing else.
//! [ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md) says which program gives which, and
//! what a link does in each. [cap-std](https://docs.rs/cap-std) resolves the paths of `Folders`. A run
//! only reads a folder of `Folders::and_read`. aula itself writes the asset cache with `Host::cache_files`.
//!
//! An error has the code and the message that Node gives.
//!
//! ### The check of the types
//!
//! The code runs at the same time as the check of its types ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)). What the
//! command changes outside the isolates waits for the answer: its output, each file that it writes, and ffmpeg.
//!
//! | When | What the check does |
//! | --- | --- |
//! | The command opens the project | When no `tsc`, the native TypeScript of `Host::tsc`, is open for the project, it starts one. `tsc` reads the types of the language and of aula. |
//! | `console` writes, before the videos of the command are known | It keeps the text, and writes it in its order when the types pass. |
//! | The videos of the command are known | The next questions leave out the modules of the videos that the command does not use. |
//! | An `import()` of a lazy part | It looks for the errors of the entry, of the part, and of the files that they import with a statement. The code of the part does not wait. Parts that load together are one question. |
//! | The command changes something outside, or ends | It waits for each answer. When no question had the entry, it asks for the entry first. |
//!
//! The progress lines of aula in a terminal do not wait.
//!
//! Errors end the code of all the isolates. The command then starts again in a new isolate, only to show the errors: no code
//! of the project runs. The errors of `aula draw` need no second
//! run. A limit of the run ends the code also during the check, and a type error is shown
//! before that limit.
//!
//! `tsc --api` gets JSON-RPC messages on its stdin. It opens no file of the project: it asks for each one, and gets it
//! from the files of the run, by the rule of an import. A lazy part that did not load is a small declaration. `tsc` stays open in `kept`, and the runs of the project take turns: one question at a time. It also ends when its stdin closes, thus at
//! each end of this process.
//!
//! The other isolates of a run do not check: the run gives them the work on a lazy part after it loaded the part itself.
//!
//! ### `project`
//!
//! A run opens one project, the folder with an `aula.json`, and all its isolates have it. `serve` gets what the `aula.json`
//! declares. `load` imports the entry: a module that the native code writes, with
//! the entry module and the theme module of `aula.json`.
//!
//! `tree:///<path>` is a module of the project, by its path from the root of its files. When an import asks for it, the
//! native code finds its file, reads it from the files of the run, removes the types with [oxc](https://oxc.rs), and gives V8 the
//! JavaScript. A file that no import asks for is never read. All the isolates of a run share the text of each module.
//!
//! An import of a name in `provided`, an export of the program, gives the values of the program. So the videos and the
//! steps have one engine.
//!
//! | Part | What it does |
//! | --- | --- |
//! | `load()` | Imports the entry, and gives a promise of its exports |
//! | `exists(path)` | Says if the project has a file. The path is from the folder of its `aula.json`. |
//! | `name(path)` | Gives the name of a file in the messages: its path from the current folder |
//! | `place(url, line, column)` | Gives the file, the line and the column of a place in the code of a module, or null for another URL |
//! | `mediaSize(path)`, `readMedia(path)` | Give the size and the bytes of a picture, a clip or a font. The path is the one that its import gave. A file that no import loaded has no size. |
//!
//! An import finds a file as [ADR 16](../../docs/adr/16-lazy-entries.md) says, and it cannot leave the folder of `aula.json`
//! ([ADR 58](../../docs/adr/58-every-file-is-in-the-folder-of-aula-json.md)). An error of an import, or of the text of
//! a file, is an `Error` with its `diagnostic`, which has the place in the file.
//!
//! ### The steps
//!
//! ```js
//! export const serve = (declared, host) => async (step) => ({ value: { _tag: "Right", right: valueOf(step) }, last: false });
//! ```
//!
//! `serve` gives a function that does one step: it takes data and gives data. This is all that
//! a command asks of the code of a project.
//!
//! | Steps | Types | Isolate |
//! | --- | --- | --- |
//! | `list`, `load`, `thumbnail`, `slide-texts`, `rules`: the videos of the project, what a check reads of them, the thumbnail of one, the texts of its slides, and the rules of their themes | `aula-check` (`steps`) | The first isolate of the run |
//! | `read`, `order`, `draw`: one chapter | `aula-narration` (`chapters`) | The other isolates of the run |
//!
//! A step is JSON. Its answer has `value`, an `Either`: a `Left` has the diagnostics of an error. The value is JSON.
//! `bytes` has the files of the value. After an error, and
//! after a step that gives `last: true`, the next step of a chapter gets a new isolate.
//!
//! Each other isolate has its own thread, loads the same module as the run, and does one step at a time. The number of
//! isolates follows `Env::cores` and `Host::free_memory`, as that of the threads of the native code. Each isolate after the first one
//! starts only when 1 GB and the memory of an isolate (384 MB) are free at that moment: other runs and programs use the same
//! memory. Its output goes to the run with the
//! result of the step. The end of the run ends each isolate.
//!
//! ### The version of aula
//!
//! A command gives the error `version-mismatch` when `@beff/aula` or `@beff/aula-method` of the project has another
//! version than `Program::version` ([ADR 15](../../docs/adr/15-one-version-of-aula.md)).
//!
//! It also asks npm for the latest version of aula, at most one time in 24 hours, and keeps the answer in
//! `node_modules/.cache/aula/update.json` of the project. The run does not wait for npm. When the kept version is higher
//! than `Program::version`, the last line that the run writes to stderr says so, after a command that a person reads.
//!
//! ### The hosted files
//!
//! The asset cache is the folder `AULA_CACHE`, or `~/.cache/aula/assets` (`asset_cache`). It has each hosted file of aula
//! (`aula_cdn::HOSTED`) at `<sha256>/<name>`. A missing file comes from aula's host, or from the aula-cloud install `cloud`,
//! with the client of the requests. The file gets its place only when its SHA-256 is right.
//!
//! A run asks for each file one time. The end of the run ends the downloads.
//!
//! ### The pictures
//!
//! The engine gives the scene of a chapter: its draw commands over time. `aula-render` draws its frames
//! here, on threads.
//!
//! The number of threads follows `Env::cores` and `Host::free_memory`: a
//! thread for each 256 MB, after 1 GB that stays free. When the run ends, a thread stops
//! at its next picture, and the pictures that wait do not start.
//!
//! ### The voice
//!
//! The narration of a text: the neural G2P (`aula-voice-g2p`), the model of the narrator (`aula-voice-tts`), and what is
//! between them (`aula-narration`). They are code and weights of aula, so they need no WebAssembly around them, and native
//! code is faster: it uses the wide instructions of the CPU and one thread for each sentence.
//!
//! A command first gets the model files that it needs, as each other hosted file.
//!
//! The commands speak and measure with the same voice. They read a file of the asset cache when it is there, and write it when it is
//! not: `aula-speech/`, `aula-measured/` and `aula-times/`. The number of sentences that run at the same time is that of the threads
//! that draw.
//!
//! All the runs with the same `Kept` share the weights. A voice has 42 MB of weights and a G2P has 11 MB. Each sentence that runs at
//! the same time as others has a work space, which stays for the next one: about 56 MB for a sentence of 15 s, and 38 MB for
//! the G2P. When the run ends, the sentences that run end first, and those that wait do not start.
//!
//! ### `ffmpeg`
//!
//! `aula export` starts ffmpeg, with a list of arguments and no shell: one for the video of each chapter, and one that writes
//! the MP4 file. The caller gives it with `Host::ffmpeg`, or refuses it.
//! When the run ends, for an error or a limit too, each ffmpeg is killed. A signal that kills the caller
//! ends no run: Ctrl-C in a terminal goes to ffmpeg too, and any other signal does not.
//!
//! ### The requests
//!
//! The code of a project sends no request. The native code sends those for the hosted files of aula, for the latest
//! version of aula, and for the speech of `aula narrate`. A request is HTTP/1.1, and TLS with rustls. An error has the
//! text of reqwest with its causes. Many requests can run at the same time, and the end of the run ends them.
//!
//! `Host::may_fetch` gives a function that permits a URL or refuses it. It gets the URL of the request, and
//! the URL of each redirect.
//!
//! The trusted certificates are the list of Mozilla in `webpki-roots`. Node has the same list in its
//! program. Neither reads the certificates of the system. The variable `NODE_EXTRA_CA_CERTS` of `Env` names
//! a PEM file of `Host::files` with more trusted certificates, as in Node: a server decides both. With a
//! file that it cannot use, the run writes a warning and goes on.
//!
//! These variables of `Env` send the requests through a proxy, by the rules of reqwest. The names in lower
//! case are first.
//!
//! | Variable | Value |
//! | --- | --- |
//! | `HTTP_PROXY` | The URL of the proxy of `http:` URLs, for example `http://user:password@proxy:8080` |
//! | `HTTPS_PROXY` | The URL of the proxy of `https:` URLs. Without it, they use the one of `HTTP_PROXY`. |
//! | `NO_PROXY` | The hosts that need no proxy: names, addresses, and networks (`10.0.0.0/8`), with a comma between them. A name has the hosts below it. `*` is each name, and no address. |
//!
//! `Host::may_fetch` gets the URL of the request, and not that of the proxy. A SOCKS proxy is an error. A host of
//! `NO_PROXY` with a port has no effect.
//!
//! ## The limits
//!
//! | Limit | Value |
//! | --- | --- |
//! | The JavaScript heap of each isolate | That of Node on a computer with the memory `Program::memory` |
//! | The time of one step | `Program::step`. It ends a run whose code has a loop with no end. |
//! | The text of `console` in a run | 16 MB. The JSON of `--json` and the results of a command do not count. |
//!
//! | Isolate | A step |
//! | --- | --- |
//! | The first one | What the code does from one wait for other work to the next one |
//! | Each other isolate | All that it does for one step of a chapter, its start too |
//!
//! The time in which a step waits for native code, for a person or for another program does not count.
//!
//! A run that goes over a limit in one of its isolates ends with an error, and the runtime continues. The limits are for code
//! that has a defect. They do not stop code that attacks the runtime:
//!
//! - The array buffers, the WebAssembly memories and the memory of native code have no limit, as in Node.
//! - The whole run has no time limit.
//! - V8 stops the process, and not only the isolate, when code asks for an array over its largest size
//!   (`split("")` on a text of 268 million characters). Node does the same.
//!
//! So code that a person does not trust runs in a process of its own, and another process looks at its memory and its time:
//! `watch` of [`aula-daemon`](../aula-daemon).
//!
//! ## Several runs in one process
//!
//! | Part of `Program` | What it does |
//! | --- | --- |
//! | `kept` | The process keeps the compiled WebAssembly modules and the weights of the voices in it. The next run does not make them again. It also keeps one `tsc` open for each project, until the process calls `Kept::end_unused`. Each run has new isolates, so no value of its code is there in the next run. |
//! | `kept`, for runs at the same time | The runs share the cores: together, they do no more steps in other isolates and no more pieces of native work at the same time than `Kept::new` got cores. The next free place goes to the run that has the fewest places. |
//! | `stop` | `RunStop::stop` ends the run from another thread, as a limit does: also the other isolates and the native work. |
//!
//! ## Systems
//!
//! The crate works on Linux (x64 and arm64) and macOS (arm64): V8 has a prebuilt library for each
//! one. On Linux its target is musl (`packages/dev-scripts/program-target.ts`). The frames of two
//! systems can differ by the rounding of a colour.
//!
//! ## Work on this crate
//!
//! `pnpm test rust` runs the tests. It needs `pnpm install`. The test of the voice is
//! `packages/tts-tests/test/native.test.ts`, and the tests of the commands are in `packages/aula-cli/test/program/`. Cargo downloads the
//! prebuilt library of V8 (40 MB) on the first build.

mod alone;
mod chapters;
mod checking;
mod draw;
mod drawing;
mod ffmpeg;
mod files;
mod gate;
mod highlight;
mod host;
mod hosted;
mod imports;
mod isolates;
mod jobs;
mod kept;
mod limits;
mod load;
mod modules;
mod narrating;
mod network;
mod outside;
mod platform;
mod project;
mod run;
mod types;
mod update;
mod voice;
mod wasm;
mod web;

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fmt;
use std::io;
use std::path::PathBuf;
use std::process;
use std::sync::Arc;
use std::time::Duration;

pub use alone::host_call;
pub use files::{Disk, Files, Folders, Kind};
pub use host::{Either, error_text};
pub use hosted::asset_cache;
pub use kept::{Kept, RunStop};

use aula_command::Command;
use aula_diagnostic::Diagnostic;
use serde::Serialize;

/// The `tsconfig.json` with which aula checks the types of the videos. `aula install` writes it in a new folder, for the
/// editor.
pub const TSCONFIG: &str = include_str!("video-tsconfig.json");

/// What `aula install` did.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct StepResult {
    /// The lines to print.
    pub lines: Vec<String>,
    /// The error of each step that failed, with its hint.
    pub failed: Vec<Diagnostic>,
}

/// A program: its code, and what a run of it gets from the process.
#[derive(Clone, Debug)]
pub struct Program<'a> {
    /// Each JavaScript module by its name, a path such as `chunks/a.js`: the URL of
    /// the module is that of the file `/chunks/a.js`. An import is a path from the importing module (`./a.js`) or a URL.
    pub modules: &'a BTreeMap<String, Module>,
    /// The name of the module that exports `provided`, `serve` and `drawing`.
    pub entry: &'a str,
    /// The version of aula.
    pub version: &'a str,
    /// The memory of the computer in bytes. The JavaScript heap of each isolate has the limit that Node has on such a
    /// computer.
    pub memory: u64,
    /// The most time of one step: what the code of the first isolate does from one wait to the next one, or what each
    /// other isolate does for one step. The time in which a step waits, for example for a sentence, does not count.
    pub step: Duration,
    /// What the process keeps from one run to the next. Give each run the same value.
    pub kept: Arc<Kept>,
    /// Stops the run from another thread.
    pub stop: RunStop,
}

/// A JavaScript module of a program.
#[derive(Clone, Debug)]
pub struct Module {
    /// Its source. V8 does not copy a borrowed source of ASCII: all the isolates read it in place.
    pub text: Cow<'static, str>,
    /// What `compile` made of the source. When V8 refuses it, the import of the module throws an error. `None`: V8
    /// compiles the source.
    pub code: Option<Cow<'static, [u8]>>,
}

impl From<String> for Module {
    fn from(text: String) -> Self {
        Self { text: text.into(), code: None }
    }
}

/// Compiles a module with the source `text`, for `Module::code`. The code is the bytecode of V8. V8 takes it only for the
/// same source, and only in a program with the same V8 library, thus for the same system. The features of the CPU
/// do not change it.
///
/// # Errors
///
/// The source has a syntax error.
pub fn compile(text: &str) -> Result<Vec<u8>, RunError> {
    run::compile(text)
}

impl Program<'_> {
    /// Runs `command`: the exit code. The first isolate of the run is on this thread. The other isolates are on their own
    /// threads, and end before it gives the exit code.
    ///
    /// # Errors
    ///
    /// The code throws, it goes over a limit, or another thread stops it.
    pub fn run(&self, command: &Command, host: impl Host + 'static) -> Result<i32, RunError> {
        run::run(self, command, Box::new(host))
    }
}

/// What a run can do outside this process.
pub trait Host {
    /// The environment of the run.
    fn env(&self) -> Env;
    /// Gives the free memory of the machine now. Each thread that starts an isolate asks it.
    fn free_memory(&self) -> FreeMemory;
    /// Writes `text` as it is, with no added newline.
    ///
    /// # Errors
    ///
    /// The write fails.
    fn stdout(&mut self, text: &str) -> io::Result<()>;
    /// As `stdout`, for messages.
    ///
    /// # Errors
    ///
    /// The write fails.
    fn stderr(&mut self, text: &str) -> io::Result<()>;
    /// All the text on stdin, or an empty text when a person can type there.
    ///
    /// # Errors
    ///
    /// The read fails, or this host has no stdin.
    fn stdin(&mut self) -> io::Result<String>;
    /// Installs aula at `version` in `folder` (`aula install`): the lines to print, and an error for each
    /// step that failed. With `dry_run`, it changes nothing and gives what it would do.
    ///
    /// # Errors
    ///
    /// This host does not install.
    fn install(&mut self, folder: &str, version: &str, dry_run: bool) -> io::Result<StepResult>;
    /// Whether the system asked the command to end (`SIGTERM`). From the first call, the signal does not kill the
    /// process: the run ends its work.
    ///
    /// # Errors
    ///
    /// The system refuses it.
    fn stopping(&mut self) -> io::Result<bool>;
    /// The files of the run: `Disk` or `Folders`.
    fn files(&self) -> Arc<dyn Files>;
    /// The files with which aula itself reads and writes the asset cache: the downloads, the speech and the times. The code
    /// of the run does not get them.
    fn cache_files(&self) -> Arc<dyn Files> {
        self.files()
    }
    /// The URLs that the run can send a request to.
    fn may_fetch(&self) -> MayFetch;
    /// The command that starts ffmpeg, with no argument: `Command::new("ffmpeg")` for the one on the
    /// PATH. `aula export` gives the arguments, and with them ffmpeg reads and writes each file that this
    /// process can. So a server that builds code of other people gives an error.
    ///
    /// # Errors
    ///
    /// The code starts no program: `ErrorKind::PermissionDenied`.
    fn ffmpeg(&self) -> io::Result<process::Command>;
    /// The path of the native TypeScript, the program `tsc`, with its `lib.*.d.ts` files in the same folder. It gets the
    /// files of the project only from `Host::files`, so a server gives it too.
    ///
    /// # Errors
    ///
    /// The program is not there.
    fn tsc(&self) -> io::Result<PathBuf>;
}

/// The free memory of the machine now, in bytes.
pub type FreeMemory = Arc<dyn Fn() -> u64 + Send + Sync>;

/// Permits a request to a URL, which has its scheme and its host in lower case, or gives the reason why not. It is asked
/// for the URL of each redirect too.
pub type MayFetch = Arc<dyn Fn(&str) -> Result<(), String> + Send + Sync>;

/// The environment of a run.
#[derive(Clone, Debug, Default)]
pub struct Env {
    /// The current folder.
    pub cwd: String,
    /// The home folder of the person.
    pub home: String,
    /// The folder of the temporary files.
    pub temp: String,
    /// The number of cores that a run can use.
    pub cores: u32,
    /// Whether the output is a terminal.
    pub terminal: bool,
    /// The environment variables.
    pub variables: BTreeMap<String, String>,
    /// The address of the server that builds: the hosted files come from it, and not from the `cloud` of `aula.json`.
    pub cloud: Option<String>,
}

/// Why a run gave no exit code.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RunError {
    /// The code threw an error: its message and its stack.
    Code(String),
    /// The JavaScript heap of an isolate was full, at this limit in bytes.
    Memory(usize),
    /// A step took more time than `Program::step`.
    Step(Duration),
    /// The code of the project wrote more text than this limit in bytes, with `console`.
    Printed(usize),
    /// Another thread stopped the run (`RunStop::stop`).
    Stopped,
}

impl fmt::Display for RunError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Code(error) => f.write_str(error),
            Self::Memory(limit) => {
                write!(f, "error: the code used more than {} MB of JavaScript memory", limit >> 20)
            }
            Self::Step(limit) => write!(
                f,
                "error: a chapter ran for {} s and did not end\n  \
                 fix: look for a loop with no end in the code of the chapter",
                limit.as_secs_f64()
            ),
            Self::Printed(limit) => write!(
                f,
                "error: the code of the project printed more than {} MB with console\n  \
                 fix: remove the call of console that a loop repeats",
                limit >> 20
            ),
            Self::Stopped => f.write_str("the run was stopped"),
        }
    }
}

impl std::error::Error for RunError {}
