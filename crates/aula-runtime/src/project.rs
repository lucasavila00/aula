//! The project of a run: the folder with its `aula.json`, the loader of its modules, and the check of its types. The code
//! has it as `host.project`, and `aula draw` opens it from here. All the isolates of a run have one project.

use std::path::Path;
use std::sync::Arc;

use aula_check::modules::{self as modules_check, PlacedVideo};
use aula_command::CommandName;
use aula_diagnostic::Diagnostic;
use aula_site::modules::TypesVideos;
use aula_site::paths::{relative, resolve};
use aula_site::repository::{DeclaredRepository, declared, no_aula_json};

use crate::host::{Args, Either, Failure, Return, Scope, json, look, read, settled, text};
use crate::load::{Input, Loader, TREE};
use crate::modules;
use crate::run::{State, string};
use crate::site::{answer, arguments};
use crate::types::questions;
use crate::update::check_version;
use crate::web::{bytes, method, number, throw_type};
use crate::{Files, Kind};

/// The name of the module with the code on stdin of `aula draw`. The end of the name makes it TypeScript.
const CODE: &str = "<stdin>.ts";

/// The open project of a run.
pub struct Project {
    /// The working directory: the messages name each file from it.
    pub cwd: String,
    pub declared: DeclaredRepository,
    pub loader: Loader,
}

impl Project {
    /// Reads the `aula.json` of `folder`. `code` is the code on
    /// stdin of `aula draw`: the entry then imports it, and no video.
    fn read(
        files: Arc<dyn Files>,
        cwd: String,
        folder: &str,
        code: Option<String>,
        provided: Vec<String>,
    ) -> Result<Self, Diagnostic> {
        let exists = |path: &str| matches!(look(&*files, Path::new(path), true), Ok(Some(_)));
        let file = format!("{folder}/aula.json");
        if !exists(&file) {
            let from = relative(&cwd, folder);
            return Err(no_aula_json(if from.is_empty() { "." } else { &from }));
        }
        let written = read(&*files, &file).ok();
        let written = written.as_deref().map(String::from_utf8_lossy);
        let declared = declared(&cwd, folder, written.as_deref(), exists)?;
        let code = match code {
            None => None,
            Some(code) => {
                let path = relative(&declared.tree_root, &resolve(&cwd, CODE));
                if path.starts_with("../") {
                    return Err(Diagnostic::error(format!(
                        "the current folder is not in {folder}, the folder of --repository"
                    ))
                    .code("wrong-argument")
                    .hint("run aula draw in the folder of aula.json: a path in the code starts at the current folder"));
                }
                Some((path, code))
            }
        };
        let input = Input {
            root: declared.tree_root.clone(),
            folder: declared.json_folder().to_owned(),
            entry: match &code {
                Some((path, _)) => declared.drawing_entry(path),
                None => declared.entry(),
            },
            code,
            provided,
        };
        Ok(Self { cwd, declared, loader: Loader::new(files, input) })
    }

    /// The name of the module or the file `path` in the messages. `None`: it is a file of aula.
    fn name(&self, path: &str) -> Option<String> {
        let in_tree = !path.is_empty() && !path.starts_with('/') && !path.contains(":/");
        in_tree.then(|| self.declared.name(&self.cwd, path))?
    }

    /// The path on the disk of the picture or the clip with this name in the messages.
    pub fn file(&self, name: &str) -> Result<String, Failure> {
        let mut assets = self.loader.assets().into_iter();
        let found = assets.find(|path| self.name(path).as_deref() == Some(name));
        let at = found.and_then(|path| self.loader.asset(&path));
        at.map(|at| at.to_string_lossy().into_owned())
            .ok_or_else(|| format!("no import loaded {name}").into())
    }

    /// `problem` with the name of its file.
    pub fn named(&self, mut problem: Diagnostic) -> Diagnostic {
        if let Some(at) = &mut problem.location
            && let Some(name) = self.name(&at.file)
        {
            at.file = name;
        }
        problem
    }
}

/// What the opening of a project gives: the project, or why the command cannot use it.
pub type Opened = Result<Arc<Project>, Vec<Diagnostic>>;

/// Opens the project `folder` (absolute) for `command`, and starts the check of its types. The code of the project can run
/// at the same time (`types::questions`). In a run that shows the type errors of the run before, those are the answer.
/// `code` is the code on stdin of `aula draw`.
pub fn open(
    scope: Scope<'_, '_, '_>,
    folder: &str,
    command: CommandName,
    code: Option<String>,
) -> Result<Opened, Failure> {
    if State::of(scope).project.get().is_some() {
        return Err("a run opens one project".to_owned().into());
    }
    if let Err(problem) = check_version(scope, command, folder) {
        return Ok(Err(vec![problem]));
    }
    if let Some(wrong) = State::of(scope).wrong.take() {
        return wrong.map(Err).map_err(Failure::from);
    }
    let provided = modules::provided(scope)?;
    let state = State::of(scope);
    let cwd = state.host.env().cwd;
    let project = Project::read(Arc::clone(&state.files), cwd, folder, code, provided);
    let project = match project {
        Ok(project) => Arc::new(project),
        Err(problem) => return Ok(Err(vec![problem])),
    };
    let _ = state.project.set(Arc::clone(&project));
    // `aula mix` is a step of a host on a project that `aula build` accepted.
    if command != CommandName::Mix {
        questions::start(scope, &project)?;
    }
    Ok(Ok(project))
}

/// Makes `host.project`. The code of a drawing gets a part of it (`whole` is false): its project is open.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>, whole: bool) -> v8::Local<'s, v8::Object> {
    let project = v8::Object::new(scope);
    method(scope, project, "load", load);
    method(scope, project, "name", name);
    method(scope, project, "place", place);
    method(scope, project, "mediaSize", media_size);
    method(scope, project, "readMedia", read_media);
    if whole {
        method(scope, project, "declared", declared_project);
        method(scope, project, "staticChapters", static_chapters);
        method(scope, project, "file", file);
        if State::of(scope).isolates.is_some() {
            method(scope, project, "open", open_project);
            method(scope, project, "use", use_videos);
        }
    }
    project
}

/// The open project. `None`: V8 has the exception.
fn opened(scope: Scope<'_, '_, '_>) -> Option<Arc<Project>> {
    let project = State::of(scope).project.get().cloned();
    settled(scope, project.ok_or_else(|| "no project is open".to_owned().into()))
}

/// `project.open(folder, command)`: what its `aula.json` declares, or the problems.
fn open_project(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let input = arguments::<(String, CommandName)>(scope, &args, 2, "project.open");
    let Some((folder, command)) = input else { return };
    let opened = open(scope, &folder, command, None);
    let Some(opened) = settled(scope, opened) else { return };
    let declared = opened.as_ref().map(|project| &project.declared);
    answer(scope, given, &Either::from(declared));
}

/// `project.declared()`: what the `aula.json` of the open project declares.
fn declared_project(scope: Scope<'_, '_, '_>, _: Args<'_>, given: Return<'_>) {
    if let Some(project) = opened(scope) {
        answer(scope, given, &project.declared);
    }
}

/// `project.use(videos)`: gives the check of the types the videos, when the entry ran. From then on, the code waits for the
/// types before it changes something. With no videos, a question leaves out nothing.
fn use_videos(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let Some(videos) = json::<TypesVideos>(scope, &args, "project.use") else { return };
    if let Some(types) = &mut State::of(scope).types {
        types.use_videos(videos);
    }
}

/// `project.load()`: a promise of the exports of the entry.
fn load(scope: Scope<'_, '_, '_>, _: Args<'_>, mut given: Return<'_>) {
    if opened(scope).is_some()
        && let Some(exports) = modules::load_entry(scope)
    {
        given.set(exports.into());
    }
}

/// `project.name(file)`: the name of a file of the tree in the messages, or null.
fn name(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    match project.name(&path) {
        Some(name) => given.set(string(scope, &name).into()),
        None => given.set_null(),
    }
}

/// `project.place(url, line, column)`: the file, the line and the column of a place in the code of a module of the project,
/// or null for another module.
fn place(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let place = arguments::<(String, u32, u32)>(scope, &args, 3, "project.place");
    let Some((url, line, col)) = place else { return };
    let Some(project) = opened(scope) else { return };
    let place = url.strip_prefix(TREE).map(|path| {
        let (line, col) = project.loader.original(path, (line, col)).unwrap_or((line, col));
        (path, line, col)
    });
    answer(scope, given, &place);
}

/// `project.staticChapters(videos)`: the error of each chapter of `videos` that loads with the entry, by video.
fn static_chapters(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let videos = json::<Vec<PlacedVideo>>(scope, &args, "project.staticChapters");
    let Some(videos) = videos else { return };
    if let Some(project) = opened(scope) {
        answer(scope, given, &modules_check::static_chapters(&project.loader.graph(), &videos));
    }
}

/// `project.mediaSize(file)`: the size of a picture, a clip or a font that an import loaded, or null.
fn media_size(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let at = project.loader.asset(&file);
    match at.map(|at| State::of(scope).files.stat(&at, true)) {
        Some(Ok((Kind::File, size))) => given.set(number(scope, size).into()),
        _ => given.set_null(),
    }
}

/// `project.readMedia(file)`: the bytes of a file of `mediaSize`.
fn read_media(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let Some(at) = project.loader.asset(&file) else {
        return throw_type(scope, &format!("project.readMedia: no import loaded {file}"));
    };
    let read = read(&*State::of(scope).files, &at.to_string_lossy());
    if let Some(read) = settled(scope, read)
        && let Some(read) = bytes(scope, &read)
    {
        given.set(read.into());
    }
}

/// `project.file(name)`: the path on the disk of the picture or the clip with this name in the messages.
fn file(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(name) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    if let Some(at) = settled(scope, project.file(&name)) {
        given.set(string(scope, &at).into());
    }
}
