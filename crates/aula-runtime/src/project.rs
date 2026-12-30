//! The project of a run: the folder with its `aula.json`, the graph of its files, and the check of its types. The code
//! has it as `host.project`, and `aula draw` opens it from here. All the isolates of a run have one project.

use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use std::sync::Arc;

use aula_check::targets::{preview_targets, run_targets, run_videos};
use aula_command::{Command, CommandName};
use aula_diagnostic::Diagnostic;
use aula_media::Clip;
use aula_site::link_id::Random;
use aula_site::paths::{relative, resolve};
use aula_site::project::{DeclaredProject, RunProject, RunVideo, declared, no_aula_json};

use crate::chapters::Failed;
use crate::host::{Args, Failure, Return, Scope, answer, arguments, is_there, read, settled, text};
use crate::load::{FileId, Graph, Package, Reach, TREE};
use crate::modules;
use crate::run::{State, string};
use crate::types::questions;
use crate::update::check_version;
use crate::web::{bytes, method, number};
use crate::{Env, Files, clips};

/// The name of the module with the code on stdin of `aula draw`. The end of the name makes it TypeScript.
const CODE: &str = "<stdin>.ts";

/// The open project of a run.
pub struct Project {
    /// The working directory: the messages name each file from it.
    pub cwd: String,
    pub declared: DeclaredProject,
    /// What the code of the run gets: the videos of the command.
    pub run: RunProject,
    pub graph: Graph,
    /// The files that the command starts from: the themes, the chapters and the thumbnails that it uses, or the code of `aula
    /// draw`.
    pub start: Vec<FileId>,
    /// Whether the command keeps what the checks of its chapters gave. A check of a chapter or of one video keeps nothing.
    pub keeps_checks: bool,
}

impl Project {
    /// Reads the `aula.json` of `folder`, and picks the videos of `command`: none for `aula draw`, whose code on stdin is
    /// `code`.
    fn read(
        files: Arc<dyn Files>,
        Env { cwd, cloud, .. }: Env,
        folder: &str,
        command: &Command,
        code: Option<String>,
        provided: Vec<String>,
    ) -> Result<Self, Vec<Diagnostic>> {
        let exists = |path: &str| is_there(&*files, Path::new(path));
        let file = format!("{folder}/aula.json");
        if !exists(&file) {
            let from = relative(&cwd, folder);
            return Err(vec![no_aula_json(if from.is_empty() { "." } else { &from })]);
        }
        let written = read(&*files, &file).ok();
        let written = written.as_deref().map(String::from_utf8_lossy);
        let random = || {
            let mut random = Random::default();
            getrandom::fill(&mut random).expect("the computer gives random bytes");
            random
        };
        let code = match code {
            None => None,
            Some(text) => {
                let path = relative(folder, &resolve(&cwd, CODE));
                if path.starts_with("../") {
                    return Err(vec![Diagnostic::error(format!(
                        "the current folder is not in {folder}, the folder of --project"
                    ))
                    .code("wrong-argument")
                    .hint("run aula draw in the folder of aula.json: a path in the code starts at the current folder")]);
                }
                Some((path, text))
            }
        };
        let of_code = code.as_ref().map(|(path, _)| path.clone());
        let written_code = code.as_ref().map(|(path, text)| (&**path, text.clone()));
        let graph = Graph::new(files, Path::new(folder), written_code, provided);
        let listed = |path: &str| graph.listed(path).map(|id| id.to_string());
        let declared = declared(&cwd, folder, written.as_deref(), listed, random, cloud)?;
        let local_ids = match command.name {
            CommandName::Draw => vec![],
            name => {
                let one = match name {
                    CommandName::Check => !command.positional.is_empty(),
                    CommandName::Timeline
                    | CommandName::Preview
                    | CommandName::Speak
                    | CommandName::Export => true,
                    _ => false,
                };
                let all = declared.videos.iter().map(|video| video.local_id.clone()).collect();
                run_videos(name.as_str(), &declared.shown, all, command.video.as_deref(), one)
                    .map_err(|problem| vec![problem])?
            }
        };
        let used = Used::of(&declared, &local_ids, command);
        let problems: Vec<_> = declared
            .problems
            .iter()
            .filter(|one| used.parts.contains(&one.part))
            .map(|one| one.problem.clone())
            .collect();
        if !problems.is_empty() {
            return Err(problems);
        }
        let start = used.modules.into_iter().chain(of_code);
        let start = start.map(|path| graph.listed(&path)).collect::<Result<_, _>>();
        let start = start.map_err(|problem| vec![problem])?;
        let run = declared.run(&local_ids);
        let keeps_checks = match command.name {
            CommandName::Build | CommandName::BuildCloud | CommandName::Export => true,
            CommandName::Check => command.positional.is_empty() && command.video.is_none(),
            _ => false,
        };
        Ok(Self { cwd, declared, run, graph, start, keeps_checks })
    }

    /// The video `local_id`.
    pub fn video(&self, local_id: &str) -> Result<&RunVideo, Failed> {
        let video = self.declared.videos.iter().find(|video| video.local_id == local_id);
        video.ok_or_else(|| Failed::Isolate(format!("no video {local_id}")))
    }

    /// The files of the project that the video `local_id` reaches through its imports, in the order of the paths, with `package.json`
    /// and `package-lock.json`. The run loaded all its modules.
    pub fn files(&self, local_id: &str) -> Result<Vec<String>, Failure> {
        let video = self.run.videos.iter().find(|video| video.local_id == local_id);
        let video = video.ok_or_else(|| format!("no video {local_id}"))?;
        let RunVideo { playlist_theme, theme, thumbnail, chapters, .. } = video;
        let themes = [playlist_theme.as_ref(), theme.as_ref()].into_iter().flatten();
        let modules = [&self.run.theme, thumbnail].into_iter().chain(themes).chain(chapters);
        let graph = &self.graph;
        let known = |path: &String| {
            graph.known(path).ok_or_else(|| format!("the graph has no file {path}").into())
        };
        let modules = modules.map(known).collect::<Result<Vec<_>, Failure>>()?;
        let reached = graph.reach(&modules, Reach::Types).into_iter();
        let of_project = reached.filter(|id| graph.package(id.as_str()).is_none());
        let mut files: BTreeSet<String> = of_project.map(|id| id.to_string()).collect();
        files.extend(["package.json", "package-lock.json"].map(str::to_owned));
        Ok(files.into_iter().collect())
    }

    /// The name of the file `id` in the messages: its path from the working directory, or `node_modules/<name>/…` for a file
    /// of a package. `None`: it is a file of aula.
    pub fn name(&self, id: &str) -> Option<String> {
        if let Some(Package { name, folder }) = self.graph.package(id) {
            let path = resolve(&self.graph.folder().to_string_lossy(), id);
            let inside = relative(&folder.to_string_lossy(), &path);
            return (!name.starts_with("@beff/aula"))
                .then(|| format!("node_modules/{name}/{inside}"));
        }
        let is_file = !id.is_empty() && !id.starts_with('/') && !id.contains(":/");
        is_file.then(|| relative(&self.cwd, &resolve(&self.declared.folder, id)))
    }

    /// The file of the picture, the clip or the font `id`, that of an asset or of a timeline.
    pub fn media(&self, id: &str) -> Result<FileId, Failure> {
        self.graph.media(id).ok_or_else(|| format!("no import names the file {id}").into())
    }

    /// The name of the file `id` of an `embed`, and what the file is.
    fn probed(&self, id: &str) -> Result<(String, Result<Clip, String>), Failure> {
        let clip = self.graph.clip(&self.media(id)?)?;
        Ok((self.name(id).unwrap_or_else(|| id.to_owned()), clip))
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

/// What a command uses of the modules and the link ids that `aula.json` names. Only a problem of these parts stops it, and it
/// starts from these modules.
#[derive(Default)]
struct Used {
    /// The path of each part in the file, as `PartProblem` has it.
    parts: HashSet<String>,
    /// The path of each module.
    modules: Vec<String>,
}

impl Used {
    fn module(&mut self, part: String, path: &str) {
        self.parts.insert(part);
        self.modules.push(path.to_owned());
    }

    /// What `command` uses with the videos `local_ids`. A chapter that is not there is an error of the command.
    fn of(declared: &DeclaredProject, local_ids: &[String], command: &Command) -> Self {
        let given = &*command.positional;
        let link = match command.name {
            CommandName::Check => given.is_empty(),
            CommandName::Export | CommandName::Build | CommandName::BuildCloud => true,
            _ => false,
        };
        let mut used = Self::default();
        used.module("theme".to_owned(), &declared.theme);
        for ((_, _, at), video) in declared.json.videos().zip(&declared.videos) {
            let RunVideo { local_id, theme, playlist_theme, thumbnail, chapters, .. } = video;
            if !local_ids.contains(local_id) {
                continue;
            }
            if link {
                used.parts.insert(format!("{at}/linkId"));
            }
            if let Some(theme) = playlist_theme {
                let playlist = at.split("/videos/").next().unwrap_or_default();
                used.module(format!("{playlist}/theme"), theme);
            }
            if let Some(theme) = theme {
                used.module(format!("{at}/theme"), theme);
            }
            let plan = match command.name {
                CommandName::Check => {
                    run_targets(video.count(), given).map(|plan| (plan, given.is_empty()))
                }
                CommandName::Timeline => {
                    run_targets(video.count(), given).map(|plan| (plan, false))
                }
                CommandName::Preview => {
                    preview_targets(video.count(), given.get(1..).unwrap_or_default())
                }
                CommandName::Speak => {
                    run_targets(video.count(), given.get(1..).unwrap_or_default())
                        .map(|plan| (plan, false))
                }
                _ => run_targets(video.count(), &[]).map(|plan| (plan, true)),
            };
            let Ok((plan, with_thumbnail)) = plan else { continue };
            for chapter in plan.targets.iter().filter_map(|one| one.chapter.checked_sub(1)) {
                used.module(format!("{at}/chapters/{chapter}"), &chapters[chapter as usize]);
            }
            if with_thumbnail {
                used.module(format!("{at}/thumbnail"), thumbnail);
            }
        }
        used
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
    command: &Command,
    code: Option<String>,
) -> Result<Opened, Failure> {
    if State::of(scope).project.get().is_some() {
        return Err("a run opens one project".to_owned().into());
    }
    if let Err(problem) = check_version(scope, command.name, folder) {
        return Ok(Err(vec![problem]));
    }
    if let Some(wrong) = State::of(scope).wrong.take() {
        return wrong.map(Err).map_err(Failure::from);
    }
    let provided = modules::provided(scope)?;
    let state = State::of(scope);
    let env = state.host.env();
    let project = Project::read(Arc::clone(&state.files), env, folder, command, code, provided);
    let project = match project {
        Ok(project) => Arc::new(project),
        Err(problems) => return Ok(Err(problems)),
    };
    let _ = state.project.set(Arc::clone(&project));
    questions::start(scope, &project)?;
    Ok(Ok(project))
}

/// Makes `host.project`.
pub fn object<'s>(scope: &mut v8::PinScope<'s, '_>) -> v8::Local<'s, v8::Object> {
    let project = v8::Object::new(scope);
    method(scope, project, "load", load);
    method(scope, project, "name", name);
    method(scope, project, "place", place);
    method(scope, project, "defaultExport", default_export);
    method(scope, project, "exists", exists);
    method(scope, project, "mediaSize", media_size);
    method(scope, project, "readMedia", read_media);
    method(scope, project, "clip", clip);
    method(scope, project, "clipImage", clip_image);
    project
}

/// The open project. `None`: V8 has the exception.
fn opened(scope: Scope<'_, '_, '_>) -> Option<Arc<Project>> {
    let project = State::of(scope).project.get().cloned();
    settled(scope, project.ok_or_else(|| "no project is open".to_owned().into()))
}

/// `project.load(file)`: a promise of the exports of a module of `RunProject`.
fn load(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let id = project.graph.known(&file).ok_or_else(|| format!("aula.json names no {file}").into());
    if let Some(id) = settled(scope, id)
        && let Some(exports) = modules::load_file(scope, &id)
    {
        given.set(exports.into());
    }
}

/// `project.name(file)`: the name of a file in the messages, or null.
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
    let id = url.strip_prefix(TREE).and_then(|id| project.graph.known(id));
    let place = id.as_ref().map(|id| {
        let (line, col) = project.graph.original(id, (line, col)).unwrap_or((line, col));
        (id.as_str(), line, col)
    });
    answer(scope, given, &place);
}

/// `project.defaultExport(file)`: the line and the column of the default export of a module of the project, or null.
fn default_export(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let place = project.graph.known(&file).and_then(|id| project.graph.default_export(&id));
    answer(scope, given, &place);
}

/// `project.exists(path)`: whether the project has the file `path`, from the folder of its `aula.json`.
fn exists(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(path) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let at = resolve(&project.declared.folder, &path);
    given.set_bool(is_there(&*State::of(scope).files, Path::new(&at)));
}

/// `project.mediaSize(file)`: the size of a picture, a clip or a font that an import names, or null.
fn media_size(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let graph = &project.graph;
    let size = graph.media(&file).map(|id| graph.files.stat(&graph.path(&id), true));
    match size {
        Some(Ok((_, size))) => given.set(number(scope, size).into()),
        _ => given.set_null(),
    }
}

/// `project.readMedia(file)`: the bytes of a picture or a font.
fn read_media(scope: Scope<'_, '_, '_>, args: Args<'_>, mut given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    let read = project.media(&file).and_then(|id| project.graph.bytes(&id));
    if let Some(read) = settled(scope, read)
        && let Some(read) = bytes(scope, &read)
    {
        given.set(read.into());
    }
}

/// `project.clip(file, withImage)`: the kind and the length of the clip of an `embed`, or the error of its file.
fn clip(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let asked = arguments::<(String, bool)>(scope, &args, 2, "project.clip");
    let Some((file, with_image)) = asked else { return };
    let Some(project) = opened(scope) else { return };
    if let Some((name, probed)) = settled(scope, project.probed(&file)) {
        answer(scope, given, &clips::clip(&name, probed, with_image));
    }
}

/// `project.clipImage(file)`: nothing, or the error of a file that is not the picture of a sound.
fn clip_image(scope: Scope<'_, '_, '_>, args: Args<'_>, given: Return<'_>) {
    let Some(file) = text(scope, &args, 0) else { return };
    let Some(project) = opened(scope) else { return };
    if let Some((name, probed)) = settled(scope, project.probed(&file)) {
        answer(scope, given, &clips::clip_image(&name, probed));
    }
}
