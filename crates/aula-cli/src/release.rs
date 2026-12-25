//! The files of the release, which are in this program: the JavaScript, the WebAssembly and the player.

use std::collections::BTreeMap;
use std::error::Error;
use std::io;
use std::path::{Component, Path, PathBuf};

use aula_build::{Files, Kind, Module};
use rustix::io::Errno;

// `static FILES`: the path of each file in the package, and its bytes (build.rs).
include!(concat!(env!("OUT_DIR"), "/files.rs"));

/// The folder of the package for the code. `/dev/null` is no folder, so the disk can have nothing here.
const PACKAGE: &str = "/dev/null/aula";

/// The path of the module that exports `run`.
pub const ENTRY: &str = "/dev/null/aula/dist/src/run.js";

/// The other module of the release: the check of the types, with the TypeScript compiler. It is the guard of a run.
const TYPE_CHECK: &str = "/dev/null/aula/dist/src/type-check.js";

/// The JavaScript modules of the release. `<name>.code` is the compiled code of a module, which the program for macOS
/// does not have (`packages/dev-scripts/build-aula.ts`).
pub fn modules() -> Result<BTreeMap<String, Module>, Box<dyn Error>> {
    let read = |name: &str| packaged(Path::new(name)).and_then(file);
    let module = |name: &str| {
        let text = str::from_utf8(read(name).ok_or(Errno::NOENT)?)?.into();
        Ok((name.to_owned(), Module { text, code: read(&format!("{name}.code")).map(Into::into) }))
    };
    [ENTRY, TYPE_CHECK].into_iter().map(module).collect()
}

/// The files of the release below `PACKAGE`, and those of `D` for each other path. A write below `PACKAGE`
/// goes to `D`, which refuses it: the release does not change.
pub struct Release<D>(pub D);

/// The path in the package of `path`. `None` for a path of the disk.
fn packaged(path: &Path) -> Option<&Path> {
    path.strip_prefix(PACKAGE).ok()
}

fn file(path: &Path) -> Option<&'static [u8]> {
    FILES.iter().find(|(name, _)| Path::new(name) == path).map(|(_, bytes)| *bytes)
}

/// The entries of the folder `path` of the package.
fn entries(path: &Path) -> io::Result<Vec<(String, Kind)>> {
    let mut found = BTreeMap::new();
    for (name, _) in &FILES {
        let Ok(rest) = Path::new(name).strip_prefix(path) else { continue };
        let mut parts = rest.components();
        if let Some(Component::Normal(name)) = parts.next() {
            let kind = if parts.next().is_some() { Kind::Folder } else { Kind::File };
            found.insert(name.to_string_lossy().into_owned(), kind);
        }
    }
    if found.is_empty() { Err(Errno::NOENT.into()) } else { Ok(found.into_iter().collect()) }
}

impl<D: Files> Files for Release<D> {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        match packaged(path) {
            Some(path) => file(path).map(<[u8]>::to_vec).ok_or_else(|| Errno::NOENT.into()),
            None => self.0.read(path),
        }
    }
    fn list(&self, path: &Path) -> io::Result<Vec<(String, Kind)>> {
        packaged(path).map_or_else(|| self.0.list(path), entries)
    }
    fn stat(&self, path: &Path, follow: bool) -> io::Result<(Kind, u64)> {
        let Some(path) = packaged(path) else { return self.0.stat(path, follow) };
        match file(path) {
            Some(bytes) => Ok((Kind::File, bytes.len() as u64)),
            None => entries(path).map(|_| (Kind::Folder, 0)),
        }
    }
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        match packaged(path) {
            // The package has no links.
            Some(_) => self.stat(path, true).map(|_| path.to_owned()),
            None => self.0.real(path),
        }
    }
    fn write(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        self.0.write(path, bytes)
    }
    fn make_folder(&self, path: &Path) -> io::Result<()> {
        self.0.make_folder(path)
    }
    fn remove_file(&self, path: &Path) -> io::Result<()> {
        self.0.remove_file(path)
    }
    fn remove_folder(&self, path: &Path) -> io::Result<()> {
        self.0.remove_folder(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.0.rename(from, to)
    }
}
