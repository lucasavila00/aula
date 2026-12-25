//! The plugin that gives Rolldown the modules of the tree. It also notes each import, for the errors at their
//! places and for the graph of the bundle.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use aula_diagnostic::{Diagnostic, Location};
use aula_media::{extension, is_asset_file};
use aula_site::PROVIDE;
use oxc::ast::ast::{
    CallExpression, ExportAllDeclaration, ExportFromDeclaration, Expression, ImportDeclaration,
    ImportExpression, ImportOrExportKind, StringLiteral, TaggedTemplateExpression,
};
use oxc::ast_visit::{Visit, VisitMut, walk, walk_mut};
use oxc::span::SPAN;
use rolldown::plugin::{
    HookLoadArgs, HookLoadOutput, HookLoadReturn, HookResolveIdArgs, HookResolveIdOutput,
    HookResolveIdReturn, HookTransformAstArgs, HookTransformAstReturn, HookUsage, Plugin,
    PluginContext, SharedLoadPluginContext,
};
use rolldown_common::ModuleType;
use serde_json::json;

use super::tree::{Named, Tree};
use super::{ERROR, path_of};

/// How a module imports another one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// An `import` or `export … from` statement.
    Import,
    /// `import()`.
    Lazy,
    /// `require()`, in a package.
    Require,
}

/// One import in the text of a module.
#[derive(Clone, Debug)]
struct Written {
    specifier: String,
    how: How,
    line: u32,
    col: u32,
}

/// What the plugin read.
#[derive(Clone, Default)]
pub struct Reads {
    /// The imports in the text of each module that Rolldown loaded.
    modules: BTreeMap<String, Vec<Written>>,
    /// What Rolldown asked for, by the module and the name in its import: the file, or none for a provided package. The
    /// imports of types are in the text, and Rolldown does not ask for them.
    asked: HashMap<String, HashMap<String, Result<Option<String>, Diagnostic>>>,
    /// The errors of the files that cannot be read.
    unread: Vec<Diagnostic>,
}

impl Reads {
    fn of(&self, module: &str, one: &Written) -> Option<&Result<Option<String>, Diagnostic>> {
        self.asked.get(module)?.get(&one.specifier)
    }

    /// The error of each import that names nothing, at its place.
    pub fn errors(&self) -> Vec<Diagnostic> {
        let mut errors = self.unread.clone();
        for (module, asked) in &self.asked {
            for (specifier, problem) in asked {
                let Err(problem) = problem else { continue };
                let mut problem = problem.clone();
                problem.code.get_or_insert_with(|| ERROR.to_owned());
                let written = self.modules.get(module).into_iter().flatten();
                let mut places = written
                    .filter(|one| one.specifier == *specifier)
                    .map(|one| Location::new(module, one.line, one.col))
                    .peekable();
                if places.peek().is_none() {
                    errors.push(problem);
                } else {
                    errors.extend(places.map(|place| problem.clone().at(place)));
                }
            }
        }
        errors
    }

    /// Each module, and its imports of a file: how, which file, and the place.
    pub fn modules(
        &self,
    ) -> impl Iterator<Item = (&str, impl Iterator<Item = (How, &str, Location)>)> {
        self.modules.iter().map(move |(module, written)| {
            let imports = written.iter().filter_map(move |one| match self.of(module, one)? {
                Ok(Some(file)) => {
                    Some((one.how, file.as_str(), Location::new(module, one.line, one.col)))
                }
                _ => None,
            });
            (module.as_str(), imports)
        })
    }

    /// Each module with an import of `how`, and the files of these imports.
    pub fn targets(&self, how: How) -> Vec<(String, Vec<String>)> {
        self.modules()
            .map(|(module, imports)| {
                let files = imports.filter(|(one, _, _)| *one == how);
                (module.to_owned(), files.map(|(_, file, _)| file.to_owned()).collect::<Vec<_>>())
            })
            .filter(|(_, files)| !files.is_empty())
            .collect()
    }

    /// Each module, and the names in its imports that name a file or a provided package.
    pub fn found(&self) -> Vec<(String, Vec<String>)> {
        let named = |module: &str| {
            let asked = self.asked.get(module).into_iter().flatten();
            let mut found: Vec<String> =
                asked.filter(|(_, file)| file.is_ok()).map(|(name, _)| name.clone()).collect();
            found.sort_unstable();
            found
        };
        self.modules.keys().map(|module| (module.clone(), named(module))).collect()
    }

    /// The files that Rolldown loaded.
    pub fn inputs(&self) -> Vec<String> {
        self.modules.keys().cloned().collect()
    }
}

pub fn lock(reads: &Mutex<Reads>) -> MutexGuard<'_, Reads> {
    reads.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The plugin of one bundle.
pub struct TreePlugin {
    tree: Arc<Tree>,
    /// The modules that throw their error in place of their code.
    broken: BTreeMap<String, Diagnostic>,
    reads: Arc<Mutex<Reads>>,
}

impl fmt::Debug for TreePlugin {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        out.debug_struct("TreePlugin").finish_non_exhaustive()
    }
}

impl TreePlugin {
    pub fn new(tree: Arc<Tree>, broken: BTreeMap<String, Diagnostic>) -> Self {
        Self { tree, broken, reads: Arc::default() }
    }

    /// What the plugin reads.
    pub fn reads(&self) -> Arc<Mutex<Reads>> {
        Arc::clone(&self.reads)
    }

    /// The code of the module `path`, and its language.
    fn module(&self, path: &str) -> (String, ModuleType) {
        if is_asset_file(path) {
            // `assetModule` of packages/aula-engine/src/asset.ts.
            let file = json!(path);
            let code = format!(
                "export default Object.freeze({{ file: {file}, [Symbol.for(\"aula.asset\")]: true }});\n"
            );
            return (code, ModuleType::Js);
        }
        if let Some(error) = self.broken.get(path) {
            // `diagnosticOf` of aula-engine reports the diagnostic of the error at its place.
            let (message, error) = (json!(error.message), json!(error));
            // A CommonJS module: an import of any name from it builds.
            let code = format!(
                "module.exports = {{}};\nthrow Object.assign(new Error({message}), {{ diagnostic: {error} }});\n"
            );
            return (code, ModuleType::Js);
        }
        let code = self.tree.read(path).unwrap_or_else(|error| {
            let error = Diagnostic::error(format!("cannot read {path}: {error}")).code(ERROR);
            lock(&self.reads).unread.push(error);
            String::new()
        });
        let language = match extension(path).as_str() {
            "js" | "mjs" | "cjs" => ModuleType::Js,
            "json" => ModuleType::Json,
            _ => ModuleType::Ts,
        };
        (code, language)
    }
}

/// A module that is not in the bundle.
fn external(id: String) -> HookResolveIdOutput {
    HookResolveIdOutput { id: id.into(), external: Some(true.into()), ..Default::default() }
}

impl Plugin for TreePlugin {
    fn name(&self) -> Cow<'static, str> {
        "aula-tree".into()
    }

    fn register_hook_usage(&self) -> HookUsage {
        HookUsage::ResolveId | HookUsage::Load | HookUsage::TransformAst
    }

    /// Answers each import: Rolldown finds no file by itself. An import with an error stays in the code, so one
    /// build finds every error.
    async fn resolve_id(
        &self,
        _: &PluginContext,
        args: &HookResolveIdArgs<'_>,
    ) -> HookResolveIdReturn {
        let Some(importer) = args.importer else {
            return Ok(Some(HookResolveIdOutput::from_id(args.specifier)));
        };
        // A module of Rolldown imports only modules of Rolldown.
        let Some(importer) = path_of(importer) else { return Ok(None) };
        let named = self.tree.resolve(importer, args.specifier);
        let (output, file) = match named {
            Ok(Named::File(path)) => {
                (HookResolveIdOutput::from_id(format!("/{path}")), Ok(Some(path)))
            }
            Ok(Named::Provided) => (external(format!("{PROVIDE}{}", args.specifier)), Ok(None)),
            Err(problem) => (external(args.specifier.to_owned()), Err(problem)),
        };
        let mut reads = lock(&self.reads);
        let asked = reads.asked.entry(importer.to_owned()).or_default();
        asked.insert(args.specifier.to_owned(), file);
        Ok(Some(output))
    }

    async fn load(&self, _: SharedLoadPluginContext, args: &HookLoadArgs<'_>) -> HookLoadReturn {
        let Some(path) = path_of(args.id) else { return Ok(None) };
        lock(&self.reads).modules.entry(path.to_owned()).or_default();
        let (code, language) = self.module(path);
        Ok(Some(HookLoadOutput {
            code: code.into(),
            module_type: Some(language),
            ..Default::default()
        }))
    }

    /// Notes the imports of a module, before Rolldown removes the types, and prepares its source map.
    async fn transform_ast(
        &self,
        _: &PluginContext,
        mut args: HookTransformAstArgs<'_>,
    ) -> HookTransformAstReturn {
        if let Some(path) = path_of(args.id) {
            let source = args.ast.source().clone();
            let mut imports = Imports { source: &source, found: Vec::new() };
            imports.visit_program(args.ast.program());
            lock(&self.reads).modules.insert(path.to_owned(), imports.found);
            #[expect(unsafe_code, reason = "the edit changes numbers, and nothing of the arena")]
            // SAFETY: `Tags` only writes spans, which have no reference to the arena.
            let program = unsafe { args.ast.program_cell_mut() };
            program.with_mut(|fields| Tags.visit_program(fields.program));
        }
        Ok(args.ast)
    }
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

/// Finds the imports in a text.
struct Imports<'t> {
    source: &'t str,
    found: Vec<Written>,
}

impl Imports<'_> {
    fn add(&mut self, name: &StringLiteral<'_>, how: How) {
        let before = &self.source[..name.span.start as usize];
        let line = before.rfind('\n').map_or(0, |at| at + 1);
        self.found.push(Written {
            specifier: name.value.display().to_string(),
            how,
            line: before.matches('\n').count() as u32 + 1,
            col: before[line..].encode_utf16().count() as u32 + 1,
        });
    }
}

impl<'a> Visit<'a> for Imports<'_> {
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        if it.import_kind != ImportOrExportKind::Type {
            self.add(&it.source, How::Import);
        }
    }

    fn visit_export_from_declaration(&mut self, it: &ExportFromDeclaration<'a>) {
        if it.export_kind != ImportOrExportKind::Type {
            self.add(&it.source, How::Import);
        }
    }

    fn visit_export_all_declaration(&mut self, it: &ExportAllDeclaration<'a>) {
        if it.export_kind != ImportOrExportKind::Type {
            self.add(&it.source, How::Import);
        }
    }

    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        if let Expression::StringLiteral(name) = &it.source {
            self.add(name, How::Lazy);
        }
        walk::walk_import_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some(name) = it.common_js_require() {
            self.add(name, How::Require);
        }
        walk::walk_call_expression(self, it);
    }
}
