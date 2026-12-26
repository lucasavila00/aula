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

use aula_command::CommandName;
use aula_diagnostic::Diagnostic;
use aula_runtime::{
    Env, Files, FreeMemory, Host, Kept, MayFetch, Module, Program, RunStop, StepResult,
};

/// The memory of the computer of the tests: the heap of an isolate is soon full.
const MEMORY: u64 = 256 << 20;

/// What a new process keeps.
pub fn new_kept() -> Arc<Kept> {
    Arc::new(Kept::new(4))
}

/// The command of the tests.
pub fn command() -> aula_command::Command {
    aula_command::Command::new(CommandName::Preview)
}

/// The program of `modules`, whose entry is `main.js`. It keeps nothing from another run.
pub fn program(modules: &BTreeMap<String, Module>) -> Program<'_> {
    Program {
        modules,
        entry: "main.js",
        version: "1.0.0",
        memory: MEMORY,
        step: Duration::from_secs(10),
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
    pub variables: BTreeMap<String, String>,
    /// The program `tsc`: that of aula.
    pub tsc: PathBuf,
    /// The program that is ffmpeg.
    pub ffmpeg: Option<&'static str>,
    pub cores: u32,
    pub free: FreeMemory,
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
            stdin: String::new(),
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
            tsc: tsc(),
            ffmpeg: None,
            cores: 4,
            free: Arc::new(|| 5 << 32),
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
            cores: self.cores,
            terminal: true,
            variables: self.variables.clone(),
            cloud: None,
        }
    }
    fn free_memory(&self) -> FreeMemory {
        Arc::clone(&self.free)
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
    fn install(&mut self, folder: &str, version: &str, dry_run: bool) -> io::Result<StepResult> {
        if dry_run {
            return Err(io::Error::other("this host does not install"));
        }
        let failed = Diagnostic::error("no").code("install-failed").hint("do it");
        Ok(StepResult { lines: vec![format!("{folder} {version}")], failed: vec![failed] })
    }
    fn stopping(&mut self) -> io::Result<bool> {
        Ok(false)
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        self.ffmpeg.map(Command::new).ok_or_else(|| io::ErrorKind::PermissionDenied.into())
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        Ok(self.tsc.clone())
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|url| {
            if url.contains("refused") {
                return Err(format!("this run may not fetch {url}"));
            }
            Ok(())
        })
    }
}
