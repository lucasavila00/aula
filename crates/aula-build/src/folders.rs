//! The files that the code reaches: those in the folders of the caller. cap-std resolves each path
//! from an open folder, and it refuses a path that leaves the folder.

use std::io;
use std::path::{Path, PathBuf};

use cap_std::ambient_authority;
use cap_std::fs::{Dir, FileType};

/// Open folders: `host.fs` works in them and nowhere else.
#[derive(Debug)]
pub struct Folders(Vec<(PathBuf, Dir)>);

/// What is at a path. A link is not followed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    File,
    Folder,
    Link,
}

impl From<FileType> for Kind {
    fn from(kind: FileType) -> Self {
        if kind.is_symlink() {
            Self::Link
        } else if kind.is_dir() {
            Self::Folder
        } else {
            Self::File
        }
    }
}

impl Folders {
    /// Opens the folders `roots`. The code names a file by the real path of its folder
    /// (`std::fs::canonicalize`).
    ///
    /// # Errors
    ///
    /// A folder does not open.
    pub fn open<P: AsRef<Path>>(roots: impl IntoIterator<Item = P>) -> io::Result<Self> {
        let open = |root: P| {
            let root = root.as_ref().canonicalize()?;
            let folder = Dir::open_ambient_dir(&root, ambient_authority())?;
            Ok((root, folder))
        };
        roots.into_iter().map(open).collect::<io::Result<_>>().map(Self)
    }

    /// The folder that has `path`, and the path in it.
    fn find<'a>(&self, path: &'a Path) -> io::Result<(&Path, &Dir, &'a Path)> {
        self.0
            .iter()
            .filter_map(|(root, folder)| Some((&**root, folder, path.strip_prefix(root).ok()?)))
            .min_by_key(|(_, _, rest)| rest.as_os_str().len())
            .map(|(root, folder, rest)| {
                (root, folder, if rest.as_os_str().is_empty() { Path::new(".") } else { rest })
            })
            .ok_or_else(|| {
                let message = "the path is outside the folders of the run";
                io::Error::new(io::ErrorKind::PermissionDenied, message)
            })
    }

    pub(crate) fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let (_, folder, path) = self.find(path)?;
        folder.read(path)
    }

    pub(crate) fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.write(path, bytes)
    }

    /// What is in the folder `path`, in the order of the names.
    pub(crate) fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        let (_, folder, path) = self.find(path)?;
        let mut all = folder
            .read_dir(path)?
            .map(|entry| {
                let entry = entry?;
                let name = entry.file_name().to_string_lossy().into_owned();
                Ok((name, entry.file_type()?.into()))
            })
            .collect::<io::Result<Vec<(String, Kind)>>>()?;
        all.sort_by(|(a, _), (b, _)| a.cmp(b));
        Ok(all)
    }

    /// What is at `path`, and its size. `None`: nothing is there.
    pub(crate) fn stat(&self, path: &Path) -> io::Result<Option<(Kind, u64)>> {
        let (_, folder, path) = self.find(path)?;
        match folder.symlink_metadata(path) {
            Ok(found) => Ok(Some((found.file_type().into(), found.len()))),
            Err(error) if is_missing(&error) => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Makes the folder `path` and those above it that are not there.
    pub(crate) fn make(&self, path: &Path) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.create_dir_all(path)
    }

    /// Removes the file, the link or the folder with all its files at `path`, if it is there.
    pub(crate) fn remove(&self, path: &Path) -> io::Result<()> {
        let kind = self.stat(path)?;
        let (_, folder, path) = self.find(path)?;
        match kind {
            None => Ok(()),
            Some((Kind::Folder, _)) => folder.remove_dir_all(path),
            Some(_) => folder.remove_file(path),
        }
    }

    pub(crate) fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        let (_, from_folder, from) = self.find(from)?;
        let (_, to_folder, to) = self.find(to)?;
        from_folder.rename(from, to_folder, to)
    }

    /// The path of `path` with no link in it.
    pub(crate) fn real(&self, path: &Path) -> io::Result<PathBuf> {
        let (root, folder, path) = self.find(path)?;
        let real = folder.canonicalize(path)?;
        Ok(if real == Path::new(".") { root.to_owned() } else { root.join(real) })
    }

    /// Makes a link at `path` to the relative path `target`.
    pub(crate) fn link(&self, target: &Path, path: &Path) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.symlink(target, path)
    }
}

/// Whether `error` says that nothing is at the path: a part of it is not there, or is a file.
fn is_missing(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
}
