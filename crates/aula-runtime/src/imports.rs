//! The imports in the text of a module.

use oxc::ast::ast::{
    CallExpression, ExportAllDeclaration, ExportFromDeclaration, Expression, ImportDeclaration,
    ImportDeclarationSpecifier, ImportExpression, ImportOrExportKind, ObjectExpression,
    ObjectPropertyKind, Program, StringLiteral, TSImportType, WithClause, WithClauseKeyword,
};
use oxc::ast_visit::{Visit, walk};
use oxc::span::{GetSpan, Span};

/// How a module imports another one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// An `import` or `export … from` statement.
    Import,
    /// `import()`.
    Lazy,
    /// `import()` of a path that the code computes.
    Computed,
    /// `require()`.
    Require,
    /// An `import type` or `export type … from` statement, or `/// <reference path>`: only TypeScript reads the
    /// other file.
    Types,
    /// `import("…")` in a type.
    TypeName,
}

/// A place in a text: the line and the column, from 1. A column counts UTF-16 units.
pub type Place = (u32, u32);

/// The place of the byte `at` of `text`.
pub fn place_in(text: &str, at: u32) -> Place {
    let before = &text[..at as usize];
    let line = before.rfind('\n').map_or(0, |at| at + 1);
    let col = before[line..].encode_utf16().count();
    (before.matches('\n').count() as u32 + 1, col as u32 + 1)
}

/// The keys and the values after `with`.
pub type Attributes = Vec<(String, String)>;

/// One import in the text of a module.
#[derive(Clone, Debug)]
pub struct Written {
    /// The name of the module, or the code that computes it.
    pub specifier: String,
    pub how: How,
    /// The place of the name.
    pub at: Place,
    /// The places of the start and the end of the statement or the call.
    pub span: (Place, Place),
    /// What is after `with`. `None`: the code computes it.
    pub with: Option<Attributes>,
    /// Whether it has `assert`, the old form of `with`.
    pub assert: bool,
    /// Whether it is an `export … from` statement.
    pub exports: bool,
    /// Whether it must be right before the code of the module runs: not one of types, and not one that loads later.
    pub runs: bool,
    /// The names that it takes from the module. `*` is all of them.
    names: Vec<String>,
    /// The name of the default export in this module, or that of `* as name`.
    local: Option<String>,
    /// Its text, up to the name of the module, in one line.
    text: String,
}

impl Written {
    /// Whether it takes a name from the module.
    pub fn takes_names(&self) -> bool {
        !self.names.is_empty()
    }

    /// The first name that is not the default export.
    pub fn wrong_name(&self) -> Option<&str> {
        self.names.iter().map(String::as_str).find(|name| *name != "default")
    }

    /// The import as an author writes it, with the type of JSON or with no `with`.
    pub fn line(&self, json: bool) -> String {
        let end = if self.text.starts_with("import(") { ")" } else { "" };
        match (json, end) {
            (false, _) => format!("{}{end}", self.text),
            (true, "") => format!("{} with {{ type: \"json\" }}", self.text),
            (true, _) => format!("{}, {{ with: {{ type: \"json\" }} }})", self.text),
        }
    }

    /// The statement that takes the one value of the file `path`, and the name of the value in it.
    pub fn value(&self, path: &str, json: bool) -> (String, String) {
        let name = self.local.clone().unwrap_or_else(|| name_of(path));
        let types = if self.how == How::Types { "type " } else { "" };
        let with = if json { " with { type: \"json\" }" } else { "" };
        let line = if self.exports && self.wrong_name() == Some("*") {
            let what = match &self.local {
                Some(name) => format!("default as {name}"),
                None => "default".to_owned(),
            };
            format!("export {types}{{ {what} }} from {:?}{with}", self.specifier)
        } else {
            format!("import {types}{name} from {:?}{with}", self.specifier)
        };
        (name, line)
    }
}

/// A name in the code for the value of the file `path`: `dollarRates` for `dollar-rates.json`.
fn name_of(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    let words = file.split('.').next().unwrap_or(file).split(|one: char| !one.is_alphanumeric());
    let mut name = String::new();
    for word in words {
        let mut letters = word.chars();
        match letters.next() {
            Some(first) if !name.is_empty() => name.extend(first.to_uppercase()),
            Some(first) if first.is_alphabetic() => name.push(first),
            _ => continue,
        }
        name.push_str(letters.as_str());
    }
    if name.is_empty() { "data".to_owned() } else { name }
}

/// The imports of the module `program`, whose text is `source`. A text with an error that ends the parser has none.
pub fn imports(program: &Program<'_>, source: &str) -> Vec<Written> {
    let starts = source.match_indices('\n').map(|(at, _)| at + 1);
    let lines = std::iter::once(0).chain(starts).collect();
    let mut imports = Imports { source, lines, found: Vec::new() };
    for comment in &program.comments {
        imports.reference(comment.span);
    }
    imports.visit_program(program);
    imports.found
}

/// Finds the imports in a text.
struct Imports<'t> {
    source: &'t str,
    /// The byte where each line starts: the entry of a large project has thousands of imports.
    lines: Vec<usize>,
    found: Vec<Written>,
}

impl Imports<'_> {
    fn place(&self, at: u32) -> Place {
        let line = self.lines.partition_point(|start| *start <= at as usize);
        let before = &self.source[self.lines[line - 1]..at as usize];
        (line as u32, before.encode_utf16().count() as u32 + 1)
    }

    /// Adds the import of the module `specifier`, which is the text `whole` with the name at `name`.
    fn add(&mut self, specifier: String, name: Span, how: How, whole: Span) -> &mut Written {
        let text = &self.source[whole.start as usize..name.end as usize];
        let one = Written {
            specifier,
            how,
            at: self.place(name.start),
            span: (self.place(whole.start), self.place(whole.end)),
            with: Some(Vec::new()),
            assert: false,
            exports: false,
            runs: false,
            names: Vec::new(),
            local: None,
            text: text.split_whitespace().collect::<Vec<_>>().join(" "),
        };
        self.found.push(one);
        self.found.last_mut().expect("it is there")
    }

    fn statement(
        &mut self,
        name: &StringLiteral<'_>,
        kind: ImportOrExportKind,
        whole: Span,
        with: Option<&WithClause<'_>>,
    ) -> &mut Written {
        let types = kind == ImportOrExportKind::Type;
        let how = if types { How::Types } else { How::Import };
        let one = self.add(name.value.display().to_string(), name.span, how, whole);
        if let Some(with) = with {
            one.assert = with.keyword == WithClauseKeyword::Assert;
            let entries = with.with_entries.iter().map(|entry| {
                let key = entry.key.as_js_str().display().to_string();
                (key, entry.value.value.display().to_string())
            });
            one.with = Some(entries.collect());
        }
        one
    }

    /// `/// <reference path="…" />`: the path is from the folder of the file, also with no `./` at its start.
    fn reference(&mut self, comment: Span) {
        let text = &self.source[comment.start as usize..comment.end as usize];
        let Some(tag) = text.strip_prefix("///").map(str::trim_start) else { return };
        if !tag.starts_with("<reference") {
            return;
        }
        let Some((before, path)) = text.split_once("path=") else { return };
        let Some(quote) = path.chars().next().filter(|one| matches!(one, '"' | '\'')) else {
            return;
        };
        let Some((path, _)) = path[1..].split_once(quote) else { return };
        let at = comment.start + (before.len() + "path=\"".len()) as u32;
        let relative = path.starts_with(['.', '/']);
        let specifier = if relative { path.to_owned() } else { format!("./{path}") };
        let at = Span::empty(at);
        self.add(specifier, at, How::Types, at);
    }
}

impl<'a> Visit<'a> for Imports<'_> {
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        let one = self.statement(&it.source, it.import_kind, it.span, it.with_clause.as_deref());
        for name in it.specifiers.iter().flatten() {
            let (from, local) = match name {
                ImportDeclarationSpecifier::ImportSpecifier(name) => {
                    one.names.push(name.imported.name().to_string());
                    continue;
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(name) => {
                    ("default", &name.local)
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(name) => ("*", &name.local),
            };
            one.names.push(from.to_owned());
            one.local.get_or_insert_with(|| local.name.to_string());
        }
    }

    fn visit_export_from_declaration(&mut self, it: &ExportFromDeclaration<'a>) {
        let one = self.statement(&it.source, it.export_kind, it.span, it.with_clause.as_deref());
        one.exports = true;
        one.names = it.specifiers.iter().map(|name| name.local.name().to_string()).collect();
    }

    fn visit_export_all_declaration(&mut self, it: &ExportAllDeclaration<'a>) {
        let one = self.statement(&it.source, it.export_kind, it.span, it.with_clause.as_deref());
        one.exports = true;
        one.names = vec!["*".to_owned()];
        one.local = it.exported.as_ref().map(|name| name.name().to_string());
    }

    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        let name = it.source.span();
        let specifier = match &it.source {
            Expression::StringLiteral(text) => Some(text.value.display().to_string()),
            Expression::TemplateLiteral(text) => {
                text.single_quasi().map(|text| text.display().to_string())
            }
            _ => None,
        };
        if let Some(specifier) = specifier {
            self.add(specifier, name, How::Lazy, it.span).with = match &it.options {
                None => Some(Vec::new()),
                Some(Expression::ObjectExpression(options)) => attributes(options),
                Some(_) => None,
            };
        } else {
            let code = self.source[name.start as usize..name.end as usize].to_owned();
            self.add(code, name, How::Computed, it.span);
        }
        walk::walk_import_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some(name) = it.common_js_require() {
            self.add(name.value.display().to_string(), name.span, How::Require, it.span);
        }
        walk::walk_call_expression(self, it);
    }

    fn visit_ts_import_type(&mut self, it: &TSImportType<'a>) {
        let with = it.options.as_deref().map_or_else(|| Some(Vec::new()), attributes);
        let name = &it.source;
        self.add(name.value.display().to_string(), name.span, How::TypeName, it.span).with = with;
        walk::walk_ts_import_type(self, it);
    }
}

/// The keys and the values of `object`. `None`: the code computes one.
fn properties<'o, 'a>(
    object: &'o ObjectExpression<'a>,
) -> Option<Vec<(String, &'o Expression<'a>)>> {
    let one = |property: &'o ObjectPropertyKind<'a>| match property {
        ObjectPropertyKind::ObjectProperty(one) => {
            Some((one.key.static_name()?.into_cow_str()?.into_owned(), &one.value))
        }
        _ => None,
    };
    object.properties.iter().map(one).collect()
}

/// What the options of an import call have after `with`. `None`: the code computes it.
fn attributes(options: &ObjectExpression<'_>) -> Option<Attributes> {
    let options = properties(options)?;
    let Some((_, with)) = options.into_iter().find(|(key, _)| key == "with") else {
        return Some(Vec::new());
    };
    let Expression::ObjectExpression(with) = with else { return None };
    let one = |(key, value): (String, &Expression<'_>)| match value {
        Expression::StringLiteral(value) => Some((key, value.value.display().to_string())),
        _ => None,
    };
    properties(with)?.into_iter().map(one).collect()
}
