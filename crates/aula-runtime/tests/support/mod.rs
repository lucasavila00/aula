//! The program and the host of the tests: the output is in memory.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::Sender;
use std::time::Duration;

use aula_runtime::{Env, Files, Host, Kept, MayFetch, Module, Program, RunStop, StartFfmpeg};

/// The memory of the computer of the tests: the heap of an isolate is soon full.
const MEMORY: u64 = 256 << 20;

/// What a new process keeps.
pub fn new_kept() -> Arc<Kept> {
    kept(4, 16 << 30)
}

/// What a process keeps on a computer with `cores` cores, for a process with at most `memory` bytes.
pub fn kept(cores: u32, memory: u64) -> Arc<Kept> {
    Arc::new(Kept::new(cores, memory))
}

/// The program of `modules`, whose entry is `main.js`. It keeps nothing from another run.
pub fn program(modules: &BTreeMap<String, Module>) -> Program<'_> {
    Program {
        modules,
        entry: "main.js",
        version: "1.0.0",
        build_id: "0123",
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
    pub cache: PathBuf,
    pub extra_certificates: Option<PathBuf>,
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
            cache: "/home/a/cache".into(),
            extra_certificates: None,
            tsc: tsc(),
            wrote: None,
        },
        output,
    )
}

/// The native TypeScript next to the aula program of this checkout.
fn tsc() -> PathBuf {
    let tsc = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/typescript/tsc");
    assert!(tsc.exists(), "run `pnpm build:aula`");
    tsc
}

impl Host for TestHost {
    fn env(&self) -> Env {
        Env {
            cwd: self.cwd.clone(),
            temp: "/tmp".to_owned(),
            cache: self.cache.clone(),
            config: "/home/a/config.jsonc".into(),
            extra_certificates: self.extra_certificates.clone(),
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
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn ffmpeg(&self) -> StartFfmpeg {
        Arc::new(|| Err(io::ErrorKind::PermissionDenied.into()))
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
