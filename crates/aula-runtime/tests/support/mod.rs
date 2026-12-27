//! The program and the host of the tests: the output is in memory.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::Sender;
use std::time::Duration;

use aula_command::BuildStep;
use aula_runtime::{Env, Files, Host, Kept, MayFetch, Memory, MemoryNow, Module, Program, RunStop};

/// The memory of the computer of the tests: the heap of an isolate is soon full.
const MEMORY: u64 = 256 << 20;

/// What a new process keeps.
pub fn new_kept() -> Arc<Kept> {
    kept(4, 16 << 30)
}

/// What a process keeps on a computer with `cores` cores and `free` bytes of free memory.
pub fn kept(cores: u32, free: u64) -> Arc<Kept> {
    let now = Box::new(move || MemoryNow { free, own: 0 });
    Arc::new(Kept::new(cores, Memory { all: 16 << 30, now }))
}

/// The program of `modules`, whose entry is `main.js`. It keeps nothing from another run.
pub fn program(modules: &BTreeMap<String, Module>) -> Program<'_> {
    Program {
        modules,
        entry: "main.js",
        version: "1.0.0",
        memory: MEMORY,
        step: Duration::from_secs(10),
        speech_requests_at_once: 8.try_into().unwrap(),
        kept: new_kept(),
        stop: RunStop::default(),
    }
}

/// What the code wrote.
#[derive(Clone, Debug, Default)]
pub struct Output {
    pub stdout: Rc<RefCell<String>>,
    pub stderr: Rc<RefCell<String>>,
}

pub struct TestHost {
    files: Arc<dyn Files>,
    output: Output,
    pub cwd: String,
    pub stdin: String,
    /// The server of the hosted files. With none, the run gets no hosted file.
    pub cloud: Option<String>,
    pub variables: BTreeMap<String, String>,
    /// The program `tsc`: that of aula.
    pub tsc: PathBuf,
    /// Gets a message when the code writes to stdout.
    pub wrote: Option<Sender<()>>,
}

/// A host whose code reaches `files`.
pub fn host(files: impl Files + 'static) -> (TestHost, Output) {
    let output = Output::default();
    (
        TestHost {
            files: Arc::new(files),
            output: output.clone(),
            cwd: "/work".to_owned(),
            stdin: "export {};".to_owned(),
            cloud: None,
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
            tsc: tsc(),
            wrote: None,
        },
        output,
    )
}

/// The native TypeScript of aula, from npm.
fn tsc() -> PathBuf {
    let os = if cfg!(target_os = "macos") { "darwin" } else { "linux" };
    let cpu = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    Path::new(env!("CARGO_MANIFEST_DIR")).join(format!(
        "../../packages/aula-cli/node_modules/@typescript/typescript-{os}-{cpu}/lib/tsc"
    ))
}

impl Host for TestHost {
    fn env(&self) -> Env {
        Env {
            cwd: self.cwd.clone(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            terminal: true,
            variables: self.variables.clone(),
            cloud: self.cloud.clone(),
        }
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        self.output.stdout.borrow_mut().push_str(text);
        if let Some(wrote) = &self.wrote {
            wrote.send(()).map_err(io::Error::other)?;
        }
        Ok(())
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        self.output.stderr.borrow_mut().push_str(text);
        Ok(())
    }
    fn stdin(&mut self) -> io::Result<String> {
        Ok(self.stdin.clone())
    }
    fn begins(&mut self, _: BuildStep) -> io::Result<()> {
        Ok(())
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Ok(self.tsc.clone())
    }
    fn may_fetch(&self) -> MayFetch {
        let no_files = self.cloud.is_none();
        Arc::new(move |url| {
            if url.contains("refused") || no_files && url.contains("/aula-cdn/") {
                return Err(format!("this run may not fetch {url}"));
            }
            Ok(())
        })
    }
}
