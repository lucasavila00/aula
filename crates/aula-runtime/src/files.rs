//! The files that a run reaches. The caller gives one of two implementations: `Disk` is the disk as
//! a program of the person has it, and `Folders` is some folders and nothing else.
#![expect(clippy::missing_errors_doc, reason = "each error is that of the system")]

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{self, Cursor, Read, Seek, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use cached_dag::{LockFiles, mark_used, take_lock};
use cap_std::ambient_authority;
use cap_std::fs::Dir;

use crate::Module;
use crate::modules::next_to;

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
        mark_used(&File::open(path)?)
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
            .ok_or_else(|| {
                let cwd = self.0.first().map_or(Path::new(""), |root| &root.path).display();
                refused(format!(
                    "the path is outside the folders of the run: with --isolation sandbox, a command uses only the files in {cwd}
  fix: run it in a folder that has both the project and the output, for example with <out> = out and --project videos"
                ))
            })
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
        mark_used(&folder.open(path)?.into_std())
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

/// The files of aula itself: the JavaScript that runs the code of a project, the WebAssembly and the built pages. The program
/// has them in its memory.
#[derive(Clone, Copy, Debug)]
pub struct Release {
    /// The folder at which a run finds the files. No disk can have a file there: `/dev/null/aula`.
    pub folder: &'static str,
    /// The path of each file from the folder, and its bytes.
    pub files: &'static [(&'static str, &'static [u8])],
    /// The path from the folder of the JavaScript module that exports `provided`, `serve` and `drawing`. The file
    /// `<entry>.code` is what `compile` made of it. With no such file, V8 compiles the module at each start.
    pub entry: &'static str,
}

impl Release {
    /// The path of the module of the program.
    pub(crate) fn entry(&self) -> String {
        format!("{}/{}", self.folder, self.entry)
    }

    /// The module of the program, by its path.
    pub(crate) fn modules(&self) -> io::Result<BTreeMap<String, Module>> {
        let text = self.file(Path::new(self.entry))?;
        let text = str::from_utf8(text).map_err(io::Error::other)?.into();
        let code = self.file(Path::new(&format!("{}.code", self.entry))).ok().map(Into::into);
        Ok([(self.entry(), Module { text, code })].into())
    }

    /// The path of `page`, which starts at the folder of the module of the program.
    pub(crate) fn page(&self, page: &str) -> PathBuf {
        next_to(&self.entry(), page).into()
    }

    /// These files, and `disk` for each path that is not below their folder. A write below the folder goes to `disk`,
    /// which refuses it: the release does not change.
    pub(crate) fn over(self, disk: Arc<dyn Files>) -> Arc<dyn Files> {
        Arc::new(WithRelease { release: self, disk })
    }

    /// The path of `path` from the folder of the release. `None` for a path of the disk.
    fn inside<'a>(&self, path: &'a Path) -> Option<&'a Path> {
        path.strip_prefix(self.folder).ok()
    }

    fn file(&self, path: &Path) -> io::Result<&'static [u8]> {
        let found = self.files.iter().find(|(name, _)| Path::new(name) == path);
        found.map(|(_, bytes)| *bytes).ok_or_else(not_there)
    }

    /// The entries of the folder `path` of the release.
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        let mut found = BTreeMap::new();
        for (name, _) in self.files {
            let Ok(rest) = Path::new(name).strip_prefix(path) else { continue };
            let mut parts = rest.components();
            if let Some(Component::Normal(name)) = parts.next() {
                let kind = if parts.next().is_some() { Kind::Folder } else { Kind::File };
                found.insert(name.to_string_lossy().into_owned(), kind);
            }
        }
        if found.is_empty() { Err(not_there()) } else { Ok(found.into_iter().collect()) }
    }
}

/// The error of the system for a path with nothing.
fn not_there() -> io::Error {
    rustix::io::Errno::NOENT.into()
}

/// What `Release::over` gives.
struct WithRelease {
    release: Release,
    disk: Arc<dyn Files>,
}

impl Files for WithRelease {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        match self.release.inside(path) {
            Some(path) => self.release.file(path).map(<[u8]>::to_vec),
            None => self.disk.read(path),
        }
    }
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        match self.release.inside(path) {
            Some(path) => self.release.file(path).map(|bytes| Box::new(Cursor::new(bytes)) as _),
            None => self.disk.open(path),
        }
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        match self.release.inside(path) {
            Some(path) => self.release.list(path),
            None => self.disk.list(path),
        }
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let Some(path) = self.release.inside(path) else { return self.disk.stat(path, follow) };
        match self.release.file(path) {
            Ok(bytes) => Ok((Kind::File, bytes.len() as u64)),
            Err(_) => self.release.list(path).map(|_| (Kind::Folder, 0)),
        }
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        match self.release.inside(path) {
            // The release has no links.
            Some(_) => self.stat(path, true).map(|_| path.to_owned()),
            None => self.disk.real(path),
        }
    }
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>> {
        self.disk.create(path)
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        self.disk.make_folder(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        self.disk.remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        self.disk.remove_folder(path)
    }
    fn mark_used(&self, path: &Path) -> io::Result<()> {
        self.disk.mark_used(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.disk.rename(from, to)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<File>> {
        self.disk.lock(path)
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
