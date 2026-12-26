//! The files that `host.fs` reaches. The caller gives one of two implementations: `Disk` is the disk as
//! a program of the person has it, and `Folders` is some folders and nothing else.
#![expect(clippy::missing_errors_doc, reason = "each error is that of the system")]

use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use cap_std::ambient_authority;
use cap_std::fs::Dir;

/// The functions of `host.fs`. The threads that draw use them too.
pub trait Files: Send + Sync {
    /// The bytes of the file `path`.
    fn read(&self, path: &Path) -> io::Result<Vec<u8>>;
    /// Writes the file `path`, new or in place of its bytes.
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()>;
    /// The names in the folder `path`, in any order.
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>>;
    /// What is at `path`, and its size. With `follow`, what is after its links: never a link.
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)>;
    /// Makes the folder `path` and those above it that are not there.
    fn make_folder(&self, path: &Path) -> io::Result<()>;
    /// Removes the file or the link `path`.
    fn remove_file(&self, path: &Path) -> io::Result<()>;
    /// Removes the folder `path` and all that is in it.
    fn remove_folder(&self, path: &Path) -> io::Result<()>;
    /// Moves `from` to `to`.
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    /// The path of `path` with no link in it.
    fn real(&self, path: &Path) -> io::Result<PathBuf>;
}

/// What is at a path.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// A file, or another thing that is no folder and no link.
    File,
    /// A folder.
    Folder,
    /// A symbolic link.
    Link,
}

impl Kind {
    fn new(link: bool, folder: bool) -> Self {
        match (link, folder) {
            (true, _) => Self::Link,
            (false, true) => Self::Folder,
            (false, false) => Self::File,
        }
    }
}

/// The names and the kinds of the entries of a folder: `std` and cap-std have the same functions with
/// other types.
macro_rules! entries {
    ($entries:expr) => {
        $entries
            .map(|entry| {
                let entry = entry?;
                let kind = entry.file_type()?;
                let name = entry.file_name().to_string_lossy().into_owned();
                Ok((name, Kind::new(kind.is_symlink(), kind.is_dir())))
            })
            .collect()
    };
}

/// The whole disk, with the rights of this process.
#[derive(Clone, Copy, Debug, Default)]
pub struct Disk {
    /// The rights that a new file or folder does not get, more than those of the umask of this process. A process that
    /// works for one person has 0 here. The daemon has the umask 0, and the one of each client is here.
    pub umask: u32,
}

impl Files for Disk {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        std::fs::read(path)
    }
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        let mut open = std::fs::OpenOptions::new();
        open.write(true).create(true).truncate(true).mode(0o666 & !self.umask);
        open.open(path)?.write_all(bytes)
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        entries!(std::fs::read_dir(path)?)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let found = if follow { path.metadata() } else { path.symlink_metadata() }?;
        Ok((Kind::new(found.is_symlink(), found.is_dir()), found.len()))
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        std::fs::DirBuilder::new().recursive(true).mode(0o777 & !self.umask).create(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        std::fs::remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        std::fs::remove_dir_all(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        std::fs::rename(from, to)
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        path.canonicalize()
    }
}

/// Open folders: the code reaches the files in them, and no other file. cap-std resolves each path from
/// an open folder, and it refuses a path that leaves the folder through `..` or a link. It follows a
/// link only when its target is relative.
#[derive(Debug)]
pub struct Folders(Vec<(PathBuf, Dir)>);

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
}

impl Files for Folders {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let (_, folder, path) = self.find(path)?;
        folder.read(path)
    }
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.write(path, bytes)
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        let (_, folder, path) = self.find(path)?;
        entries!(folder.read_dir(path)?)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let (_, folder, path) = self.find(path)?;
        let found = if follow { folder.metadata(path) } else { folder.symlink_metadata(path) }?;
        Ok((Kind::new(found.is_symlink(), found.is_dir()), found.len()))
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.create_dir_all(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        let (_, folder, path) = self.find(path)?;
        folder.remove_dir_all(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        let (_, from_folder, from) = self.find(from)?;
        let (_, to_folder, to) = self.find(to)?;
        from_folder.rename(from, to_folder, to)
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        let (root, folder, path) = self.find(path)?;
        let real = folder.canonicalize(path)?;
        Ok(if real == Path::new(".") { root.to_owned() } else { root.join(real) })
    }
}
