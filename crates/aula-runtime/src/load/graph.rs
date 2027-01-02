//! The files of a project and of its packages, with what each one imports. Only [`Graph`] finds a file, and only it reads
//! one. All other code has a [`FileId`] from it.

use std::borrow::Borrow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::{self, Display};
use std::io::{self, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::slice;
use std::sync::{Arc, Mutex, OnceLock};

use aula_check::project_rules::modules::{
    is_code_file, is_known_file, missing_file, outside_file, unknown_file,
};
use aula_check::project_rules::paths::{relative, resolve};
use aula_check::project_rules::project::FilePlace;
use aula_diagnostic::{Diagnostic, Location};
use aula_media::{Clip, extension, is_asset_file, probe_clip};
use sha2::{Digest as _, Sha256};

use super::once::Once;
use super::packages::{Package, Packages, is_relative};
use super::{
    Converted, ERROR, common_js, convert, dynamic, error_of, is_declaration, module_error,
    only_types,
};
use crate::host::Failure;
use crate::imports::{How, Place, Written};
use crate::{FileKind, Files, lock};

/// The real path of a file, from the folder of `aula.json`. Only [`Graph`] makes one.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct FileId(Arc<str>);

impl FileId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl Borrow<str> for FileId {
    fn borrow(&self) -> &str {
        &self.0
    }
}

impl Display for FileId {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        to.write_str(&self.0)
    }
}

/// The SHA-256 of a file.
pub type Hash = [u8; 32];

/// A file that was read.
pub struct File {
    pub id: FileId,
    /// `None`: it is a file of the project.
    pub package: Option<Package>,
    /// That of its bytes.
    pub hash: Hash,
    pub content: Content,
    /// The imports in its text, in their order, also those of types.
    pub imports: Vec<Import>,
}

pub enum Content {
    /// Code or JSON: what V8 gets, or the error in the text. An error with no place is one of the import.
    Module(Result<Converted, Diagnostic>),
    /// A picture, a clip or a font. Its bytes are not in memory: [`Graph::bytes`] and [`Graph::copy`] read them.
    Media,
}

/// An import in the text of a file.
#[derive(Clone)]
pub struct Import {
    pub written: Written,
    /// What it names, or the error of its name. The file can be one that nothing read.
    pub to: Result<Found, Diagnostic>,
}

/// What an import names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Found {
    File(FileId),
    /// A package that the program provides, by its name.
    Provided,
}

impl Import {
    /// The file that it names.
    pub fn file(&self) -> Option<&FileId> {
        match &self.to {
            Ok(Found::File(id)) => Some(id),
            _ => None,
        }
    }
}

/// The imports that a walk of the graph follows.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Reach {
    /// The files that run.
    Runs,
    /// The files whose types count: those of the author, with the first file of each package that they import.
    Types,
}

/// What gets the bytes of a file, and the hash of what it got.
struct Hashed<W> {
    to: W,
    hash: Sha256,
}

impl<W: Write> Write for Hashed<W> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let count = self.to.write(bytes)?;
        self.hash.update(&bytes[..count]);
        Ok(count)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.to.flush()
    }
}

/// A file that the graph found.
#[derive(Default)]
struct Known {
    package: Option<Package>,
    /// The hash of the first read of a picture, a clip or a font.
    hash: OnceLock<Hash>,
    /// What the clip is.
    clip: OnceLock<Result<Result<Clip, String>, Failure>>,
    file: OnceLock<Result<Arc<File>, Diagnostic>>,
}

/// The files of a project and of its packages. It reads a file when something asks for it: code and data one time in a run.
/// The pictures, the clips and the fonts can be larger than the memory, so it keeps only their hash.
pub struct Graph {
    pub files: Arc<Once>,
    /// The folder of `aula.json`, with no link in it.
    folder: PathBuf,
    /// The working directory, and the folder of `aula.json` as the command names it: the name of a file is from the first.
    names: (String, String),
    packages: Packages,
    /// The names of the packages that aula provides.
    pub provided: Vec<String>,
    known: Mutex<BTreeMap<FileId, Arc<Known>>>,
    /// The folder of each package that an import found, by its name.
    folders: Mutex<HashMap<String, PathBuf>>,
}

impl Graph {
    /// The graph of the project in `folder`, for a command in the folder `cwd`. `written` is the code on stdin of
    /// `aula draw`, a module that is no file: its path from `folder`, and its text.
    pub fn new(
        files: Arc<dyn Files>,
        cwd: &str,
        folder: &str,
        written: Option<(&str, String)>,
        provided: Vec<String>,
    ) -> Self {
        let names = (cwd.to_owned(), folder.to_owned());
        let folder = files.real(Path::new(folder)).unwrap_or_else(|_| folder.into());
        let written = written.map(|(path, text)| (folder.join(path), text));
        let files = Arc::new(Once::new(files, written));
        let packages = Packages::new(Arc::clone(&files), folder.clone());
        let (known, folders) = (Mutex::default(), Mutex::default());
        Self { files, folder, names, packages, provided, known, folders }
    }

    /// The folder of `aula.json`, with no link in it.
    pub fn folder(&self) -> &Path {
        &self.folder
    }

    /// The path of the file `id` on the disk.
    pub fn path(&self, id: &FileId) -> PathBuf {
        self.path_of(id.as_str())
    }

    /// The path of `path`, which is from the folder of `aula.json`.
    fn path_of(&self, path: &str) -> PathBuf {
        resolve(&self.folder.to_string_lossy(), path).into()
    }

    /// The file with the text `id`, which a program that runs or a saved value has. `None`: no import and no `aula.json` gave
    /// this file.
    pub fn known(&self, id: &str) -> Option<FileId> {
        lock(&self.known).get_key_value(id).map(|(id, _)| id.clone())
    }

    /// The package of the file with the text `id`.
    pub fn package(&self, id: &str) -> Option<Package> {
        lock(&self.known).get(id)?.package.clone()
    }

    /// The name of the file `id` in the messages: its path from the working directory, or `node_modules/<name>/…` for a file
    /// of a package. `None`: it is a file of aula.
    pub fn name(&self, id: &str) -> Option<String> {
        if let Some(Package { name, folder }) = self.package(id) {
            let inside = relative(&folder.to_string_lossy(), &self.path_of(id).to_string_lossy());
            return (!name.starts_with("@beff/aula"))
                .then(|| format!("node_modules/{name}/{inside}"));
        }
        let (cwd, folder) = &self.names;
        let is_file = !id.is_empty() && !id.starts_with('/') && !id.contains(":/");
        is_file.then(|| relative(cwd, &resolve(folder, id)))
    }

    /// `at` as a message has it, with the name of its file.
    pub fn place(&self, FilePlace { id, line, col }: &FilePlace) -> Location {
        Location::new(self.name(id).unwrap_or_else(|| id.clone()), *line, *col)
    }

    /// The place `(line, col)` in the file `id`, as a message has it.
    pub fn at(&self, id: &FileId, (line, col): Place) -> Location {
        self.place(&FilePlace { id: id.to_string(), line, col })
    }

    /// `problem` with a place: when it has none, that of the import `one` of the module `importer`.
    fn placed(&self, mut problem: Diagnostic, importer: &FileId, one: &Written) -> Diagnostic {
        problem.code.get_or_insert_with(|| ERROR.to_owned());
        problem.location.get_or_insert_with(|| self.at(importer, one.at));
        problem
    }

    /// The id of the file `real`, a path with no link in it.
    fn id(&self, real: &Path, package: Option<Package>) -> FileId {
        let id = relative(&self.folder.to_string_lossy(), &real.to_string_lossy());
        let mut known = lock(&self.known);
        if let Some((id, _)) = known.get_key_value(&*id) {
            return id.clone();
        }
        let id = FileId(id.into());
        known.insert(id.clone(), Arc::new(Known { package, ..Known::default() }));
        id
    }

    /// Whether the file `real` is one of the project, and not of a package in it.
    fn is_own(&self, real: &Path) -> bool {
        let inside = real.strip_prefix(&self.folder);
        inside.is_ok_and(|inside| !inside.components().any(|one| one.as_os_str() == "node_modules"))
    }

    /// The module that `aula.json` names with `path`.
    pub fn listed(&self, path: &str) -> Result<FileId, Diagnostic> {
        let at = self.path_of(path);
        let inside = |at: &Path| at.starts_with(&self.folder);
        if inside(&at) {
            match self.files.kind(&at) {
                Some(FileKind::File) => {}
                Some(FileKind::Folder) => return Err(self.names_folder(path, "this path", &at)),
                _ => {
                    return Err(Diagnostic::error(format!("{path:?} does not exist"))
                        .hint("create the module, or correct the path"));
                }
            }
        }
        match self.files.real(&at) {
            Ok(real) if inside(&at) && self.is_own(&real) => {
                if is_known_file(path) {
                    Ok(self.id(&real, None))
                } else {
                    Err(unknown_file(path))
                }
            }
            _ => Err(Diagnostic::error(format!("{path:?} is not in the folder of aula.json"))
                .hint("move the module into the folder of aula.json")),
        }
    }

    /// The file `id`, or why it cannot be read.
    pub fn file(&self, id: &FileId) -> Result<Arc<File>, Diagnostic> {
        let known = Arc::clone(&lock(&self.known)[id]);
        known.file.get_or_init(|| self.read(id, known.package.clone()).map(Arc::new)).clone()
    }

    fn read(&self, id: &FileId, package: Option<Package>) -> Result<File, Diagnostic> {
        let failed = |failure: Failure| module_error(failure.message, None);
        if is_asset_file(id.as_str()) {
            let first = lock(&self.known)[id].hash.get().copied();
            let hash = first.map_or_else(|| self.pass(id, io::sink(), "read"), Ok);
            let hash = hash.map_err(failed)?;
            let content = Content::Media;
            return Ok(File { id: id.clone(), package, hash, content, imports: Vec::new() });
        }
        let bytes = self.files.read(&self.path(id));
        let bytes =
            bytes.map_err(|error| failed(Failure::of_file(&error, &format!("read {id}"))))?;
        let hash = Sha256::digest(&bytes).into();
        let mut written = Vec::new();
        let text = String::from_utf8_lossy(&bytes);
        let of = package.as_ref().map(|one| &*one.name);
        let content = Content::Module(convert(
            id.as_str(),
            of,
            &text,
            &|place| self.at(id, place),
            &mut written,
        ));
        let import = |written: Written| {
            let to = match written.how {
                How::Dynamic => Err(dynamic()),
                _ => self.find(id, package.as_ref(), &written.specifier),
            };
            Import { written, to }
        };
        let imports = written.into_iter().map(import).collect();
        Ok(File { id: id.clone(), package, hash, content, imports })
    }

    /// The hash of the file `id`.
    pub fn hash(&self, id: &FileId) -> Result<Hash, Failure> {
        let file = self.file(id).map_err(|problem| problem.message)?;
        Ok(file.hash)
    }

    /// The bytes of the picture, the clip or the font `id`.
    pub fn bytes(&self, id: &FileId) -> Result<Vec<u8>, Failure> {
        let mut bytes = Vec::new();
        self.pass(id, &mut bytes, "read")?;
        Ok(bytes)
    }

    /// Writes the bytes of the picture, the clip or the font `id` to `to`, in parts.
    pub fn copy(&self, id: &FileId, to: impl Write) -> Result<(), Failure> {
        self.pass(id, to, "copy").map(|_| ())
    }

    /// What the clip `id` is, or why aula cannot play it. It reads the parts of the file that say it, one time in a run, and then the
    /// hash of the same file.
    pub fn clip(&self, id: &FileId) -> Result<Result<Clip, String>, Failure> {
        let known = Arc::clone(&lock(&self.known)[id]);
        let probe = || {
            let failed = |error| Failure::of_file(&error, &format!("read {id}"));
            let mut file = self.files.open(&self.path(id)).map_err(failed)?;
            let clip = probe_clip(&mut file).map_err(failed)?;
            file.rewind().map_err(failed)?;
            self.hashed(id, file, io::sink(), "read")?;
            Ok(clip)
        };
        known.clip.get_or_init(probe).clone()
    }

    /// Reads the file `id` in parts into `to`: its hash. `work` says what the caller does.
    fn pass(&self, id: &FileId, to: impl Write, work: &str) -> Result<Hash, Failure> {
        let file = self.files.open(&self.path(id));
        let file = file.map_err(|error| Failure::of_file(&error, &format!("{work} {id}")))?;
        self.hashed(id, file, to, work)
    }

    /// Copies `from`, the file `id` from its start, into `to`: its hash. A run has one hash for a file, so other bytes than those of the first
    /// read are an error.
    fn hashed(
        &self,
        id: &FileId,
        mut from: impl Read,
        to: impl Write,
        work: &str,
    ) -> Result<Hash, Failure> {
        let known = Arc::clone(&lock(&self.known)[id]);
        let mut to = Hashed { to, hash: Sha256::new() };
        io::copy(&mut from, &mut to)
            .map_err(|error| Failure::of_file(&error, &format!("{work} {id}")))?;
        let hash = to.hash.finalize().into();
        if *known.hash.get_or_init(|| hash) != hash {
            let what =
                format!("the file {id} changed while the command worked: run the command again");
            return Err(what.into());
        }
        Ok(hash)
    }

    /// `from` and all the files that they reach. It reads only the code that it walks.
    pub fn reach(&self, from: &[FileId], what: Reach) -> BTreeSet<FileId> {
        let mut found = BTreeSet::new();
        let mut waiting = from.to_vec();
        while let Some(id) = waiting.pop() {
            if found.contains(&id) {
                continue;
            }
            // No other file has an import.
            if is_code_file(id.as_str())
                && let Ok(file) = self.file(&id)
            {
                let follows = |one: &&Import| match what {
                    Reach::Runs => one.written.runs,
                    Reach::Types => file.package.is_none() && one.written.how != How::Require,
                };
                let next = file.imports.iter().filter(follows).filter_map(Import::file);
                waiting.extend(next.cloned());
            }
            found.insert(id);
        }
        found
    }

    /// What `specifier` names in the module `importer`, or the error of the import.
    fn find(
        &self,
        importer: &FileId,
        package: Option<&Package>,
        specifier: &str,
    ) -> Result<Found, Diagnostic> {
        if self.provided.iter().any(|name| name == specifier) {
            return Ok(Found::Provided);
        }
        if specifier.starts_with('/') {
            return Err(outside_file(specifier));
        }
        let importer = self.path(importer);
        let from = importer.parent().unwrap_or(&importer);
        let next_to = |specifier: &str| PathBuf::from(resolve(&from.to_string_lossy(), specifier));
        let by_path = package.is_none() && is_relative(specifier);
        let real = if by_path {
            let path = next_to(specifier);
            if !path.starts_with(&self.folder) {
                return Err(outside_file(specifier));
            }
            let real = if self.is_file(&path) { self.files.real(&path).ok() } else { None };
            real.ok_or_else(|| self.missing(specifier, &path))?
        } else {
            self.packages.find(from, package, specifier).map_err(|problem| {
                let own = package.is_none() && self.is_own(&next_to(specifier));
                if own && self.is_file(&next_to(specifier)) { no_dot(specifier) } else { problem }
            })?
        };
        let own = self.is_own(&real);
        let found = if own && by_path { None } else { self.packages.package(&real) };
        if !own {
            // A package is not the folder that the project is in.
            let is_package =
                found.as_ref().is_some_and(|one| !self.folder.starts_with(&one.folder));
            if by_path || !is_package {
                return Err(outside_file(specifier));
            }
        }
        if let Some(found) = &found {
            self.one_folder(found)?;
        }
        let of_package = found.filter(|_| !own);
        let id = relative(&self.folder.to_string_lossy(), &real.to_string_lossy());
        if matches!(extension(&id).as_str(), "cjs" | "cts") {
            return Err(common_js(of_package.as_ref().map(|one| &*one.name), &id));
        }
        if !is_known_file(&id) {
            return Err(unknown_file(specifier));
        }
        Ok(Found::File(self.id(&real, of_package)))
    }

    /// A project has one version of each package: the error of a second folder with the name of `package`.
    fn one_folder(&self, package: &Package) -> Result<(), Diagnostic> {
        let mut folders = lock(&self.folders);
        let first = folders.entry(package.name.clone()).or_insert_with(|| package.folder.clone());
        if *first == package.folder {
            return Ok(());
        }
        let mut both = [first.display().to_string(), package.folder.display().to_string()];
        both.sort_unstable();
        let [one, other] = both;
        let what = format!("the package {:?} has two folders: {one} and {other}", package.name);
        Err(Diagnostic::error(what).hint("install one version of the package"))
    }

    fn is_file(&self, path: &Path) -> bool {
        self.files.kind(path) == Some(FileKind::File)
    }

    /// The error of the import of `specifier`, a path in the project with no file. It names the file that the author wants,
    /// when there is one.
    fn missing(&self, specifier: &str, path: &Path) -> Diagnostic {
        if self.files.kind(path) == Some(FileKind::Folder) {
            return self.names_folder(specifier, "an import", path).code("import-missing");
        }
        let from_folder = path.strip_prefix(&self.folder).unwrap_or(path);
        let problem = missing_file(specifier, &from_folder.to_string_lossy());
        match self.near(path) {
            Some(name) => {
                let folder = specifier.rfind('/').map_or("", |at| &specifier[..=at]);
                problem.hint(format!("write \"{folder}{name}\""))
            }
            None => problem,
        }
    }

    /// The error of `written`, the path of the folder `at`, where `what` names a file.
    fn names_folder(&self, written: &str, what: &str, at: &Path) -> Diagnostic {
        let index = format!("\"{}/index.ts\"", written.trim_end_matches('/'));
        let fix = if self.is_file(&at.join("index.ts")) {
            format!("write {index}")
        } else {
            format!("write the path of a file in it, such as {index}")
        };
        Diagnostic::error(format!("{written:?} is a folder, and {what} names a file")).hint(fix)
    }

    /// The name of the file next to `path` that differs only in its letter case, in its extension, or in a text such as
    /// `?raw` at its end. The extension stays one of code, or the same. A `.ts` file comes before the others.
    fn near(&self, path: &Path) -> Option<String> {
        let name = path.file_name()?.to_str()?.split('?').next()?.to_lowercase();
        let folder = path.parent()?;
        let names = self.files.list(folder).ok()?.into_iter().map(|(name, _)| name);
        let mut names: Vec<String> = names.filter(|one| self.is_file(&folder.join(one))).collect();
        names.sort_unstable();
        let same = names.iter().find(|one| one.to_lowercase() == name);
        let code = extension(&name).is_empty() || is_code_file(&name);
        let other = || {
            let of_code =
                |one: &&String| is_code_file(one) && stem(&one.to_lowercase()) == stem(&name);
            let module = format!("{}.ts", stem(&name));
            let module = names.iter().find(|one| one.to_lowercase() == module);
            module.or_else(|| names.iter().find(of_code))
        };
        same.or_else(|| if code { other() } else { None }).cloned()
    }

    /// What `specifier` names in the module `importer`, or the error, at the import.
    pub fn resolve(&self, importer: &FileId, specifier: &str) -> Result<Found, Diagnostic> {
        let file = self.file(importer)?;
        let named = file.imports.iter().find(|one| one.written.specifier == specifier);
        let Some(one) = named else {
            let what = format!("no import in the file has the text {specifier:?}");
            return Err(module_error(what, None));
        };
        one.to.clone().map_err(|problem| self.placed(problem, importer, &one.written))
    }

    /// The code of the module `id`, or its first error: that of its text, or that of an import that runs.
    pub fn code<'f>(&self, file: &'f File) -> Result<&'f str, Diagnostic> {
        let Content::Module(module) = &file.content else {
            unreachable!("V8 gets the code of a picture with no read")
        };
        let module = module.as_ref().map_err(Clone::clone)?;
        let of_types = |one: &Import| only_types(one.file()?.as_str(), &one.written);
        let mut problems = file.imports.iter().filter(|one| one.written.runs);
        let problem =
            problems.find_map(|one| Some((error_of(one).or_else(|| of_types(one))?, one)));
        let problem = problem.map(|(problem, one)| self.placed(problem, &file.id, &one.written));
        problem.map_or(Ok(&module.code), Err)
    }

    /// Whether the module `id` and all that it runs load. V8 can find one more error: a name that a module does not export.
    pub fn loads(&self, id: &FileId) -> bool {
        let loads = |id: &FileId| {
            is_asset_file(id.as_str()) || self.file(id).is_ok_and(|file| self.code(&file).is_ok())
        };
        self.reach(slice::from_ref(id), Reach::Runs).iter().all(loads)
    }

    /// `problem`, the error of a file with no place in it, at the import of `specifier` in the module `importer`.
    pub fn at_import(&self, problem: Diagnostic, importer: &FileId, specifier: &str) -> Diagnostic {
        let file = self.file(importer).ok();
        let mut imports = file.iter().flat_map(|file| &file.imports);
        let one = imports
            .find(|one| one.written.specifier == specifier && one.written.how == How::Import);
        match one {
            Some(one) => self.placed(problem, importer, &one.written),
            None => problem,
        }
    }

    /// The error of the import `one` of the module `importer`, at the import. The file of an import of a type never loads:
    /// its error is here too.
    pub fn problem(&self, importer: &FileId, one: &Import) -> Option<Diagnostic> {
        let of_file = || {
            let id = one.file().filter(|id| is_javascript(id.as_str()))?;
            // An error in the text of the file has a place: it comes when the file loads.
            let file = self.file(id).ok()?;
            let Content::Module(Err(problem)) = &file.content else { return None };
            problem.location.is_none().then(|| problem.clone())
        };
        let problem = error_of(one).or_else(of_file)?;
        Some(self.placed(problem, importer, &one.written))
    }

    /// The path of the file that TypeScript reads for `specifier` in the module `importer`, when the program loads `id`: the
    /// types of the package or next to the file, and else the file. `None`: it has no types.
    pub fn types_of(&self, importer: &FileId, specifier: &str, id: &FileId) -> Option<PathBuf> {
        let importer = self.path(importer);
        let declared = |specifier: &str| {
            let found = self.packages.types(&importer, specifier);
            found.filter(|found| is_declaration(found))
        };
        let file = self.path(id);
        let package = self.package(id.as_str()).is_some();
        match extension(id.as_str()).as_str() {
            "json" => Some(file),
            "js" | "mjs" => (if package { declared(specifier) } else { None })
                .or_else(|| declared(file.to_str()?))
                .or_else(|| (!package).then_some(file)),
            "ts" | "mts" if package => Some(declared(specifier).unwrap_or(file)),
            "ts" | "mts" => Some(file),
            _ => None,
        }
    }

    /// The picture, the clip or the font with the text `id`. `None`: no import names it.
    pub fn media(&self, id: &str) -> Option<FileId> {
        self.known(id).filter(|id| is_asset_file(id.as_str()))
    }

    /// The place of the default export in the text of the module `id`. `None`: it has none.
    pub fn default_export(&self, id: &FileId) -> Option<Place> {
        match &self.file(id).ok()?.content {
            Content::Module(Ok(module)) => module.default_export,
            _ => None,
        }
    }

    /// The place in the file `id` of a place in its code. From 1. `None`: the code there is of no place in the file.
    pub fn original(&self, id: &FileId, (line, col): Place) -> Option<Place> {
        let file = self.file(id).ok()?;
        let Content::Module(Ok(Converted { map, .. })) = &file.content else { return None };
        let at = (line.checked_sub(1)?, col.checked_sub(1)?);
        let next = map.partition_point(|(code, _)| *code <= at);
        let (code, (line, col)) = map.get(next.checked_sub(1)?)?;
        (code.0 == at.0).then_some((line + 1, col + 1))
    }
}

fn is_javascript(path: &str) -> bool {
    matches!(extension(path).as_str(), "js" | "mjs")
}

/// The name of a file of code with no extension: `types` for `types.d.ts`.
fn stem(name: &str) -> &str {
    let stem = if is_code_file(name) {
        name.rsplit_once('.').map_or(name, |(stem, _)| stem)
    } else {
        name
    };
    stem.strip_suffix(".d").unwrap_or(stem)
}

/// The error of the import of the file `specifier` with no `./`.
fn no_dot(specifier: &str) -> Diagnostic {
    Diagnostic::error(format!("{specifier:?} is the name of a package, and not the path of a file"))
        .code("import-missing")
        .hint(format!("write \"./{specifier}\""))
}
