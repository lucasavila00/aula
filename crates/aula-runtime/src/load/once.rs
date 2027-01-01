//! The files that the graph reads. It keeps the bytes of code and data, and reads each of these files one time, also when two
//! threads ask at the same time.

use std::collections::HashMap;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use crate::{FileKind, Files, ReadSeek, lock};

/// The bytes of a file, or why there are none.
type Kept = Result<Arc<[u8]>, (ErrorKind, String)>;

/// The files of a run.
pub struct Once {
    files: Arc<dyn Files>,
    /// A module that is no file: its path, and its text.
    written: Option<(PathBuf, String)>,
    /// What each read gave, by the path with no link in it.
    read: Mutex<HashMap<PathBuf, Arc<OnceLock<Kept>>>>,
}

impl Once {
    pub fn new(files: Arc<dyn Files>, written: Option<(PathBuf, String)>) -> Self {
        Self { files, written, read: Mutex::default() }
    }

    fn written(&self, path: &Path) -> Option<&String> {
        self.written.as_ref().filter(|(at, _)| at == path).map(|(_, text)| text)
    }

    /// The bytes of the file `path`, which has no link in it.
    pub fn read(&self, path: &Path) -> io::Result<Arc<[u8]>> {
        if let Some(text) = self.written(path) {
            return Ok(Arc::from(text.as_bytes()));
        }
        let one = Arc::clone(lock(&self.read).entry(path.to_owned()).or_default());
        let read = one.get_or_init(|| {
            let read = self.files.read(path).map(Arc::from);
            read.map_err(|error| (error.kind(), error.to_string()))
        });
        read.clone().map_err(|(kind, text)| io::Error::new(kind, text))
    }

    /// The file `path`, to read it in parts. It keeps no byte.
    pub fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        self.files.open(path)
    }

    /// What is at `path`, and its size. With `follow`, what is after its links.
    pub fn stat(&self, path: &Path, follow: bool) -> io::Result<(FileKind, u64)> {
        match self.written(path) {
            Some(text) => Ok((FileKind::File, text.len() as u64)),
            None => self.files.stat(path, follow),
        }
    }

    /// What is after the links of `path`.
    pub fn kind(&self, path: &Path) -> Option<FileKind> {
        self.stat(path, true).ok().map(|(kind, _)| kind)
    }

    /// The names in the folder `path`.
    pub fn list(&self, path: &Path) -> io::Result<Vec<(String, FileKind)>> {
        self.files.list(path)
    }

    /// The path of `path` with no link in it.
    pub fn real(&self, path: &Path) -> io::Result<PathBuf> {
        if self.written(path).is_some() { Ok(path.to_owned()) } else { self.files.real(path) }
    }
}
