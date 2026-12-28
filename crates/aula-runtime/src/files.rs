//! The files that a run reaches. The caller gives one of two implementations: `Disk` is the disk as
//! a program of the person has it, and `Folders` is some folders and nothing else.
#![expect(clippy::missing_errors_doc, reason = "each error is that of the system")]

use std::fs::File;
use std::io::{self, ErrorKind, Read, Seek, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use cached_dag::{LockFiles, take_lock};
use cap_std::ambient_authority;
use cap_std::fs::Dir;

/// A file that is read in parts, from any place in it.
pub trait ReadSeek: Read + Seek {}

impl<T: Read + Seek> ReadSeek for T {}

/// The files of a run. All its threads use them.
pub trait Files: Send + Sync {
    /// The bytes of the file `path`.
    fn read(&self, path: &Path) -> io::Result<Vec<u8>>;
    /// The file `path`, to read it in parts.
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>>;
    /// The file `path`, new or with no bytes, to write it in parts.
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>>;
    /// Writes the file `path`, new or in place of its bytes.
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        self.create(path)?.write_all(bytes)
    }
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
    /// Sets the modified time of the file `path` to now when it is older than one day, so that the cleaning of the asset
    /// cache keeps the file. It stays as it is when this process cannot change the file: that is no error.
    fn mark_used(&self, path: &Path) -> io::Result<()>;
    /// Moves `from` to `to`.
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()>;
    /// Opens the file `path` to write it, new when it is not there, and takes its lock. `None`: another program or thread has the
    /// lock, or it moved or removed the file at this moment. The drop of the file gives the lock back.
    fn lock(&self, path: &Path) -> io::Result<Option<File>>;
    /// The path of `path` with no link in it.
    fn real(&self, path: &Path) -> io::Result<PathBuf>;
}

/// The files of a run, for the lock of a kept result.
struct LockFilesOfRun(Arc<dyn Files>);

impl LockFiles for LockFilesOfRun {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        self.0.read(path)
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        self.0.make_folder(path)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        self.0.lock(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.0.rename(from, to)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        self.0.remove_file(path)
    }
}

/// `files`, as `cached-dag` uses them.
pub fn lock_files(files: &Arc<dyn Files>) -> Arc<dyn LockFiles> {
    Arc::new(LockFilesOfRun(Arc::clone(files)))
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

/// A modified time of the last day says enough: the cleaning of the asset cache keeps a file for 2 days after its last
/// use. A look at a time costs less than a new time.
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// Sets the modified time of `file` to now when it is older than one day and this process can change the file.
fn mark(file: &File) -> io::Result<()> {
    let now = SystemTime::now();
    if now.duration_since(file.metadata()?.modified()?).is_ok_and(|age| age < DAY) {
        return Ok(());
    }
    match file.set_modified(now) {
        Err(error)
            if [ErrorKind::PermissionDenied, ErrorKind::ReadOnlyFilesystem]
                .contains(&error.kind()) =>
        {
            Ok(())
        }
        done => done,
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
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        Ok(Box::new(File::open(path)?))
    }
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>> {
        let mut open = std::fs::OpenOptions::new();
        open.write(true).create(true).truncate(true).mode(0o666 & !self.umask);
        Ok(Box::new(open.open(path)?))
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
    fn mark_used(&self, path: &Path) -> io::Result<()> {
        mark(&File::open(path)?)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        std::fs::rename(from, to)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        let mut open = std::fs::OpenOptions::new();
        open.write(true).create(true).truncate(false).mode(0o666 & !self.umask);
        take_lock(open.open(path)?, || path.metadata().map(|at| (at.dev(), at.ino())))
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        path.canonicalize()
    }
}

/// Open folders: the code reaches the files in them, and no other file. cap-std resolves each path from
/// an open folder, and it refuses a path that leaves the folder through `..` or a link. It follows a
/// link only when its target is relative.
#[derive(Debug)]
pub struct Folders(Vec<Root>);

/// One of the open folders.
#[derive(Debug)]
struct Root {
    path: PathBuf,
    folder: Dir,
    /// Whether the code changes the files in it.
    writes: bool,
}

impl Root {
    fn open(path: &Path, writes: bool) -> io::Result<Self> {
        let path = path.canonicalize()?;
        let folder = Dir::open_ambient_dir(&path, ambient_authority())?;
        Ok(Self { path, folder, writes })
    }
}

fn refused(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message.into())
}

impl Folders {
    /// Opens the folders `roots`. The code names a file by the real path of its folder
    /// (`std::fs::canonicalize`).
    ///
    /// # Errors
    ///
    /// A folder does not open.
    pub fn open<P: AsRef<Path>>(roots: impl IntoIterator<Item = P>) -> io::Result<Self> {
        roots
            .into_iter()
            .map(|root| Root::open(root.as_ref(), true))
            .collect::<io::Result<_>>()
            .map(Self)
    }

    /// Adds the folder `root`, whose files the code reads and does not change. No other folder has it in it, and it has no
    /// other folder in it: each file thus has one rule, whatever its path.
    ///
    /// # Errors
    ///
    /// The folder does not open, or it shares files with another one.
    pub fn and_read(mut self, root: &Path) -> io::Result<Self> {
        let read = Root::open(root, false)?;
        let shares =
            |one: &&Root| one.path.starts_with(&read.path) || read.path.starts_with(&one.path);
        if let Some(Root { path, .. }) = self.0.iter().find(shares) {
            let (path, read) = (path.display(), read.path.display());
            return Err(refused(format!(
                "the command changes the files of {path}, and only reads those of {read}: the two folders must be separate"
            )));
        }
        self.0.push(read);
        Ok(self)
    }

    /// The folder that has `path`, and the path in it.
    fn find<'a>(&self, path: &'a Path) -> io::Result<(&Root, &'a Path)> {
        self.0
            .iter()
            .filter_map(|root| Some((root, path.strip_prefix(&root.path).ok()?)))
            .min_by_key(|(_, rest)| rest.as_os_str().len())
            .map(|(root, rest)| {
                (root, if rest.as_os_str().is_empty() { Path::new(".") } else { rest })
            })
            .ok_or_else(|| refused("the path is outside the folders of the run"))
    }

    /// The folder that has `path`, and the path in it, for the code that reads it.
    fn read_in<'a>(&self, path: &'a Path) -> io::Result<(&Dir, &'a Path)> {
        self.find(path).map(|(root, path)| (&root.folder, path))
    }

    /// The same for the code that changes it.
    fn change_in<'a>(&self, path: &'a Path) -> io::Result<(&Dir, &'a Path)> {
        let (root, path) = self.find(path)?;
        if root.writes {
            Ok((&root.folder, path))
        } else {
            Err(refused("the run only reads this folder"))
        }
    }
}

impl Files for Folders {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let (folder, path) = self.read_in(path)?;
        folder.read(path)
    }
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        let (folder, path) = self.read_in(path)?;
        Ok(Box::new(folder.open(path)?))
    }
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>> {
        let (folder, path) = self.change_in(path)?;
        Ok(Box::new(folder.create(path)?))
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        let (folder, path) = self.read_in(path)?;
        entries!(folder.read_dir(path)?)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let (folder, path) = self.read_in(path)?;
        let found = if follow { folder.metadata(path) } else { folder.symlink_metadata(path) }?;
        Ok((Kind::new(found.is_symlink(), found.is_dir()), found.len()))
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        let (folder, path) = self.change_in(path)?;
        folder.create_dir_all(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        let (folder, path) = self.change_in(path)?;
        folder.remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        let (folder, path) = self.change_in(path)?;
        folder.remove_dir_all(path)
    }
    fn mark_used(&self, path: &Path) -> io::Result<()> {
        let (folder, path) = self.change_in(path)?;
        mark(&folder.open(path)?.into_std())
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        let (from_folder, from) = self.change_in(from)?;
        let (to_folder, to) = self.change_in(to)?;
        from_folder.rename(from, to_folder, to)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        let (folder, path) = self.change_in(path)?;
        let mut open = cap_std::fs::OpenOptions::new();
        let file = folder.open_with(path, open.write(true).create(true).truncate(false))?;
        take_lock(file.into_std(), || {
            let at = folder.metadata(path)?;
            Ok((cap_std::fs::MetadataExt::dev(&at), cap_std::fs::MetadataExt::ino(&at)))
        })
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        let (root, path) = self.find(path)?;
        let real = root.folder.canonicalize(path)?;
        Ok(if real == Path::new(".") { root.path.clone() } else { root.path.join(real) })
    }
}

#[cfg(test)]
mod tests {
    use std::pin::pin;

    use cached_dag::{Claim, Error, claim};
    use futures_util::FutureExt;

    use super::*;
    use crate::outside::new_runtime;

    /// Two owners of the files open them each for itself, as two programs do.
    #[test]
    fn a_result_has_one_lock_on_the_disk_and_in_open_folders() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let disk = || Arc::new(Disk::default()) as Arc<dyn Files>;
        let folders = || Arc::new(Folders::open([&root]).unwrap()) as Arc<dyn Files>;
        let runtime = new_runtime().map_err(|failure| failure.message).unwrap();
        for (name, files) in [("disk", &disk as &dyn Fn() -> _), ("folders", &folders)] {
            let path = root.join(name).join("a");
            let (one, other) = (lock_files(&files()), lock_files(&files()));
            let turn = || async { Ok::<_, Error>(()) };
            runtime.block_on(async {
                let Claim::Own(making, ()) = claim(&one, &path, turn).await.unwrap() else {
                    panic!("no one has it")
                };
                let mut waits = pin!(claim(&other, &path, turn));
                assert!((&mut waits).now_or_never().is_none());
                making.keep(b"a").unwrap();
                assert!(matches!(waits.await.unwrap(), Claim::Here(bytes) if bytes == b"a"));
            });
            assert_eq!(std::fs::read_dir(root.join(name)).unwrap().count(), 1);
        }
    }
}
