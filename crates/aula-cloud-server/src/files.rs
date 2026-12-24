//! The files that builds and players keep: `<videoFilesFolderName>/<key>` of the folder `data`. The keys are those of
//! `docs/contracts/stored-data.md`. A file is written one time and never changes (ADR 46).

use std::fs::{self, File};
use std::io::{self, Write as _};
use std::path::{Component, Path, PathBuf};

use tempfile::{NamedTempFile, TempDir, TempPath};

/// The path of the file `name` in `folder`, or `None` when it is not in the folder. A name can come
/// from a URL.
pub fn inside(folder: &Path, name: &str) -> Option<PathBuf> {
    let name = Path::new(name);
    let inside = name.components().all(|part| matches!(part, Component::Normal(_)));
    inside.then(|| folder.join(name))
}

/// Makes the folder `folder` with nothing in it.
pub fn empty(folder: &Path) -> io::Result<()> {
    if folder.exists() {
        fs::remove_dir_all(folder)?;
    }
    fs::create_dir_all(folder)
}

/// The file store. Its functions block their thread.
#[derive(Clone)]
pub struct Files {
    folder: PathBuf,
    /// The files that are being written: on the same disk, so that a move is one step.
    pending: PathBuf,
}

impl Files {
    /// The file store in `folder`. `pending` is a folder on the same disk: this deletes what a crash
    /// left half written there.
    pub fn open(folder: PathBuf, pending: PathBuf) -> io::Result<Self> {
        empty(&pending)?;
        fs::create_dir_all(&folder)?;
        Ok(Self { folder, pending })
    }

    /// A new empty folder on the disk of the store, for a file that `keep` moves.
    pub fn work(&self) -> io::Result<TempDir> {
        TempDir::new_in(&self.pending)
    }

    /// Moves `file`, on the disk of the store, to the file `key`. If there is one, it stays: the first
    /// write wins.
    pub fn keep(&self, key: &str, file: TempPath) -> io::Result<()> {
        let path = inside(&self.folder, key).ok_or(io::ErrorKind::InvalidInput)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        File::open(&file)?.sync_all()?;
        match file.persist_noclobber(path) {
            Err(error) if error.error.kind() != io::ErrorKind::AlreadyExists => Err(error.error),
            _ => Ok(()),
        }
    }

    /// Writes the file `key`. If there is one, it stays: the first write wins.
    pub fn write(&self, key: &str, bytes: &[u8]) -> io::Result<()> {
        let mut file = NamedTempFile::new_in(&self.pending)?;
        file.write_all(bytes)?;
        self.keep(key, file.into_temp_path())
    }

    /// Whether the store has the file `key`.
    pub fn has(&self, key: &str) -> bool {
        inside(&self.folder, key).is_some_and(|path| path.is_file())
    }

    /// The file `key`, or `None` when there is none. A key can come from a URL.
    pub fn read(&self, key: &str) -> io::Result<Option<File>> {
        match inside(&self.folder, key).filter(|path| path.is_file()) {
            Some(path) => File::open(path).map(Some),
            None => Ok(None),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Read as _;

    use super::*;

    #[test]
    fn a_file_is_written_one_time() {
        let data = tempfile::tempdir().unwrap();
        let files = Files::open(data.path().join("video-files"), data.path().join("tmp")).unwrap();
        let read = |key| {
            let mut text = String::new();
            files.read(key).unwrap()?.read_to_string(&mut text).unwrap();
            Some(text)
        };
        assert_eq!(read("npm/1.0.0/a.js"), None);
        files.write("npm/1.0.0/a.js", b"first").unwrap();
        files.write("npm/1.0.0/a.js", b"second").unwrap();
        assert_eq!(read("npm/1.0.0/a.js").as_deref(), Some("first"));
        assert_eq!(fs::read_dir(data.path().join("tmp")).unwrap().count(), 0);

        fs::write(data.path().join("other"), "").unwrap();
        assert_eq!(read("../other"), None);
        assert!(files.write("../other", b"other").is_err());
    }
}
