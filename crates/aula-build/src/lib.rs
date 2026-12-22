//! The build host of aula: runs the JavaScript and WebAssembly of a build in a V8 isolate.
//!
//! aula ships its build as code: JavaScript modules, and the WebAssembly that they load. This crate
//! runs that code for the `aula` command and for the aula-cloud server, with no Node. It knows no
//! version and no rule of aula: a caller gives the modules, the name of an exported function and
//! the files, and gets files back.
//!
//! ```no_run
//! use std::collections::BTreeMap;
//! use std::time::Duration;
//!
//! let modules = BTreeMap::from([(
//!     "main.js".to_owned(),
//!     "export const build = (files) => new Map([['copy', files.get('a')]])".to_owned(),
//! )]);
//! let build = aula_build::Build {
//!     modules: &modules,
//!     entry: "main.js",
//!     function: "build",
//!     memory: 2 << 30,
//!     time: Duration::from_secs(60),
//! };
//! let files = BTreeMap::from([("a".to_owned(), vec![1, 2, 3])]);
//! let made = build.run(files, |line| eprintln!("{line}"))?;
//! assert_eq!(made["copy"], [1, 2, 3]);
//! # Ok::<(), aula_build::BuildError>(())
//! ```
//!
//! ## What the code can use
//!
//! JavaScript, WebAssembly, and these functions: `console`, `TextEncoder`, `TextDecoder` (UTF-8 and UTF-16),
//! `URL` (read-only), `performance.now`, `setTimeout`, `clearTimeout`, `queueMicrotask` and
//! `crypto.getRandomValues`. The isolate has no function that reaches a file, the network, a process
//! or the environment, so there is nothing to switch off. An import finds only the modules of the
//! caller: any other import is an error that names it.
//!
//! The exported function gets the files and one object, with the function `importModule(url, source)`.
//! It runs a module that the code made, and gives a promise of its exports:
//!
//! ```js
//! const texts = { "file:///made/a.js": "import { b } from './b.js'; export const a = b;", … };
//! const { a } = await importModule("file:///made/a.js", (url) => texts[url]);
//! ```
//!
//! `source` gives the text of the module and of each module that it imports, `import()` too. A module
//! that is already loaded, or that the caller gave, keeps its text: the made code and the code of the
//! caller then share it.
//!
//! ## The two limits
//!
//! | Limit | What it counts |
//! | --- | --- |
//! | `memory` | The JavaScript heap, the array buffers and the WebAssembly memories |
//! | `time` | The time since the start of the run |
//!
//! A run that goes over a limit ends with an error, and the host continues. The limits are for a build
//! that has a defect. They are not a wall against code that attacks the host:
//!
//! - The host looks each 10 ms, and only between two steps of the code. One call of a built-in function
//!   on a very large value can go over the two limits before it ends.
//! - V8 stops the process, and not only the isolate, when code asks for an array over its largest size
//!   (`split("")` on a text of 268 million characters). Node does the same.
//! - A `SharedArrayBuffer` is not counted.
//!
//! So a server that builds code of other people runs each build in its own process, with a memory limit
//! of the system, and kills the process at the deadline.
//!
//! ## Work on this crate
//!
//! `pnpm test build-host` runs the tests. It needs `pnpm install`: the tests compare the frames and the
//! speech of the isolate with those of the Node CLI. Cargo downloads the prebuilt library of V8
//! (40 MB) on the first build.

mod limits;
mod modules;
mod platform;
mod run;
mod web;

use std::collections::BTreeMap;
use std::fmt;
use std::time::Duration;

/// Files by path: what a build reads, and what it makes.
pub type Files = BTreeMap<String, Vec<u8>>;

/// One build: the code, the function that it runs, and its limits.
#[derive(Clone, Copy, Debug)]
pub struct Build<'a> {
    /// The source of each JavaScript module by its name, a path such as `chunks/a.js`. The URL of
    /// a module is `file:///<name>`. An import is a path from the importing module (`./a.js`) or a URL.
    pub modules: &'a BTreeMap<String, String>,
    /// The name of the module that exports the function.
    pub entry: &'a str,
    /// The name of the exported function: it takes a `Map` of the files (`Uint8Array` by path) and
    /// the object of `importModule`, and gives a `Map` of the files that it makes, or a promise of it.
    pub function: &'a str,
    /// The most memory in bytes.
    pub memory: usize,
    /// The most time.
    pub time: Duration,
}

impl Build<'_> {
    /// Runs the function with `files` in a new isolate, on this thread. `log` gets each line that the
    /// code writes to `console`.
    ///
    /// # Errors
    ///
    /// The code throws, or it goes over a limit.
    pub fn run(&self, files: Files, log: impl FnMut(&str) + 'static) -> Result<Files, BuildError> {
        run::run(self, files, Box::new(log))
    }
}

/// Why a build gave no files.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BuildError {
    /// The code threw an error: its message and its stack.
    Code(String),
    /// The build used more memory than its limit, in bytes.
    Memory(usize),
    /// The build took more time than its limit.
    Time(Duration),
}

impl fmt::Display for BuildError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Code(error) => f.write_str(error),
            Self::Memory(limit) => {
                write!(f, "the build used more than its {} MB of memory", limit >> 20)
            }
            Self::Time(limit) => write!(f, "the build took more than its {limit:?}"),
        }
    }
}

impl std::error::Error for BuildError {}
