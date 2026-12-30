//! The files of the release, which are in this program: the JavaScript, the WebAssembly and the player.

use std::collections::BTreeMap;
use std::error::Error;
use std::io::{self, Cursor, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use aula_runtime::{Files, Kind, Module, ReadSeek};
use rustix::io::Errno;
use serde_json::Value;

// `static FILES`: the path of each file in the package, and its bytes (build.rs).
include!(concat!(env!("OUT_DIR"), "/files.rs"));

/// The folder of the package for the code. `/dev/null` is no folder, so the disk can have nothing here.
const PACKAGE: &str = "/dev/null/aula";

/// The path of the module that runs the code of a project (`serve` and `drawing`).
pub const ENTRY: &str = "/dev/null/aula/dist/src/run.js";

/// The folder of the built player and its page.
pub const PLAYER: &str = "/dev/null/aula/dist/web/site";

/// The built page of the sounds of `aula speak` and of `aula music`.
pub const SOUNDS: &str = "/dev/null/aula/dist/web/sounds/sounds.html";

/// The JavaScript module of the release. `<name>.code` is its compiled code, which the program for macOS
/// does not have (`packages/aula-cli/scripts/build-aula.ts`).
pub fn modules() -> Result<BTreeMap<String, Module>, Box<dyn Error>> {
    let read = |name: &str| packaged(Path::new(name)).and_then(file);
    let text = str::from_utf8(read(ENTRY).ok_or(Errno::NOENT)?)?.into();
    let code = read(&format!("{ENTRY}.code")).map(Into::into);
    Ok([(ENTRY.to_owned(), Module { text, code })].into())
}

/// The version of aula, from the `package.json` of the release.
pub fn version() -> Result<String, Box<dyn Error>> {
    let json: Value = serde_json::from_slice(file(Path::new("package.json")).ok_or(Errno::NOENT)?)?;
    Ok(json["version"].as_str().ok_or("the package.json of the release has no version")?.to_owned())
}

/// The files of the release below `PACKAGE`, and the other files for each other path. A write below `PACKAGE`
/// goes to these, which refuse it: the release does not change.
pub struct Release(pub Arc<dyn Files>);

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

impl Files for Release {
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        match packaged(path) {
            Some(path) => file(path).map(<[u8]>::to_vec).ok_or_else(|| Errno::NOENT.into()),
            None => self.0.read(path),
        }
    }
    fn open(&self, path: &Path) -> io::Result<Box<dyn ReadSeek>> {
        match packaged(path) {
            Some(path) => file(path)
                .map(|bytes| Box::new(Cursor::new(bytes)) as _)
                .ok_or_else(|| Errno::NOENT.into()),
            None => self.0.open(path),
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
    fn create(&self, path: &Path) -> io::Result<Box<dyn Write>> {
        self.0.create(path)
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
    fn mark_used(&self, path: &Path) -> io::Result<()> {
        self.0.mark_used(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.0.rename(from, to)
    }
    fn lock(&self, path: &Path) -> io::Result<Option<std::fs::File>> {
        self.0.lock(path)
    }
}
