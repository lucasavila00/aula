//! The loader of a project. When an import asks for a module, the loader finds its file, reads it, removes the types
//! and gives V8 the JavaScript. A file that no import asked for is never read.
//!
//! All the isolates of a run have one loader: it reads each file one time, so they all run the same text.

mod form;
mod packages;
mod tree;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::{Diagnostic, Location};
use aula_media::{extension, is_asset_file};
use aula_site::modules::{ModuleGraph, ModuleImport, ModuleImports, ModulePart, in_package};
use aula_site::project::ENTRY;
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
use crate::imports::{Attributes, How, Place, Written, imports, imports_of, place_in};
use form::{only_types, required, wrong_form};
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
#[derive(Default)]
pub struct Converted {
    pub code: String,
    /// The places of the code, in their order, each with its place in the file. From 0.
    map: Vec<(Place, Place)>,
    /// The imports in the file, also those of types.
    imports: Vec<Written>,
    /// The places of the imports that must be right before the code runs: all but those of types and those that load later.
    runs: HashSet<Place>,
}

/// The modules of the project of a run.
pub struct Loader {
    tree: Tree,
    modules: Mutex<BTreeMap<String, Result<Arc<Converted>, Diagnostic>>>,
    /// What each name in an import names, by the module that has the import.
    named: Mutex<HashMap<(String, String), Result<Named, Diagnostic>>>,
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
        Self { tree: Tree::new(files, input), modules: Mutex::default(), named: Mutex::default() }
    }

    pub fn input(&self) -> &Input {
        &self.tree.input
    }

    /// What `specifier` names in the module `importer`, or the error, at the import.
    pub fn resolve(&self, importer: &str, specifier: &str) -> Result<Named, Diagnostic> {
        let key = (importer.to_owned(), specifier.to_owned());
        let mut named = lock(&self.named);
        let found = named.entry(key).or_insert_with(|| self.tree.resolve(importer, specifier));
        found.clone().map_err(|problem| self.at_import(problem, importer, specifier))
    }

    /// What `import(specifier)` names in the module `importer`, with the attributes `with`, or the error, at the import.
    pub fn resolve_call(
        &self,
        importer: &str,
        specifier: &str,
        with: Attributes,
    ) -> Result<Named, Diagnostic> {
        let imports = self.imports(importer);
        let calls =
            || imports.iter().filter(|one| one.how == How::Lazy && one.specifier == specifier);
        let same = calls().find(|one| one.with.as_ref() == Some(&with));
        let problem = same.or_else(|| calls().next()).cloned().and_then(|mut one| {
            one.with = Some(with);
            self.error_of(importer, &one)
        });
        problem.map_or_else(|| self.resolve(importer, specifier), Err)
    }

    /// Whether the imports of the module `path` that run with it are right. The module loaded.
    pub fn check_imports(&self, path: &str) -> Result<(), Diagnostic> {
        let Some(Ok(module)) = lock(&self.modules).get(path).cloned() else { return Ok(()) };
        let runs = module.imports.iter().filter(|one| module.runs.contains(&one.at));
        let mut problems = runs.filter_map(|one| {
            self.error_of(path, one).or_else(|| match self.resolve(path, &one.specifier) {
                Ok(Named::File(file)) => only_types(&file, one).map(|it| placed(it, path, one)),
                _ => None,
            })
        });
        let problem = problems.next();
        problem.map_or(Ok(()), Err)
    }

    /// The error of the import `one` of the module `importer`, at the import. The program loads the file of an `import()`
    /// later, and that of a type never: their errors are here too.
    pub fn problem(&self, importer: &str, one: &Written) -> Option<Diagnostic> {
        self.error_of(importer, one).or_else(|| self.common_js(importer, one))
    }

    /// The error of the name or of the form of the import `one` of the module `importer`.
    fn error_of(&self, importer: &str, one: &Written) -> Option<Diagnostic> {
        if one.how == How::Computed {
            return Some(placed(not_literal(), importer, one));
        }
        let problem = match self.resolve(importer, &one.specifier) {
            Ok(Named::File(path)) if one.how == How::Require => Some(required(&path, one)),
            Ok(Named::File(path)) => wrong_form(&path, one),
            Ok(Named::Provided) if one.how == How::Require => Some(required("", one)),
            Ok(Named::Provided) => wrong_form(&one.specifier, one),
            Err(problem) => Some(problem),
        };
        problem.map(|problem| placed(problem, importer, one))
    }

    /// The error of the import `one` of the module `importer`, when it is of a CommonJS module.
    fn common_js(&self, importer: &str, one: &Written) -> Option<Diagnostic> {
        let Ok(Named::File(path)) = self.resolve(importer, &one.specifier) else { return None };
        if !matches!(extension(&path).as_str(), "js" | "mjs") {
            return None;
        }
        let loaded = lock(&self.modules).get(&path).cloned();
        let error = loaded.map_or_else(|| self.convert(&path).err(), Result::err);
        // An error in the text of the file has a place: it comes when the file loads.
        let problem = error.filter(|problem| problem.location.is_none());
        problem.map(|problem| placed(problem, importer, one))
    }

    /// The file on the disk that TypeScript reads for `specifier` in the module `importer`, when the program loads `path`:
    /// the types of the package or next to the file, and else the file. `None`: it has no types.
    pub fn types_of(&self, importer: &str, specifier: &str, path: &str) -> Option<PathBuf> {
        let packages = &self.tree.packages;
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
        self.tree.packages.on_disk(path)
    }

    /// The folder on the disk of the package that has the file `path`.
    pub fn package_folder(&self, path: &str) -> Option<PathBuf> {
        self.tree.packages.folder(path)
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
            && let Some(Ok(module)) = lock(&self.modules).get(importer)
            && let Some(one) = module.imports.iter().find(|one| {
                one.specifier == specifier && matches!(one.how, How::Import | How::Lazy)
            })
        {
            problem.location = Some(Location::new(importer, one.at.0, one.at.1));
        }
        problem
    }

    /// The module `path`. An error with no place is one of the import.
    pub fn module(&self, path: &str) -> Result<Arc<Converted>, Diagnostic> {
        let mut modules = lock(&self.modules);
        let made = || self.convert(path).map(Arc::new);
        modules.entry(path.to_owned()).or_insert_with(made).clone()
    }

    /// The path on the disk of the picture, the clip or the font `path`. `None`: no import of this run loaded it.
    pub fn asset(&self, path: &str) -> Option<PathBuf> {
        let loaded = is_asset_file(path) && lock(&self.modules).contains_key(path);
        loaded.then(|| self.on_disk(path))
    }

    /// The pictures, the clips and the fonts that this run loaded.
    pub fn assets(&self) -> Vec<String> {
        lock(&self.modules).keys().filter(|path| is_asset_file(path)).cloned().collect()
    }

    /// The imports in the module `path`, also those of types. It loads no module.
    pub fn imports(&self, path: &str) -> Vec<Written> {
        if let Some(Ok(module)) = lock(&self.modules).get(path) {
            return module.imports.clone();
        }
        self.tree.read(path).map_or_else(|_| Vec::new(), |text| imports_of(&text))
    }

    fn convert(&self, path: &str) -> Result<Converted, Diagnostic> {
        if is_asset_file(path) {
            // `assetModule` of `aula-engine` gives the same object.
            let file = json!(path);
            let code = format!(
                "export default Object.freeze({{ file: {file}, [Symbol.for(\"aula.asset\")]: true }});\n"
            );
            return Ok(Converted { code, ..Converted::default() });
        }
        let text = self.tree.read(path);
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
            return Ok(Converted { code, ..Converted::default() });
        }
        javascript(path, &text)
    }

    /// The place in the file `path` of a place in its code. From 1. `None`: the code there is of no place in the file.
    pub fn original(&self, path: &str, (line, col): Place) -> Option<Place> {
        let module = lock(&self.modules).get(path)?.clone().ok()?;
        let at = (line.checked_sub(1)?, col.checked_sub(1)?);
        let next = module.map.partition_point(|(code, _)| *code <= at);
        let (code, (line, col)) = module.map.get(next.checked_sub(1)?)?;
        (code.0 == at.0).then_some((line + 1, col + 1))
    }

    /// The modules that the run loaded, and their `import` statements. The entry of the run is no file of the project: it
    /// has no statements here.
    pub fn graph(&self) -> ModuleGraph {
        let modules: BTreeMap<String, Arc<Converted>> = lock(&self.modules)
            .iter()
            .filter_map(|(path, one)| Some((path.clone(), Arc::clone(one.as_ref().ok()?))))
            .collect();
        let imported = |module: &str, how: How| -> Vec<ModuleImport> {
            let written = modules[module].imports.iter().filter(|one| one.how == how);
            written
                .filter_map(|one| match self.resolve(module, &one.specifier) {
                    Ok(Named::File(file)) if modules.contains_key(&file) => Some(ModuleImport {
                        module: file,
                        place: Location::new(module, one.at.0, one.at.1),
                    }),
                    _ => None,
                })
                .collect()
        };
        let statements: BTreeMap<&str, Vec<ModuleImport>> =
            modules.keys().map(|path| (path.as_str(), imported(path, How::Import))).collect();
        let lazy: BTreeSet<String> = modules
            .keys()
            .flat_map(|path| imported(path, How::Lazy))
            .map(|one| one.module)
            .collect();
        let part = |module: Option<String>| {
            let mut loads = BTreeSet::new();
            let mut waiting = vec![module.as_deref().unwrap_or(ENTRY)];
            while let Some(path) = waiting.pop() {
                if loads.insert(path.to_owned()) {
                    waiting
                        .extend(statements.get(path).into_iter().flatten().map(|one| &*one.module));
                }
            }
            ModulePart { loads: loads.into_iter().collect(), module }
        };
        ModuleGraph {
            parts: [None].into_iter().chain(lazy.into_iter().map(Some)).map(part).collect(),
            imports: statements
                .into_iter()
                .filter(|(path, _)| *path != ENTRY)
                .map(|(path, imports)| ModuleImports {
                    module: path.to_owned(),
                    package_module: in_package(path),
                    imports,
                })
                .collect(),
        }
    }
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

/// The JavaScript of the module `path` with the text `text`.
fn javascript(path: &str, text: &str) -> Result<Converted, Diagnostic> {
    let is_javascript = matches!(extension(path).as_str(), "js" | "mjs");
    let kind = if is_javascript { SourceType::mjs() } else { SourceType::ts() };
    let failed = |one: &OxcDiagnostic| {
        let place = one.labels.first().map(|label| place_in(text, label.offset()));
        module_error(one.to_string(), path, place)
    };
    let allocator = Allocator::default();
    let options = ParseOptions { build_module_record: true, ..ParseOptions::default() };
    let parsed = Parser::new(&allocator, text, kind).with_options(options).parse();
    if let Some(one) = parsed.diagnostics.errors().next() {
        return Err(failed(one));
    }
    let mut program = parsed.program;
    let mut found = imports(&program, text);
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
    let runs = imports(&program, text)
        .into_iter()
        .filter(|one| matches!(one.how, How::Import | How::Computed | How::Require))
        .map(|one| one.at)
        .collect();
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
    Ok(Converted { code: printed.code, map, imports: found, runs })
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
