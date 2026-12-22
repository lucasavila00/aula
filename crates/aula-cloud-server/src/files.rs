//! The files that builds and players keep: `files/<key>` of the volume `builds`. The keys are those of
//! `docs/contracts/stored-data.md`. A file is written one time and never changes (ADR 33).

use std::fs::{self, File};
use std::io::{self, Write as _};
use std::path::{Component, Path, PathBuf};

use tempfile::NamedTempFile;

/// The path of the file `name` in `folder`, or `None` when it is not in the folder. A name can come
/// from a URL.
pub fn inside(folder: &Path, name: &str) -> Option<PathBuf> {
    let name = Path::new(name);
    let inside = name.components().all(|part| matches!(part, Component::Normal(_)));
    inside.then(|| folder.join(name))
}

/// The file store. Its functions block their thread.
#[derive(Clone)]
#[cfg_attr(not(test), expect(dead_code, reason = "the stored sites, players and narration use it"))]
pub struct Files {
    folder: PathBuf,
    /// The files that are being written: on the same disk, so that a move is one step.
    pending: PathBuf,
}

impl Files {
    /// The file store in the folder `builds`. It deletes what a crash left half written.
    pub fn open(builds: &Path) -> io::Result<Self> {
        let pending = builds.join("tmp");
        if pending.exists() {
            fs::remove_dir_all(&pending)?;
        }
        fs::create_dir_all(&pending)?;
        let folder = builds.join("files");
        fs::create_dir_all(&folder)?;
        Ok(Self { folder, pending })
    }

    /// Writes the file `key`. If there is one, it stays: the first write wins.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "the stored sites, players and narration use it")
    )]
    pub fn write(&self, key: &str, bytes: &[u8]) -> io::Result<()> {
        let path = inside(&self.folder, key).ok_or(io::ErrorKind::InvalidInput)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut file = NamedTempFile::new_in(&self.pending)?;
        file.write_all(bytes)?;
        file.as_file().sync_all()?;
        match file.persist_noclobber(path) {
            Err(error) if error.error.kind() != io::ErrorKind::AlreadyExists => Err(error.error),
            _ => Ok(()),
        }
    }

    /// The file `key`, or `None` when there is none.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "the stored sites, players and narration use it")
    )]
    pub fn read(&self, key: &str) -> io::Result<Option<File>> {
        let Some(path) = inside(&self.folder, key) else { return Ok(None) };
        match File::open(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            file => file.map(Some),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Read as _;

    use super::*;

    #[test]
    fn a_file_is_written_one_time() {
        let builds = tempfile::tempdir().unwrap();
        let files = Files::open(builds.path()).unwrap();
        let read = |key| {
            let mut text = String::new();
            files.read(key).unwrap()?.read_to_string(&mut text).unwrap();
            Some(text)
        };
        assert_eq!(read("npm/1.0.0/a.js"), None);
        files.write("npm/1.0.0/a.js", b"first").unwrap();
        files.write("npm/1.0.0/a.js", b"second").unwrap();
        assert_eq!(read("npm/1.0.0/a.js").as_deref(), Some("first"));
        assert_eq!(fs::read_dir(builds.path().join("tmp")).unwrap().count(), 0);

        fs::write(builds.path().join("other"), "").unwrap();
        assert_eq!(read("../other"), None);
        assert!(files.write("../other", b"other").is_err());
    }
}
