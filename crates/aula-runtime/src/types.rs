//! The check of the types of a repository (ADR 51), with the native TypeScript. The types of a file are correct before
//! its code runs:
//!
//! | When | The files whose errors count |
//! | --- | --- |
//! | The videos load | The entry, the theme, and the files that they import with a statement |
//! | A lazy part loads | Its module, and the files that it imports with a statement |
//!
//! TypeScript reads the other files too, for the types of an `import()`. An error at the `import()` of a module that
//! no code loaded waits until a code loads it.
//!
//! The `tsc` of a project stays open, and all runs of the project use it (`Open`). Each run makes its own program in it,
//! and reads each file again for that. So a run sees each change of a file, a link or a package.

pub mod client;
pub mod questions;
mod reader;

use std::collections::{HashMap, HashSet};
use std::iter;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_diagnostic::{Diagnostic, Location};
use aula_site::bundle::{TypesBundle, TypesInput, in_folder, outside_import};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::host::Failure;
use crate::imports::{How, Place, Written, imports_of};
use crate::{Files, TSCONFIG};
use client::{Open, Tsc};
use reader::Reader;

/// The codes of TypeScript for an import with no file, and for one with no types.
const NO_MODULE: u32 = 2307;
const NO_TYPES: u32 = 7016;

/// The kind of module of each file: `esnext`.
const ES_MODULE: u32 = 99;

/// An error of TypeScript.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TypeError {
    file_name: String,
    /// From 0. A column counts UTF-16 units.
    start_position: Position,
    code: u32,
    #[serde(flatten)]
    message: Text,
}

#[derive(Deserialize)]
struct Position {
    line: u32,
    character: u32,
}

/// The text of an error, and the texts that say why.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Text {
    text: String,
    message_chain: Option<Vec<Text>>,
}

impl Text {
    /// Adds the lines of the text to `lines`, `depth` levels to the right.
    fn add_to(&self, lines: &mut Vec<String>, depth: usize) {
        lines.push(format!("{}{}", "  ".repeat(depth), self.text));
        for more in self.message_chain.iter().flatten() {
            more.add_to(lines, depth + 1);
        }
    }
}

/// The part of the answer about a file that the check uses.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct About {
    #[serde(default)]
    is_from_external_library: bool,
}

/// The part of a resolved import that the check uses.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Resolved {
    resolved_file_name: Option<String>,
}

/// The part of a `package.json` that names its types.
#[derive(Deserialize)]
struct Manifest {
    exports: Exports,
}

#[derive(Deserialize)]
struct Exports {
    #[serde(rename = ".")]
    main: Types,
}

#[derive(Deserialize)]
struct Types {
    types: String,
}

/// A program of TypeScript: the entry and all that it imports.
struct Project {
    snapshot: Value,
    handle: Value,
    /// What finds the packages of aula.
    resolver: Value,
    /// The absolute paths of its files.
    files: HashSet<String>,
}

/// A file of the author, whose errors count.
struct Source {
    /// Its absolute path.
    path: String,
    /// Its path from the root of the tree.
    name: String,
    imports: Vec<Written>,
    /// The span of each `import()`, and the path of the file that it names.
    lazy: Vec<((Place, Place), String)>,
}

/// What a check asks for.
pub enum Ask {
    /// The errors of the entry.
    Bundled(TypesBundle),
    /// The errors of the modules of these lazy parts, which load now.
    Load(Vec<String>),
}

/// The check of a repository.
pub struct Check {
    tsc: Arc<Tsc>,
    reader: Reader,
    input: TypesInput,
    /// `root` with no link in it.
    root: PathBuf,
    project: Option<Project>,
    /// The files that a question had, by their absolute paths.
    seen: HashSet<String>,
    /// The errors at an `import()` of a module that no code loaded, by the path of the module.
    later: HashMap<String, Vec<Diagnostic>>,
    broken: Vec<Diagnostic>,
    /// The names in the imports of each file that the bundler found.
    found: HashMap<String, HashSet<String>>,
}

/// The check of the repository `input`, with its `tsc` in `open`, or a new one of the program `tsc` (`Host::tsc`).
pub fn start(
    open: &Open,
    files: Arc<dyn Files>,
    tsc: &Path,
    input: TypesInput,
) -> Result<Check, Failure> {
    let failed = |what: &str| {
        let what = what.to_owned();
        move |error| Failure::of_file(&error, &what)
    };
    let root = files.real(Path::new(&input.root)).map_err(failed("realpath"))?;
    let language = tsc.parent().unwrap_or(tsc).to_owned();
    let written = iter::once((&input.entry, &input.text))
        .chain(input.stdin.as_ref().map(|(path, text)| (path, text)))
        .map(|(path, text)| (root.join(path), text.clone()))
        .collect();
    let folder = root.join(&input.folder);
    let tsc = open.of(&folder, tsc, &root).map_err(failed("start the TypeScript of aula"))?;
    Ok(Check {
        tsc,
        reader: Reader::new(files, language, written, folder),
        input,
        root,
        project: None,
        seen: HashSet::new(),
        later: HashMap::new(),
        broken: Vec::new(),
        found: HashMap::new(),
    })
}

impl Check {
    /// The `tsc` of the project.
    pub fn tsc(&self) -> Arc<Tsc> {
        Arc::clone(&self.tsc)
    }

    /// Reads the project, before the first question.
    pub fn open(&mut self) -> Result<(), String> {
        let Self { tsc, reader, input, root, .. } = self;
        let mut config: Value =
            serde_json::from_str(TSCONFIG).map_err(|error| error.to_string())?;
        let entry = root.join(&input.entry);
        // With no list, TypeScript looks for the files of the folder.
        config["files"] = json!([entry]);
        let parsed: Value = tsc.ask(
            reader,
            "parseJsonConfigFileContent",
            &json!({ "json": config, "configDirectory": root }),
        )?;
        let options = &parsed["options"];
        let mut provided = Vec::new();
        for name in &input.provided {
            let folder = Path::new(&input.types).join(name);
            let text = reader.text(&folder.join("package.json"));
            let text = text.ok_or_else(|| format!("aula has no types of {name}"))?;
            let manifest: Manifest = serde_json::from_str(&text)
                .map_err(|error| format!("the package.json of {name}: {error}"))?;
            let types = folder.join(manifest.exports.main.types.trim_start_matches("./"));
            provided.push(json!({ "moduleName": name, "result": { "resolvedFileName": types } }));
        }
        let resolver: Value = tsc.ask(
            reader,
            "createModuleResolver",
            &json!({
                "compilerOptions": options,
                "moduleResolutions": { "fallback": "resolve", "entries": provided },
            }),
        )?;
        let made: Value = tsc.ask(
            reader,
            "createSnapshot",
            &json!({ "createPrograms": [{
                "rootFiles": [entry],
                "compilerOptions": options,
                "options": { "moduleResolver": resolver },
            }] }),
        )?;
        let (snapshot, handle) = (made["snapshot"].clone(), made["projects"][0]["handle"].clone());
        let files = tsc.ask(
            reader,
            "getSourceFileNames",
            &json!({ "snapshot": snapshot, "project": handle }),
        )?;
        self.project = Some(Project { snapshot, handle, resolver, files });
        Ok(())
    }

    /// Frees the program in `tsc`, at the end of the run.
    pub fn close(mut self) -> Result<(), String> {
        let Some(Project { snapshot, resolver, .. }) = self.project.take() else { return Ok(()) };
        let Self { tsc, reader, .. } = &mut self;
        let _: Value = tsc.ask(reader, "release", &json!({ "snapshot": snapshot }))?;
        let _: Value =
            tsc.ask(reader, "releaseModuleResolver", &json!({ "resolver": resolver }))?;
        Ok(())
    }

    /// The errors of what `ask` asks for. None when the types are correct.
    pub fn errors(&mut self, ask: Ask) -> Result<Vec<Diagnostic>, String> {
        let modules = match ask {
            Ask::Bundled(TypesBundle { broken, found, .. }) => {
                self.broken = broken;
                self.found = found
                    .into_iter()
                    .map(|(file, names)| (file, names.into_iter().collect()))
                    .collect();
                vec![self.input.entry.clone()]
            }
            Ask::Load(modules) => modules,
        };
        let paths: Vec<String> = modules
            .iter()
            .map(|module| self.root.join(module).to_string_lossy().into_owned())
            .collect();
        let mut errors: Vec<Diagnostic> =
            paths.iter().filter_map(|path| self.later.remove(path)).flatten().collect();
        let sources = self.sources(paths)?;
        errors.extend(self.errors_of(&sources)?);
        if errors.is_empty() {
            return Ok(errors);
        }
        let of_these = |one: &&Diagnostic| {
            let file = one.location.as_ref().map(|at| &at.file);
            sources.iter().any(|source| Some(&source.name) == file)
        };
        errors.extend(self.broken.iter().filter(of_these).cloned());
        // Each file has its errors together, in the order of its lines.
        errors.sort_by(|a, b| a.location.cmp(&b.location));
        Ok(errors)
    }

    /// Asks `method` about the program, with the fields `more`.
    fn ask<T: DeserializeOwned>(&mut self, method: &str, mut more: Value) -> Result<T, String> {
        if let Some(Project { snapshot, handle, .. }) = &self.project {
            more["snapshot"] = snapshot.clone();
            more["project"] = handle.clone();
        }
        self.tsc.ask(&mut self.reader, method, &more)
    }

    /// The files of the author among `paths` and the files that they import with a statement, without those that
    /// an earlier question had.
    fn sources(&mut self, paths: Vec<String>) -> Result<Vec<Source>, String> {
        let mut sources = Vec::new();
        let mut waiting = paths;
        while let Some(path) = waiting.pop() {
            let known = self.project.as_ref().is_some_and(|project| project.files.contains(&path));
            if !known || !self.seen.insert(path.clone()) {
                continue;
            }
            let Ok(name) = Path::new(&path).strip_prefix(&self.root) else { continue };
            let name = name.to_string_lossy().into_owned();
            // A package is not the author's.
            let about: About = self.ask("getSourceFileMetadata", json!({ "file": path }))?;
            let stdin = self.input.stdin.as_ref().map(|(path, _)| path);
            let written = name == self.input.entry || Some(&name) == stdin;
            if about.is_from_external_library || !written && !in_folder(&self.input.folder, &name) {
                continue;
            }
            let text = self.reader.text(Path::new(&path)).unwrap_or_default();
            let imports = imports_of(&text);
            let mut lazy = Vec::new();
            for one in &imports {
                let provided = self.input.provided.contains(&one.specifier);
                if provided || matches!(one.how, How::Require | How::TypeName) {
                    continue;
                }
                let question =
                    json!({ "file": path, "moduleName": one.specifier, "mode": ES_MODULE });
                let resolved: Option<Resolved> = self.ask("getResolvedModule", question)?;
                let Some(file) = resolved.and_then(|one| one.resolved_file_name) else { continue };
                if one.how == How::Lazy {
                    lazy.push((one.whole, file));
                } else {
                    waiting.push(file);
                }
            }
            sources.push(Source { path, name, imports, lazy });
        }
        Ok(sources)
    }

    /// The errors of `sources`.
    fn errors_of(&mut self, sources: &[Source]) -> Result<Vec<Diagnostic>, String> {
        let entry = self.input.entry.clone();
        let own = || sources.iter().filter(|source| source.name != entry);
        let checked: Vec<&str> =
            own().map(|one| &*one.path).filter(|path| is_checked(path)).collect();
        if checked.is_empty() {
            return Ok(Vec::new());
        }
        let ask = json!({ "files": checked });
        let syntax: Option<Vec<TypeError>> = self.ask("getSyntacticDiagnostics", ask.clone())?;
        let types: Option<Vec<TypeError>> = self.ask("getSemanticDiagnostics", ask)?;
        let syntax = syntax.unwrap_or_default();
        let broken = |file: &str| {
            self.broken.iter().filter_map(|one| one.location.as_ref()).any(|at| at.file == file)
        };
        // The bundler has the syntax error already, and the types of such a file mean nothing.
        let unreadable: HashSet<String> = own()
            .filter(|source| syntax.iter().any(|one| one.file_name == source.path))
            .filter(|source| broken(&source.name))
            .map(|source| source.path.clone())
            .collect();
        let mut known: HashSet<Location> =
            self.broken.iter().filter_map(|one| one.location.clone()).collect();
        let mut errors = Vec::new();
        for source in own() {
            for Written { specifier, at, .. } in &source.imports {
                let problem = outside_import(&self.input.folder, &source.name, specifier);
                let Some(problem) = problem else { continue };
                let place = Location::new(&source.name, at.0, at.1);
                // TypeScript has an error at the same place: it does not get the file.
                if known.insert(place.clone()) {
                    errors.push(problem.at(place));
                }
            }
        }
        for one in syntax.into_iter().chain(types.unwrap_or_default()) {
            let Some(source) = own().find(|source| source.path == one.file_name) else { continue };
            if unreadable.contains(&source.path) || self.is_no_error(source, &one) {
                continue;
            }
            let at = place_of(&one);
            let place = Location::new(&source.name, at.0, at.1);
            if known.contains(&place) {
                continue;
            }
            let mut lines = Vec::new();
            one.message.add_to(&mut lines, 0);
            let error = Diagnostic::error(self.shown(&lines.join("\n")))
                .code(format!("TS{}", one.code))
                .at(place);
            let lazy = source.lazy.iter().find(|((start, end), _)| *start <= at && at < *end);
            match lazy.filter(|(_, module)| !self.seen.contains(module)) {
                Some((_, module)) => self.later.entry(module.clone()).or_default().push(error),
                None => errors.push(error),
            }
        }
        Ok(errors)
    }

    /// Whether the code runs with `error`: a package with no types is `any`, and so is a file that only the bundler
    /// finds.
    fn is_no_error(&self, source: &Source, error: &TypeError) -> bool {
        if error.code != NO_MODULE {
            return error.code == NO_TYPES;
        }
        let at = place_of(error);
        let written = source.imports.iter().find(|one| one.at == at);
        written.is_some_and(|one| {
            self.found.get(&source.name).is_some_and(|names| names.contains(&one.specifier))
        })
    }

    /// `text` as aula shows it. `typeof import("…")` has the path of a module: from the project, or the name of the
    /// package of aula.
    fn shown(&self, text: &str) -> String {
        const PACKAGE: &str = "import(\"@beff/";
        let text = text.replace(&format!("{}/", self.input.types), "");
        let mut parts = text.split(PACKAGE);
        let mut shown = parts.next().unwrap_or_default().to_owned();
        for part in parts {
            let (path, rest) = part.split_once('"').unwrap_or((part, ""));
            let name = path.split('/').next().unwrap_or(path);
            shown.extend([PACKAGE, name, "\"", rest]);
        }
        shown.replace(&format!("{}/", self.root.display()), "")
    }
}

/// The place where `error` starts.
fn place_of(error: &TypeError) -> Place {
    (error.start_position.line + 1, error.start_position.character + 1)
}

/// Whether aula checks the types of the file `path`: a TypeScript file with code.
fn is_checked(path: &str) -> bool {
    let code = [".ts", ".mts", ".cts"].iter().any(|end| path.ends_with(end));
    code && ![".d.ts", ".d.mts", ".d.cts"].iter().any(|end| path.ends_with(end))
}
