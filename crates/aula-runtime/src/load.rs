//! The loader of a project. When an import asks for a module, the loader finds its file, reads it, removes the types
//! and gives V8 the JavaScript. A file that no import asked for is never read.
//!
//! All the isolates of a run have one loader: it reads each file one time, so they all run the same text.

mod form;
mod graph;
mod packages;
mod tree;

use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::{Diagnostic, Location};
use aula_media::{extension, is_asset_file};
use aula_site::modules::in_package;
use oxc::allocator::Allocator;
use oxc::ast::ast::TaggedTemplateExpression;
use oxc::ast_visit::{VisitMut, walk_mut};
use oxc::codegen::{Codegen, CodegenOptions};
use oxc::diagnostics::OxcDiagnostic;
use oxc::parser::{ParseOptions, Parser};
use oxc::semantic::SemanticBuilder;
use oxc::span::{SPAN, SourceType};
use oxc::transformer::{TransformOptions, Transformer};
use serde::de::IgnoredAny;
use serde_json::json;

use crate::Files;
use crate::imports::{Attributes, How, Place, Written, imports, place_in};
use form::{only_types, required, wrong_form};
pub use graph::{Import, LazyGraph, Node};
pub use tree::Named;
use tree::{Tree, common_js};

/// The start of the URL of a module of the project, before its path in the tree.
pub const TREE: &str = "tree:///";

/// The code of an error that has no code of its own.
const ERROR: &str = "module-error";

/// The names that only a CommonJS module uses, with no `import` or `export` in it.
const COMMON_JS: [&str; 3] = ["module", "exports", "require"];

/// What a loader loads from. Each path is from the root of the tree.
pub struct Input {
    /// The absolute path of the root of the tree.
    pub root: String,
    /// The folder of `aula.json`: `""` for the root.
    pub folder: String,
    /// The text of the module `ENTRY`, which is no file.
    pub entry: String,
    /// The code on stdin of `aula draw`, a module that is no file too: its path and its text.
    pub code: Option<(String, String)>,
    /// The names of the packages that aula provides.
    pub provided: Vec<String>,
}

/// A module as V8 gets it.
pub struct Converted {
    pub code: String,
    /// The places of the code, in their order, each with its place in the file. From 0.
    map: Vec<(Place, Place)>,
}

/// The modules of the project of a run.
pub struct Loader {
    pub graph: LazyGraph,
    /// The files that an import loaded. The check of the types reads more.
    loaded: Mutex<BTreeSet<String>>,
}

/// The error `message`, at `place` in the module `path`.
pub fn module_error(message: String, path: &str, place: Option<Place>) -> Diagnostic {
    let place = place.map(|(line, col)| Location::new(path, line, col));
    Diagnostic::error(message).code(ERROR).at_opt(place)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Loader {
    pub fn new(files: Arc<dyn Files>, input: Input) -> Self {
        Self { graph: LazyGraph::new(Tree::new(files, input)), loaded: Mutex::default() }
    }

    pub fn input(&self) -> &Input {
        &self.graph.tree.input
    }

    /// What `specifier` names in the module `importer`, or the error, at the import.
    pub fn resolve(&self, importer: &str, specifier: &str) -> Result<Named, Diagnostic> {
        let node = self.graph.node(importer);
        let named = node.imports.iter().find(|one| one.written.specifier == specifier);
        let found = named.map_or_else(
            || Err(Diagnostic::error(format!("no import in the file has the text {specifier:?}"))),
            |one| one.to.clone(),
        );
        found.map_err(|problem| self.at_import(problem, importer, specifier))
    }

    /// What `import(specifier)` names in the module `importer`, with the attributes `with`, or the error, at the import.
    pub fn resolve_call(
        &self,
        importer: &str,
        specifier: &str,
        with: Attributes,
    ) -> Result<Named, Diagnostic> {
        let node = self.graph.node(importer);
        let calls = || {
            let calls = node.imports.iter().filter(|one| one.written.how == How::Lazy);
            calls.filter(|one| one.written.specifier == specifier)
        };
        let same = calls().find(|one| one.written.with.as_ref() == Some(&with));
        let problem = same.or_else(|| calls().next()).cloned().and_then(|mut one| {
            one.written.with = Some(with);
            error_of(importer, &one)
        });
        problem.map_or_else(|| self.resolve(importer, specifier), Err)
    }

    /// Whether the imports of the module `path` that run with it are right.
    pub fn check_imports(&self, path: &str) -> Result<(), Diagnostic> {
        let node = self.graph.node(path);
        let mut problems = node.imports.iter().filter(|one| one.written.runs).filter_map(|one| {
            let types = || Some(placed(only_types(one.file()?, &one.written)?, path, &one.written));
            error_of(path, one).or_else(types)
        });
        problems.next().map_or(Ok(()), Err)
    }

    /// The error of the import `one` of the module `importer`, at the import. The program loads the file of an `import()`
    /// later, and that of a type never: their errors are here too.
    pub fn problem(&self, importer: &str, one: &Import) -> Option<Diagnostic> {
        error_of(importer, one).or_else(|| self.common_js(importer, one))
    }

    /// The error of the import `one` of the module `importer`, when it is of a CommonJS module.
    fn common_js(&self, importer: &str, one: &Import) -> Option<Diagnostic> {
        let path = one.file().filter(|path| matches!(extension(path).as_str(), "js" | "mjs"))?;
        // An error in the text of the file has a place: it comes when the file loads.
        let node = self.graph.node(path);
        let problem = node.module.as_ref().err().filter(|problem| problem.location.is_none())?;
        Some(placed(problem.clone(), importer, &one.written))
    }

    /// The file on the disk that TypeScript reads for `specifier` in the module `importer`, when the program loads `path`:
    /// the types of the package or next to the file, and else the file. `None`: it has no types.
    pub fn types_of(&self, importer: &str, specifier: &str, path: &str) -> Option<PathBuf> {
        let packages = &self.graph.tree.packages;
        let declared = |specifier: &str| {
            packages.types(importer, specifier).filter(|found| is_declaration(found))
        };
        let file = packages.on_disk(path);
        let package = in_package(path);
        match extension(path).as_str() {
            "json" => Some(file),
            "js" | "mjs" => (if package { declared(specifier) } else { None })
                .or_else(|| declared(file.to_str()?))
                .or_else(|| (!package).then_some(file)),
            "ts" | "mts" if package => Some(declared(specifier).unwrap_or(file)),
            "ts" | "mts" => Some(file),
            _ => None,
        }
    }

    /// The path of `path` on the disk, with no link of a package in it.
    pub fn on_disk(&self, path: &str) -> PathBuf {
        self.graph.tree.packages.on_disk(path)
    }

    /// The folder on the disk of the package that has the file `path`.
    pub fn package_folder(&self, path: &str) -> Option<PathBuf> {
        self.graph.tree.packages.folder(path)
    }

    /// `problem` with a place: when it has none, that of the import of `specifier` in the module `importer`.
    pub fn at_import(
        &self,
        mut problem: Diagnostic,
        importer: &str,
        specifier: &str,
    ) -> Diagnostic {
        problem.code.get_or_insert_with(|| ERROR.to_owned());
        if problem.location.is_none()
            && let node = self.graph.node(importer)
            && let Some(one) = node.imports.iter().map(|one| &one.written).find(|one| {
                one.specifier == specifier && matches!(one.how, How::Import | How::Lazy)
            })
        {
            problem.location = Some(Location::new(importer, one.at.0, one.at.1));
        }
        problem
    }

    /// The file `path`, which an import loads.
    pub fn load(&self, path: &str) -> Arc<Node> {
        lock(&self.loaded).insert(path.to_owned());
        self.graph.node(path)
    }

    /// The path on the disk of the picture, the clip or the font `path`. `None`: no import of this run loaded it.
    pub fn asset(&self, path: &str) -> Option<PathBuf> {
        let loaded = is_asset_file(path) && lock(&self.loaded).contains(path);
        loaded.then(|| self.on_disk(path))
    }

    /// The pictures, the clips and the fonts that this run loaded.
    pub fn assets(&self) -> Vec<String> {
        lock(&self.loaded).iter().filter(|path| is_asset_file(path)).cloned().collect()
    }

    /// The lazy parts that loaded: each file that an `import()` names.
    pub fn parts(&self) -> BTreeSet<String> {
        let loaded = lock(&self.loaded);
        let mut parts = BTreeSet::new();
        for path in &*loaded {
            let node = self.graph.node(path);
            let lazy = node.imports.iter().filter(|one| one.written.how == How::Lazy);
            parts.extend(lazy.filter_map(Import::file).filter(|to| loaded.contains(*to)).cloned());
        }
        parts
    }

    /// The place in the file `path` of a place in its code. From 1. `None`: the code there is of no place in the file.
    pub fn original(&self, path: &str, (line, col): Place) -> Option<Place> {
        let node = lock(&self.loaded).contains(path).then(|| self.graph.node(path))?;
        let map = &node.module.as_ref().ok()?.map;
        let at = (line.checked_sub(1)?, col.checked_sub(1)?);
        let next = map.partition_point(|(code, _)| *code <= at);
        let (code, (line, col)) = map.get(next.checked_sub(1)?)?;
        (code.0 == at.0).then_some((line + 1, col + 1))
    }
}

/// The error of the name or of the form of the import `one` of the module `importer`.
fn error_of(importer: &str, Import { written, to }: &Import) -> Option<Diagnostic> {
    let problem = match to {
        Ok(Named::File(path)) if written.how == How::Require => Some(required(path, written)),
        Ok(Named::File(path)) => wrong_form(path, written),
        Ok(Named::Provided) if written.how == How::Require => Some(required("", written)),
        Ok(Named::Provided) => wrong_form(&written.specifier, written),
        Err(problem) => Some(problem.clone()),
    };
    problem.map(|problem| placed(problem, importer, written))
}

/// What V8 gets for the file `path`. `found` gets the imports in its text.
fn convert(tree: &Tree, path: &str, found: &mut Vec<Written>) -> Result<Converted, Diagnostic> {
    if is_asset_file(path) {
        // `assetModule` of `aula-engine` gives the same object.
        let file = json!(path);
        let code = format!(
            "export default Object.freeze({{ file: {file}, [Symbol.for(\"aula.asset\")]: true }});\n"
        );
        return Ok(Converted { code, map: Vec::new() });
    }
    let text = tree.read(path);
    let text =
        text.map_err(|error| module_error(format!("cannot read {path}: {error}"), path, None))?;
    if extension(path) == "json" {
        let text = text.trim_start_matches('\u{feff}');
        serde_json::from_str::<IgnoredAny>(text).map_err(|error| {
            let place = (error.line() as u32, error.column() as u32);
            module_error(error.to_string(), path, Some(place))
        })?;
        // As a part of the code, a key `__proto__` is another thing.
        let code = format!("export default JSON.parse({});\n", json!(text));
        return Ok(Converted { code, map: Vec::new() });
    }
    javascript(path, &text, found)
}

/// `problem` with a place: when it has none, that of the import `one` of the module `importer`.
fn placed(mut problem: Diagnostic, importer: &str, one: &Written) -> Diagnostic {
    problem.code.get_or_insert_with(|| ERROR.to_owned());
    if problem.location.is_none() {
        problem.location = Some(Location::new(importer, one.at.0, one.at.1));
    }
    problem
}

/// The error of an `import()` whose path is computed.
fn not_literal() -> Diagnostic {
    Diagnostic::error(
        "the code computes the path of this import: aula must know all the files before the code runs",
    )
    .code("import-not-literal")
    .hint("write one `import()` for each file, each with its path as a text, like `import(\"./one.ts\")`")
}

/// Whether the file `path` has only types.
pub fn is_declaration(path: &Path) -> bool {
    let name = path.to_string_lossy();
    [".d.ts", ".d.mts", ".d.cts"].iter().any(|end| name.ends_with(end))
}

/// The JavaScript of the module `path` with the text `text`. `found` gets its imports.
fn javascript(path: &str, text: &str, found: &mut Vec<Written>) -> Result<Converted, Diagnostic> {
    let is_javascript = matches!(extension(path).as_str(), "js" | "mjs");
    let kind = if is_javascript { SourceType::mjs() } else { SourceType::ts() };
    let failed = |one: &OxcDiagnostic| {
        let place = one.labels.first().map(|label| place_in(text, label.offset()));
        module_error(one.to_string(), path, place)
    };
    let allocator = Allocator::default();
    let options = ParseOptions { build_module_record: true, ..ParseOptions::default() };
    let parsed = Parser::new(&allocator, text, kind).with_options(options).parse();
    let mut program = parsed.program;
    *found = imports(&program, text);
    if let Some(one) = parsed.diagnostics.errors().next() {
        return Err(failed(one));
    }
    Tags.visit_program(&mut program);
    let checked =
        SemanticBuilder::new().with_check_syntax_error(true).with_enum_eval(true).build(&program);
    if let Some(one) = checked.diagnostics.errors().next() {
        return Err(failed(one));
    }
    let scoping = checked.semantic.into_scoping();
    let unknown = scoping.root_unresolved_references();
    if parsed.module_record.is_none_or(|one| !one.has_module_syntax)
        && unknown.keys().any(|name| COMMON_JS.contains(&name.as_str()))
    {
        return Err(common_js(path));
    }
    // The code can have a `require` of its own.
    if !unknown.keys().any(|name| name.as_str() == "require") {
        found.retain(|one| one.how != How::Require);
    }
    let changed = Transformer::new(&allocator, Path::new(path), &TransformOptions::default())
        .build_with_scoping(scoping, &mut program);
    if let Some(one) = changed.diagnostics.errors().next() {
        return Err(failed(one));
    }
    // The names that are only types are gone.
    let runs: HashSet<Place> = imports(&program, text)
        .into_iter()
        .filter(|one| matches!(one.how, How::Import | How::Computed | How::Require))
        .map(|one| one.at)
        .collect();
    for one in found {
        one.runs = runs.contains(&one.at);
    }
    let options =
        CodegenOptions { source_map_path: Some(PathBuf::from(path)), ..CodegenOptions::default() };
    let printed =
        Codegen::new().with_options(options).with_scoping(Some(changed.scoping)).build(&program);
    let tokens = printed.map.iter().flat_map(|map| map.get_tokens());
    let map = tokens
        .map(|one| {
            ((one.get_dst_line(), one.get_dst_col()), (one.get_src_line(), one.get_src_col()))
        })
        .collect();
    Ok(Converted { code: printed.code, map })
}

/// Removes the place of the template of each tagged template. V8 gives the place of the template to the frame of
/// the call of the tag. With no place of its own in the source map, it has the place of the tag: the start of
/// `say` in a text with the tag `say`.
struct Tags;

impl<'a> VisitMut<'a> for Tags {
    fn visit_tagged_template_expression(&mut self, it: &mut TaggedTemplateExpression<'a>) {
        it.quasi.span = SPAN;
        walk_mut::walk_tagged_template_expression(self, it);
    }
}
