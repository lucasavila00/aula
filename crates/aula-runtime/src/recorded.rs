//! The questions that a tool asked the files, and their answers. A tool that gets each file from aula gives the same result
//! while each question has the same answer. So no file time and no watcher says that a file changed: its bytes do.

use std::collections::HashMap;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use sha2::{Digest, Sha256};

use crate::{Files, Kind};

/// A question to the files.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Question {
    Read(PathBuf),
    List(PathBuf),
    /// With `true`, what is after the links.
    Stat(PathBuf, bool),
    Real(PathBuf),
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Answered {
    /// The SHA-256 of the bytes of a file.
    Bytes([u8; 32]),
    /// The names in a folder, in the order of their text.
    Names(Vec<(String, Kind)>),
    /// What is at a path, and its size.
    Is(Kind, u64),
    /// A path with no link in it.
    Path(PathBuf),
    /// An error, for example of a file that is not there.
    Failed(ErrorKind),
}

impl Answered {
    fn of<T>(answer: &io::Result<T>, value: impl FnOnce(&T) -> Self) -> Self {
        answer.as_ref().map_or_else(|error| Self::Failed(error.kind()), value)
    }

    fn bytes(answer: &io::Result<Vec<u8>>) -> Self {
        Self::of(answer, |bytes| Self::Bytes(Sha256::digest(bytes).into()))
    }

    fn names(answer: &io::Result<Vec<(String, Kind)>>) -> Self {
        Self::of(answer, |names| {
            let mut names = names.clone();
            names.sort_by(|(a, _), (b, _)| a.cmp(b));
            Self::Names(names)
        })
    }

    fn stat(answer: &io::Result<(Kind, u64)>) -> Self {
        Self::of(answer, |(kind, size)| Self::Is(*kind, *size))
    }

    fn real(answer: &io::Result<PathBuf>) -> Self {
        Self::of(answer, |path| Self::Path(path.clone()))
    }
}

impl Question {
    fn ask(&self, files: &dyn Files) -> Answered {
        match self {
            Self::Read(path) => Answered::bytes(&files.read(path)),
            Self::List(path) => Answered::names(&files.list(path)),
            Self::Stat(path, follow) => Answered::stat(&files.stat(path, *follow)),
            Self::Real(path) => Answered::real(&files.real(path)),
        }
    }
}

/// Each question of a tool, and its answer.
#[derive(Clone, Debug, Default)]
pub struct Record(HashMap<Question, Answered>);

impl Record {
    /// Asks `files` each question again: whether each answer is the same.
    pub fn holds(&self, files: &dyn Files) -> bool {
        self.0.iter().all(|(question, answer)| question.ask(files) == *answer)
    }
}

/// Files that write down each question of a tool and its answer.
pub struct Recorded {
    files: Arc<dyn Files>,
    asked: Mutex<Asked>,
}

#[derive(Default)]
struct Asked {
    record: Record,
    /// A question got two different answers: a file changed while the tool worked.
    changed: bool,
}

impl Recorded {
    pub fn new(files: Arc<dyn Files>) -> Self {
        Self { files, asked: Mutex::default() }
    }

    /// The questions until now. `None`: a file changed between two questions, so the result of the tool is of no one state
    /// of the files.
    pub fn record(&self) -> Option<Record> {
        let asked = self.asked.lock().unwrap_or_else(PoisonError::into_inner);
        (!asked.changed).then(|| asked.record.clone())
    }

    fn note(&self, question: Question, answer: Answered) {
        let mut asked = self.asked.lock().unwrap_or_else(PoisonError::into_inner);
        let before = asked.record.0.insert(question, answer.clone());
        asked.changed |= before.is_some_and(|before| before != answer);
    }
}

impl Files for Recorded {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let answer = self.files.read(path);
        self.note(Question::Read(path.to_owned()), Answered::bytes(&answer));
        answer
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        let answer = self.files.list(path);
        self.note(Question::List(path.to_owned()), Answered::names(&answer));
        answer
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let answer = self.files.stat(path, follow);
        self.note(Question::Stat(path.to_owned(), follow), Answered::stat(&answer));
        answer
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        let answer = self.files.real(path);
        self.note(Question::Real(path.to_owned()), Answered::real(&answer));
        answer
    }

    // A tool that writes files has no use for a record.
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        self.files.write(path, bytes)
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        self.files.make_folder(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        self.files.remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        self.files.remove_folder(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.files.rename(from, to)
    }
}
