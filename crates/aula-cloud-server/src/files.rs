//! The files that builds and players keep: `<volume>/files/<key>`. The keys are those of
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

/// The file store of the volume. Its functions block their thread.
#[derive(Clone)]
#[cfg_attr(not(test), expect(dead_code, reason = "the stored sites, players and narration use it"))]
pub struct Files {
    folder: PathBuf,
    /// The files that are being written: on the same disk, so that a move is one step.
    pending: PathBuf,
}

#[cfg_attr(not(test), expect(dead_code, reason = "the stored sites, players and narration use it"))]
impl Files {
    /// The file store of `volume`. It deletes what a crash left half written.
    pub fn open(volume: &Path) -> io::Result<Self> {
        let pending = volume.join("tmp");
        if pending.exists() {
            fs::remove_dir_all(&pending)?;
        }
        fs::create_dir_all(&pending)?;
        let folder = volume.join("files");
        fs::create_dir_all(&folder)?;
        Ok(Self { folder, pending })
    }

    /// Writes the file `key`. If there is one, it stays: the first write wins.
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
        let volume = tempfile::tempdir().unwrap();
        let files = Files::open(volume.path()).unwrap();
        let read = |key| {
            let mut text = String::new();
            files.read(key).unwrap()?.read_to_string(&mut text).unwrap();
            Some(text)
        };
        assert_eq!(read("npm/1.0.0/a.js"), None);
        files.write("npm/1.0.0/a.js", b"first").unwrap();
        files.write("npm/1.0.0/a.js", b"second").unwrap();
        assert_eq!(read("npm/1.0.0/a.js").as_deref(), Some("first"));
        assert_eq!(fs::read_dir(volume.path().join("tmp")).unwrap().count(), 0);

        fs::write(volume.path().join("aula-cloud.sqlite"), "").unwrap();
        assert_eq!(read("../aula-cloud.sqlite"), None);
        assert!(files.write("../aula-cloud.sqlite", b"other").is_err());
    }
}
