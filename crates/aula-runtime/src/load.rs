//! The files of a project ([`Graph`]), and what V8 gets for each one: the JavaScript with no types.
//!
//! All the isolates of a run have one graph: it reads each file one time, so they all run the same text.

mod form;
mod graph;
mod once;
mod packages;

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use aula_diagnostic::{Diagnostic, Location};
use aula_media::extension;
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

use crate::imports::{How, Place, Written, imports, place_in};
use form::{only_types, required, wrong_form};
pub use graph::{File, FileId, Found, Graph, Hash, Import, Reach};
use packages::NOT_MADE;
pub use packages::Package;

/// The start of the URL of a module of the project, before its `FileId`.
pub const TREE: &str = "tree:///";

/// The code of an error that has no code of its own.
const ERROR: &str = "module-error";

/// The names that only a CommonJS module uses, with no `import` or `export` in it.
const COMMON_JS: [&str; 3] = ["module", "exports", "require"];

/// A module as V8 gets it.
pub struct Converted {
    pub code: String,
    /// The places of the code, in their order, each with its place in the file. From 0.
    map: Vec<(Place, Place)>,
    /// The place of the statement of its default export. From 1. `None`: it has none, or it is JSON.
    default_export: Option<Place>,
}

/// The error `message`, at `place` in the module `path`.
pub fn module_error(message: String, path: &str, place: Option<Place>) -> Diagnostic {
    let place = place.map(|(line, col)| Location::new(path, line, col));
    Diagnostic::error(message).code(ERROR).at_opt(place)
}

/// The error of the name or of the form of the import `one` of the module `importer`.
fn error_of(importer: &str, Import { written, to }: &Import) -> Option<Diagnostic> {
    let problem = match to {
        Ok(Found::File(id)) if written.how == How::Require => Some(required(id.as_str(), written)),
        Ok(Found::File(id)) => wrong_form(id.as_str(), written),
        Ok(Found::Provided) if written.how == How::Require => Some(required("", written)),
        Ok(Found::Provided) => wrong_form(&written.specifier, written),
        Err(problem) => Some(problem.clone()),
    };
    problem.map(|problem| placed(problem, importer, written))
}

/// The code of the module of the picture, the clip or the font `id`: `assetModule` of `aula-engine` gives the same object.
pub fn asset(id: &FileId) -> String {
    let file = json!(id.as_str());
    format!(
        "export default Object.freeze({{ file: {file}, [Symbol.for(\"aula.asset\")]: true }});\n"
    )
}

/// What V8 gets for the file `path` with the text `text`, which can be one of the package `package`: code or JSON. `found`
/// gets its imports.
fn convert(
    path: &str,
    package: Option<&str>,
    text: &str,
    found: &mut Vec<Written>,
) -> Result<Converted, Diagnostic> {
    if extension(path) == "json" {
        let text = text.trim_start_matches('\u{feff}');
        serde_json::from_str::<IgnoredAny>(text).map_err(|error| {
            let place = (error.line() as u32, error.column() as u32);
            module_error(error.to_string(), path, Some(place))
        })?;
        // As a part of the code, a key `__proto__` is another thing.
        let code = format!("export default JSON.parse({});\n", json!(text));
        return Ok(Converted { code, map: Vec::new(), default_export: None });
    }
    javascript(path, package, text, found)
}

/// `problem` with a place: when it has none, that of the import `one` of the module `importer`.
fn placed(mut problem: Diagnostic, importer: &str, one: &Written) -> Diagnostic {
    problem.code.get_or_insert_with(|| ERROR.to_owned());
    if problem.location.is_none() {
        problem.location = Some(Location::new(importer, one.at.0, one.at.1));
    }
    problem
}

/// The error of an `import()`.
fn dynamic() -> Diagnostic {
    Diagnostic::error(
        "`import()` loads a file while the code runs: aula must know all the files before",
    )
    .code("import-dynamic")
    .hint("write an `import` statement at the top of the file")
}

/// The error of the import of the CommonJS module `path`, which can be one of a package. It has no place: that is the place
/// of the import.
fn common_js(package: Option<&str>, path: &str) -> Diagnostic {
    let (what, fix) = match package {
        Some(name) => (format!("the package {name:?}"), NOT_MADE),
        None => (
            path.to_owned(),
            "write `import` and `export` in it, not `require` and `module.exports`",
        ),
    };
    Diagnostic::error(format!("{what} is CommonJS: aula loads only ES modules")).hint(fix)
}

/// Whether the file `path` has only types.
pub fn is_declaration(path: &Path) -> bool {
    let name = path.to_string_lossy();
    [".d.ts", ".d.mts", ".d.cts"].iter().any(|end| name.ends_with(end))
}

/// The JavaScript of the module `path`, as `convert` gives it.
fn javascript(
    path: &str,
    package: Option<&str>,
    text: &str,
    found: &mut Vec<Written>,
) -> Result<Converted, Diagnostic> {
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
    let default_export = parsed.module_record.as_ref().and_then(|record| {
        let mut exports = record.local_export_entries.iter().chain(&record.indirect_export_entries);
        let one = exports.find(|one| one.export_name.default_export_span().is_some())?;
        Some(place_in(text, one.statement_span.start))
    });
    let scoping = checked.semantic.into_scoping();
    let unknown = scoping.root_unresolved_references();
    if parsed.module_record.is_none_or(|one| !one.has_module_syntax)
        && unknown.keys().any(|name| COMMON_JS.contains(&name.as_str()))
    {
        return Err(common_js(package, path));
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
        .filter(|one| matches!(one.how, How::Import | How::Dynamic | How::Require))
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
    Ok(Converted { code: printed.code, map, default_export })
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
