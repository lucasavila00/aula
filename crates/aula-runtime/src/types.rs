//! The check of the types of a project (ADR 51), with the native TypeScript. `tsc` gets only the files of what the
//! command asks for: those that the themes, the chapters and the thumbnails of the command import with a statement, also
//! with `import type`, or with `import("…")` in a type.
//!
//! | The import of | What `tsc` gets |
//! | --- | --- |
//! | A file of the project | The file that the graph finds |
//! | A package | The types that its `package.json` names, or else the file that the graph finds |
//!
//! The `tsc` of a project stays open, and all runs of the project use it (`Open`). It keeps only the files that do not
//! change (`Base`). Each run makes its own program from its files. So a run sees each change of a file, a link or a package.

pub mod client;
pub mod found;
pub mod questions;
mod reader;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::Arc;

use aula_check::project_rules::modules::is_code_file;
use aula_diagnostic::{Diagnostic, Location, Severity};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::host::Failure;
use crate::imports::Place;
use crate::load::{File, Reach, is_declaration};
use crate::{TSCONFIG, lock, project};
use client::{Base, Open, Tsc};
use reader::Reader;

/// The codes of TypeScript for an import with no file, also one of no names (`import "./a.ts"`), and for one with no types.
const NO_MODULE: [u32; 2] = [2307, 2882];
const NO_TYPES: u32 = 7016;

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

/// A program of TypeScript: the files of one run.
struct Project {
    snapshot: Value,
    handle: Value,
    /// What finds the files of the imports.
    resolver: Value,
}

/// A file of the author, whose errors count: its absolute path, and what the graph read.
type Source = (String, Arc<File>);

/// The check of a project.
pub struct Check {
    tsc: Arc<Tsc>,
    reader: Reader,
    /// The types of the packages that aula provides, and of their dependencies: the absolute path of a `node_modules`
    /// folder.
    types: String,
    project: Arc<project::Project>,
}

/// The check of the types of `project`, with its `tsc` in `open`, or a new one of the program `tsc` (`Host::tsc`).
pub fn start(
    open: &Open,
    tsc: &Path,
    types: String,
    project: Arc<project::Project>,
) -> Result<Check, Failure> {
    let failed = |work: String| move |error| Failure::of_file(&error, &work);
    // `tsc` finds the types of the language next to itself, with no link in the path.
    let program = fs::canonicalize(tsc).map_err(failed(format!("find {}", tsc.display())))?;
    let language = program.parent().unwrap_or(&program).to_owned();
    let folder = project.graph.folder();
    let tsc = open.of(folder, tsc).map_err(failed("start the TypeScript of aula".to_owned()))?;
    let reader = Reader::new(Arc::clone(&project), language);
    Ok(Check { tsc, reader, types, project })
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
        let mut kept = lock(&tsc.base);
        if let Some(base) = &*kept {
            return Ok(Arc::clone(base));
        }
        let mut config: Value =
            serde_json::from_str(TSCONFIG).map_err(|error| error.to_string())?;
        // With no list, TypeScript looks for the files of the folder.
        config["files"] = json!([]);
        let folder = self.project.graph.folder().to_owned();
        let parsed: Value = self.ask(
            "parseJsonConfigFileContent",
            &json!({ "json": config, "configDirectory": folder }),
        )?;
        let options = parsed["options"].clone();
        let mut files = Vec::new();
        let mut provided = Vec::new();
        for name in &Arc::clone(&self.project).graph.provided {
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

    /// The type errors of the files of the command. None when the types are correct.
    pub fn findings(&mut self) -> Result<Vec<Diagnostic>, String> {
        let project = Arc::clone(&self.project);
        let graph = &project.graph;
        // V8 has the error of a chapter that does not load, and the other ones go on.
        let start = project.start.iter().filter(|id| graph.loads(id)).cloned();
        let files = graph.reach(&start.collect::<Vec<_>>(), Reach::Types);
        let own = files.iter().filter(|id| is_code_file(id.as_str()));
        let own = own.filter(|id| graph.package(id.as_str()).is_none());
        let own = own.filter_map(|id| {
            Some((graph.path(id).to_string_lossy().into_owned(), graph.file(id).ok()?))
        });
        let mut own: Vec<Source> = own.collect();
        let resolutions = self.resolutions(&own);
        let roots = own.iter().map(|(path, _)| &**path).filter(|path| is_checked(path));
        let program = self.program(&roots.collect::<Vec<_>>(), &resolutions)?;
        let known: HashSet<String> = self.ask(
            "getSourceFileNames",
            &json!({ "snapshot": program.snapshot, "project": program.handle }),
        )?;
        own.retain(|(path, _)| known.contains(path));
        let mut found = self.findings_of(&program, &own)?;
        let _: Value = self.ask("release", &json!({ "snapshot": program.snapshot }))?;
        let _: Value =
            self.ask("releaseModuleResolver", &json!({ "resolver": program.resolver }))?;
        // Each file has its findings together, in the order of its lines.
        found.sort_by(|a, b| a.location.cmp(&b.location));
        Ok(found.into_iter().map(|one| self.project.named(one)).collect())
    }

    /// What the imports of the files `own` name: TypeScript finds only the packages of aula by itself. An import with an
    /// error of aula has no file: what comes from it is `any`.
    fn resolutions(&mut self, own: &[Source]) -> Vec<Value> {
        let project = Arc::clone(&self.project);
        let graph = &project.graph;
        let mut found = BTreeMap::new();
        for (path, file) in own {
            let folder = Path::new(path).parent();
            for one in &file.imports {
                let specifier = &one.written.specifier;
                if graph.problem(&file.id, one).is_some() {
                    // Another file of the folder can have the import with no error.
                    found.entry((folder, specifier)).or_insert_with(|| json!({}));
                    continue;
                }
                let Some(target) = one.file() else { continue };
                if let Some(package) = graph.package(target.as_str()) {
                    self.reader.allow(package.folder);
                }
                let types = graph.types_of(&file.id, specifier, target);
                let types = types.map(|types| json!({ "resolvedFileName": types }));
                found.insert((folder, specifier), types.unwrap_or_else(|| json!({})));
            }
        }
        let entry = |((folder, specifier), result)| json!({ "moduleName": specifier, "containingDirectory": folder, "result": result });
        found.into_iter().map(entry).collect()
    }

    /// A new program of the files `roots` and all that they import. `resolutions` are what the imports name.
    fn program(&mut self, roots: &[&str], resolutions: &[Value]) -> Result<Project, String> {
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

    /// The errors of `sources`, each one as a warning: the code runs with it.
    fn findings_of(
        &mut self,
        project: &Project,
        sources: &[Source],
    ) -> Result<Vec<Diagnostic>, String> {
        let mut found = Vec::new();
        // The code that runs has the error of each import in it.
        let runs = self.project.graph.reach(&self.project.start, Reach::Runs);
        // The text of each import that has an error of aula. TypeScript has more errors there.
        let mut wrong: HashMap<&str, Vec<(Place, Place)>> = HashMap::new();
        for (path, file) in sources {
            for one in &file.imports {
                if let Some(problem) = self.project.graph.problem(&file.id, one) {
                    if !(one.written.runs && runs.contains(&file.id)) {
                        found.push(Diagnostic { severity: Severity::Warning, ..problem });
                    }
                    wrong.entry(path).or_default().push(one.written.span);
                }
            }
        }
        let checked: Vec<&str> =
            sources.iter().map(|(path, _)| &**path).filter(|path| is_checked(path)).collect();
        if checked.is_empty() {
            return Ok(found);
        }
        let ask = json!({
            "snapshot": project.snapshot,
            "project": project.handle,
            "files": checked,
        });
        let syntax: Option<Vec<TypeError>> = self.ask("getSyntacticDiagnostics", &ask)?;
        let types: Option<Vec<TypeError>> = self.ask("getSemanticDiagnostics", &ask)?;
        for one in syntax.into_iter().flatten().chain(types.unwrap_or_default()) {
            let Some((path, file)) = sources.iter().find(|(path, _)| *path == one.file_name) else {
                continue;
            };
            let at = place_of(&one);
            let mut wrong = wrong.get(&**path).into_iter().flatten();
            if is_no_error(file, &one) || wrong.any(|(start, end)| (*start..=*end).contains(&at)) {
                continue;
            }
            let place = Location::new(file.id.as_str(), at.0, at.1);
            let mut lines = Vec::new();
            one.message.add_to(&mut lines, 0);
            found.push(
                Diagnostic::warning(self.shown(&lines.join("\n")))
                    .code(format!("TS{}", one.code))
                    .at(place),
            );
        }
        Ok(found)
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
        shown.replace(&format!("{}/", self.project.graph.folder().display()), "")
    }
}

/// Whether the code runs with `error`, which is not in an import with an error of aula: a package with no types is `any`,
/// and so is a file that only the graph finds.
fn is_no_error(file: &File, error: &TypeError) -> bool {
    let at = place_of(error);
    let import = || file.imports.iter().any(|one| one.written.at == at);
    error.code == NO_TYPES || (NO_MODULE.contains(&error.code) && import())
}

/// The place where `error` starts.
fn place_of(error: &TypeError) -> Place {
    (error.start_position.line + 1, error.start_position.character + 1)
}

/// Whether aula checks the types of the file `path`: a TypeScript file with code.
fn is_checked(path: &str) -> bool {
    let code = [".ts", ".mts", ".cts"].iter().any(|end| path.ends_with(end));
    code && !is_declaration(Path::new(path))
}
