//! The check of the types of a project (ADR 51), with the native TypeScript. `tsc` gets only the files of what the
//! command asks for:
//!
//! | The import of | What `tsc` gets |
//! | --- | --- |
//! | A lazy part that no code loaded | `PART`, a small declaration |
//! | The module of a video that the command does not use | No file: what comes from it is `any` |
//! | Another file of the project | The file that the loader finds |
//! | A package | The types that its `package.json` names, or else the file that the loader finds |
//!
//! It gets a file for each import when a file of the command imports it with a statement, also with `import type`.
//!
//! The `tsc` of a project stays open, and all runs of the project use it (`Open`). It keeps only the files that do not
//! change (`Base`). Each question makes its own program, and reads each file of the project again for that. So a run sees
//! each change of a file, a link or a package.

pub mod client;
pub mod questions;
mod reader;
pub mod verdict;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};
use std::{fs, iter};

use aula_diagnostic::{Diagnostic, Location};
use aula_site::modules::{TypesVideos, folder_of, in_folder, in_package};
use aula_site::project::ENTRY;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::host::Failure;
use crate::imports::{How, Place, Written};
use crate::load::{Named, is_declaration};
use crate::project;
use crate::{Files, TSCONFIG};
use client::{Base, Open, Tsc};
use reader::Reader;

/// The codes of TypeScript for an import with no file, also one of no names (`import "./a.ts"`), and for one with no types.
const NO_MODULE: [u32; 2] = [2307, 2882];
const NO_TYPES: u32 = 7016;

/// The file of a lazy part that no code loaded. `never` is right at each place, and changes no type next to it: `any`
/// hides the error of another part in the same list. Each other export is `never` too.
const PART: &str = "declare const part: {
  readonly default: never;
  readonly __esModule: true;
  readonly [name: string]: never;
};
export = part;
";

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

/// A program of TypeScript: the files of one question.
struct Project {
    snapshot: Value,
    handle: Value,
    /// What finds the files of the imports.
    resolver: Value,
}

/// A file of the author, whose errors count.
struct Source {
    /// Its absolute path.
    path: String,
    /// Its path from the root of the tree.
    name: String,
    imports: Vec<Written>,
}

/// What a check looks for: the errors of the entry and of all the lazy parts that loaded, without those that an earlier
/// question had.
pub struct Question {
    /// The lazy parts that load now.
    pub parts: Vec<String>,
    pub videos: TypesVideos,
}

/// The files of the author that a question has, and what their imports name.
#[derive(Default)]
struct Walk {
    /// Each file with its imports.
    files: BTreeMap<String, Vec<Written>>,
    /// Those whose errors count: a statement imports them, and not only the name of a type (`import("…").Name`).
    counted: HashSet<String>,
    /// Each file that they import but not with `import()`, also one of a package.
    named: HashSet<String>,
}

/// The check of a project.
pub struct Check {
    tsc: Arc<Tsc>,
    reader: Reader,
    /// The types of the packages that aula provides, and of their dependencies: the absolute path of a `node_modules`
    /// folder.
    types: String,
    /// The root of the tree, with no link in it.
    root: PathBuf,
    /// The lazy parts that loaded.
    parts: HashSet<String>,
    /// The files that a question had.
    seen: HashSet<String>,
    /// What finds the file of an import when the code runs.
    project: Arc<project::Project>,
    /// The file of the project that each file of a package is, when the package is a link into the project.
    linked: HashMap<String, Option<String>>,
}

/// The check of the types of `project`, with its `tsc` in `open`, or a new one of the program `tsc` (`Host::tsc`).
pub fn start(
    open: &Open,
    files: Arc<dyn Files>,
    tsc: &Path,
    types: String,
    project: Arc<project::Project>,
) -> Result<Check, Failure> {
    let failed = |work: String| move |error| Failure::of_file(&error, &work);
    let input = project.loader.input();
    let root =
        files.real(Path::new(&input.root)).map_err(failed(format!("find {}", input.root)))?;
    // `tsc` finds the types of the language next to itself, with no link in the path.
    let program = fs::canonicalize(tsc).map_err(failed(format!("find {}", tsc.display())))?;
    let language = program.parent().unwrap_or(&program).to_owned();
    let written = iter::once((ENTRY, &input.entry))
        .chain(input.code.as_ref().map(|(path, text)| (&**path, text)))
        .map(|(path, text)| (root.join(path), text.clone()))
        .chain([(part_in(&language), PART.to_owned())])
        .collect();
    let folder = root.join(&input.folder);
    let tsc =
        open.of(&folder, tsc, &root).map_err(failed("start the TypeScript of aula".to_owned()))?;
    Ok(Check {
        tsc,
        reader: Reader::new(files, language, written, folder),
        types,
        root,
        parts: HashSet::new(),
        seen: HashSet::new(),
        project,
        linked: HashMap::new(),
    })
}

/// The path of `PART`, in the folder of the program `tsc`.
fn part_in(language: &Path) -> PathBuf {
    language.join("part.d.ts")
}

impl Check {
    /// The `tsc` of the project.
    pub fn tsc(&self) -> Arc<Tsc> {
        Arc::clone(&self.tsc)
    }

    fn ask<T: DeserializeOwned>(&mut self, method: &str, params: &Value) -> Result<T, String> {
        self.tsc.ask(&mut self.reader, method, params)
    }

    /// What each program of the `tsc` starts from. The first check of the project makes it.
    pub fn base(&mut self) -> Result<Arc<Base>, String> {
        let tsc = self.tsc();
        let mut kept = tsc.base.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(base) = &*kept {
            return Ok(Arc::clone(base));
        }
        let part = part_in(self.reader.language());
        let mut config: Value =
            serde_json::from_str(TSCONFIG).map_err(|error| error.to_string())?;
        // With no list, TypeScript looks for the files of the folder.
        config["files"] = json!([part]);
        let parsed: Value = self.ask(
            "parseJsonConfigFileContent",
            &json!({ "json": config, "configDirectory": self.root }),
        )?;
        let options = parsed["options"].clone();
        let mut files = vec![part];
        let mut provided = Vec::new();
        for name in &Arc::clone(&self.project).loader.input().provided {
            let folder = Path::new(&self.types).join(name);
            let text = self.reader.text(&folder.join("package.json"));
            let text = text.ok_or_else(|| format!("aula has no types of {name}"))?;
            let manifest: Manifest = serde_json::from_str(&text)
                .map_err(|error| format!("the package.json of {name}: {error}"))?;
            let types = folder.join(manifest.exports.main.types.trim_start_matches("./"));
            provided.push(json!({ "moduleName": name, "result": { "resolvedFileName": types } }));
            files.push(types);
        }
        let made: Value = self.ask(
            "createSnapshot",
            &json!({ "createPrograms": [{ "rootFiles": files, "compilerOptions": options }] }),
        )?;
        let base = Arc::new(Base { snapshot: made["snapshot"].clone(), options, provided });
        *kept = Some(Arc::clone(&base));
        Ok(base)
    }

    /// The errors of `question`. None when the types are correct.
    pub fn errors(&mut self, question: Question) -> Result<Vec<Diagnostic>, String> {
        let Question { parts, videos: TypesVideos { used, unused } } = question;
        let parts: HashSet<String> = parts.into_iter().collect();
        self.parts.extend(parts.iter().cloned());
        let mut walk = Walk::default();
        let of_command = self.parts.iter().cloned().chain(used).collect();
        self.walk(of_command, &HashSet::new(), &mut walk);
        let unused: HashSet<String> = unused.into_iter().collect();
        self.walk(vec![ENTRY.to_owned()], &unused, &mut walk);
        let resolutions = self.resolutions(&walk);

        // A file with the `import()` of a part that loads now has a new type there.
        let mut asked = Vec::new();
        for (name, imports) in &walk.files {
            // aula wrote the entry.
            if name == ENTRY || !walk.counted.contains(name) {
                continue;
            }
            let new = self.seen.insert(name.clone());
            let mut lazy = imports.iter().filter(|one| one.how == How::Lazy);
            let loads = |one: &Written| {
                self.target(name, &one.specifier).is_some_and(|target| parts.contains(&target))
            };
            if new || lazy.any(loads) {
                asked.push(name.clone());
            }
        }
        let roots = iter::once(ENTRY)
            .chain(asked.iter().map(String::as_str))
            .filter(|name| is_checked(name));
        let roots: Vec<PathBuf> = roots.map(|name| self.root.join(name)).collect();
        let project = self.program(&roots, &resolutions)?;
        let known: HashSet<String> = self.ask(
            "getSourceFileNames",
            &json!({ "snapshot": project.snapshot, "project": project.handle }),
        )?;
        let sources: Vec<Source> = asked
            .into_iter()
            .filter_map(|name| {
                let path = self.root.join(&name).to_string_lossy().into_owned();
                let imports = walk.files.remove(&name)?;
                known.contains(&path).then_some(Source { path, name, imports })
            })
            .collect();
        let mut errors = self.errors_of(&project, &sources)?;
        let _: Value = self.ask("release", &json!({ "snapshot": project.snapshot }))?;
        let _: Value =
            self.ask("releaseModuleResolver", &json!({ "resolver": project.resolver }))?;
        // Each file has its errors together, in the order of its lines.
        errors.sort_by(|a, b| a.location.cmp(&b.location));
        Ok(errors.into_iter().map(|one| self.project.named(one)).collect())
    }

    /// The file that `specifier` names in the module `importer`: one of the project when a package is a link to it.
    fn target(&mut self, importer: &str, specifier: &str) -> Option<String> {
        let Ok(Named::File(path)) = self.project.loader.resolve(importer, specifier) else {
            return None;
        };
        if !in_package(&path) {
            return Some(path);
        }
        let Self { linked, root, project, .. } = self;
        let found = linked.entry(path.clone()).or_insert_with(|| {
            let real = project.loader.on_disk(&path);
            let name = real.strip_prefix(root).ok()?.to_string_lossy().into_owned();
            (in_folder(&project.loader.input().folder, &name) && !in_package(&name)).then_some(name)
        });
        Some(found.clone().unwrap_or(path))
    }

    /// Adds `files`, and the files that they import with a statement, but no file of `unused` that is not in `walk`.
    fn walk(&mut self, files: Vec<String>, unused: &HashSet<String>, walk: &mut Walk) {
        let mut waiting: Vec<_> = files.into_iter().map(|name| (name, true)).collect();
        while let Some((name, counts)) = waiting.pop() {
            // A package is not the author's.
            if in_package(&name) || !is_code(&name) {
                continue;
            }
            let counts_now = counts && walk.counted.insert(name.clone());
            if !counts_now && walk.files.contains_key(&name) {
                continue;
            }
            let imports = self.project.loader.imports(&name);
            for one in &imports {
                if matches!(one.how, How::Lazy | How::Computed | How::Require) {
                    continue;
                }
                let Some(target) = self.target(&name, &one.specifier) else { continue };
                if unused.contains(&target) && !walk.files.contains_key(&target) {
                    continue;
                }
                walk.named.insert(target.clone());
                waiting.push((target, counts && one.how != How::TypeName));
            }
            walk.files.insert(name, imports);
        }
    }

    /// What the imports of the files of `walk` name: TypeScript finds only the packages of aula by itself. An import with an
    /// error of aula has no file: what comes from it is `any`.
    fn resolutions(&mut self, walk: &Walk) -> Vec<Value> {
        let project = Arc::clone(&self.project);
        let loader = &project.loader;
        let part = part_in(self.reader.language());
        let mut found = BTreeMap::new();
        for (name, imports) in &walk.files {
            for one in imports {
                let Written { specifier, how, .. } = one;
                if *how == How::Computed {
                    continue;
                }
                let file = if loader.problem(name, one).is_some() {
                    None
                } else {
                    let Some(target) = self.target(name, specifier) else { continue };
                    let has = walk.files.contains_key(&target)
                        || walk.named.contains(&target)
                        || self.parts.contains(&target);
                    if has {
                        if let Some(package) = loader.package_folder(&target) {
                            self.reader.allow(package);
                        }
                        let types = loader.types_of(name, specifier, &target);
                        types.map(|types| self.reader.real(&types))
                    } else {
                        (*how == How::Lazy).then(|| part.clone())
                    }
                };
                let result =
                    file.map_or_else(|| json!({}), |file| json!({ "resolvedFileName": file }));
                found.insert((folder_of(name), specifier), result);
            }
        }
        found
            .into_iter()
            .map(|((folder, specifier), result)| {
                json!({
                    "moduleName": specifier,
                    "containingDirectory": self.root.join(folder),
                    "result": result,
                })
            })
            .collect()
    }

    /// A new program of the files `roots` and all that they import. `resolutions` are what the imports name.
    fn program(&mut self, roots: &[PathBuf], resolutions: &[Value]) -> Result<Project, String> {
        let base = self.base()?;
        let entries: Vec<&Value> = base.provided.iter().chain(resolutions).collect();
        let resolver: Value = self.ask(
            "createModuleResolver",
            &json!({
                "compilerOptions": base.options,
                "moduleResolutions": { "fallback": "resolve", "entries": entries },
            }),
        )?;
        let made: Value = self.ask(
            "updateSnapshot",
            &json!({
                "snapshot": base.snapshot,
                "changes": { "createPrograms": [{
                    "rootFiles": roots,
                    "compilerOptions": base.options,
                    "options": { "moduleResolver": resolver },
                }] },
            }),
        )?;
        let handle = made["projects"][0]["handle"].clone();
        Ok(Project { snapshot: made["snapshot"].clone(), handle, resolver })
    }

    /// The errors of `sources`.
    fn errors_of(
        &mut self,
        project: &Project,
        sources: &[Source],
    ) -> Result<Vec<Diagnostic>, String> {
        let mut errors = Vec::new();
        // The text of each import that has an error of aula. TypeScript has more errors there.
        let mut wrong: HashMap<&str, Vec<(Place, Place)>> = HashMap::new();
        for source in sources {
            for one in &source.imports {
                if let Some(problem) = self.project.loader.problem(&source.name, one) {
                    errors.push(problem);
                    wrong.entry(&source.path).or_default().push(one.span);
                }
            }
        }
        let checked: Vec<&str> =
            sources.iter().map(|one| &*one.path).filter(|path| is_checked(path)).collect();
        if checked.is_empty() {
            return Ok(errors);
        }
        let ask = json!({
            "snapshot": project.snapshot,
            "project": project.handle,
            "files": checked,
        });
        let syntax: Option<Vec<TypeError>> = self.ask("getSyntacticDiagnostics", &ask)?;
        let types: Option<Vec<TypeError>> = self.ask("getSemanticDiagnostics", &ask)?;
        for one in syntax.into_iter().flatten().chain(types.unwrap_or_default()) {
            let Some(source) = sources.iter().find(|source| source.path == one.file_name) else {
                continue;
            };
            let at = place_of(&one);
            let mut wrong = wrong.get(&*source.path).into_iter().flatten();
            if is_no_error(source, &one) || wrong.any(|(start, end)| (*start..=*end).contains(&at))
            {
                continue;
            }
            let place = Location::new(&source.name, at.0, at.1);
            let mut lines = Vec::new();
            one.message.add_to(&mut lines, 0);
            errors.push(
                Diagnostic::error(self.shown(&lines.join("\n")))
                    .code(format!("TS{}", one.code))
                    .at(place),
            );
        }
        Ok(errors)
    }

    /// `text` as aula shows it. `typeof import("…")` has the path of a module: from the project, or the name of the
    /// package of aula.
    fn shown(&self, text: &str) -> String {
        const PACKAGE: &str = "import(\"@beff/";
        let text = text.replace(&format!("{}/", self.types), "");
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

/// Whether the code runs with `error`, which is not in an import with an error of aula: a package with no types is `any`,
/// and so is a file that only the loader finds.
fn is_no_error(source: &Source, error: &TypeError) -> bool {
    let at = place_of(error);
    let import = || source.imports.iter().any(|one| one.at == at);
    error.code == NO_TYPES || (NO_MODULE.contains(&error.code) && import())
}

/// The place where `error` starts.
fn place_of(error: &TypeError) -> Place {
    (error.start_position.line + 1, error.start_position.character + 1)
}

/// Whether the file `path` can have imports.
fn is_code(path: &str) -> bool {
    [".ts", ".mts", ".js", ".mjs"].iter().any(|end| path.ends_with(end))
}

/// Whether aula checks the types of the file `path`: a TypeScript file with code.
fn is_checked(path: &str) -> bool {
    let code = [".ts", ".mts", ".cts"].iter().any(|end| path.ends_with(end));
    code && !is_declaration(Path::new(path))
}
