//! The host of the tests: its output is in memory.

use std::cell::RefCell;
use std::io;
use std::path::Path;
use std::rc::Rc;

use aula_build::{Env, Folders, Host};

/// What the code wrote.
#[derive(Clone, Debug, Default)]
pub struct Output {
    pub stdout: Rc<RefCell<String>>,
    pub stderr: Rc<RefCell<String>>,
}

pub struct TestHost {
    folders: Folders,
    output: Output,
    lines: Vec<&'static str>,
}

/// A host whose code reaches the folders `roots`.
pub fn host(roots: &[&Path]) -> (TestHost, Output) {
    let folders = Folders::open(roots).expect("the folders open");
    let output = Output::default();
    (TestHost { folders, output: output.clone(), lines: vec!["é two", "one"] }, output)
}

impl Host for TestHost {
    fn env(&self) -> Env {
        Env {
            cwd: "/work".to_owned(),
            home: "/home/a".to_owned(),
            temp: "/tmp".to_owned(),
            cores: 4,
            terminal: true,
            variables: [("NAME".to_owned(), "é".to_owned())].into(),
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
    fn folders(&self) -> &Folders {
        &self.folders
    }
}
