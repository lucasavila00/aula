//! Files with a function that sees each read.

use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use aula_runtime::{FileKind, Files, ReadSeek};

/// `files`, with `read`, which gets the path of each file before its read.
pub struct Seen<F, R> {
    pub files: F,
    pub read: R,
}

impl<F: Files, R: Fn(&Path) + Send + Sync> Files for Seen<F, R> {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        (self.read)(path);
        self.files.read(path)
    }
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        (self.read)(path);
        self.files.open(path)
    }
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>> {
        self.files.create(path)
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, FileKind)>> {
        self.files.list(path)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(FileKind, u64)> {
        self.files.stat(path, follow)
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
    fn mark_used(&self, path: &Path) -> io::Result<()> {
        self.files.mark_used(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.files.rename(from, to)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        self.files.lock(path)
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        self.files.real(path)
    }
}
