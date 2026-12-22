//! The host of the tests: its output is in memory.

use std::any::Any;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::net::SocketAddr;
use std::path::Path;
use std::process::Command;
use std::rc::Rc;
use std::sync::Arc;

use aula_build::{Changed, Env, Files, Host, MayFetch, Requests, Server};
use aula_diagnostic::Diagnostic;
use aula_install::StepResult;

/// What the code wrote.
#[derive(Clone, Debug, Default)]
pub struct Output {
    pub stdout: Rc<RefCell<String>>,
    pub stderr: Rc<RefCell<String>>,
}

pub struct TestHost {
    files: Arc<dyn Files>,
    output: Output,
    lines: Vec<&'static str>,
    pub variables: BTreeMap<String, String>,
    /// The program that is ffmpeg.
    pub ffmpeg: Option<&'static str>,
}

/// A host whose code reaches `files`.
pub fn host(files: impl Files + 'static) -> (TestHost, Output) {
    let output = Output::default();
    (
        TestHost {
            files: Arc::new(files),
            output: output.clone(),
            lines: vec!["é two", "one"],
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
            ffmpeg: None,
        },
        output,
    )
}

impl Host for TestHost {
    fn env(&self) -> Env {
        Env {
            cwd: "/work".to_owned(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            cores: 4,
            terminal: true,
            variables: self.variables.clone(),
        }
    }
    fn free_memory(&self) -> u64 {
        5 << 32
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        self.output.stdout.borrow_mut().push_str(text);
        Ok(())
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        self.output.stderr.borrow_mut().push_str(text);
        Ok(())
    }
    fn read_line(&mut self) -> io::Result<Option<String>> {
        Ok(self.lines.pop().map(str::to_owned))
    }
    fn install(&mut self, folder: &str, version: &str, dry_run: bool) -> io::Result<StepResult> {
        if dry_run {
            return Err(io::Error::other("this host does not install"));
        }
        let failed = Diagnostic::error("no").code("install-failed").hint("do it");
        Ok(StepResult { lines: vec![format!("{folder} {version}")], failed: vec![failed] })
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        self.ffmpeg.map(Command::new).ok_or_else(|| io::ErrorKind::PermissionDenied.into())
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|url| !url.contains("refused"))
    }
    fn listen(&mut self, _: SocketAddr, _: Requests) -> io::Result<Server> {
        Err(io::Error::other("this host does not serve"))
    }
    fn watch(&mut self, _: &Path, _: Changed) -> io::Result<Option<Box<dyn Any>>> {
        Err(io::Error::other("this host does not watch"))
    }
    fn stopped(&mut self, _: Box<dyn FnOnce() + Send>) -> io::Result<()> {
        Err(io::Error::other("no person stops this host"))
    }
}
