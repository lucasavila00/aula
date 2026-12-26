//! The imports in the text of a module.

use oxc::allocator::Allocator;
use oxc::ast::ast::{
    CallExpression, ExportAllDeclaration, ExportFromDeclaration, Expression, ImportDeclaration,
    ImportExpression, ImportOrExportKind, Program, StringLiteral, TSImportType,
};
use oxc::ast_visit::{Visit, walk};
use oxc::parser::Parser;
use oxc::span::{SourceType, Span};

/// How a module imports another one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// An `import` or `export … from` statement.
    Import,
    /// `import()`.
    Lazy,
    /// `require()`, in a package.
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

/// One import in the text of a module.
#[derive(Clone, Debug)]
pub struct Written {
    pub specifier: String,
    pub how: How,
    /// The place of the name.
    pub at: Place,
    /// The start and the end of the whole expression or type, or of the name in a statement.
    pub whole: (Place, Place),
}

/// The imports of the module `program`, whose text is `source`.
pub fn imports(program: &Program<'_>, source: &str) -> Vec<Written> {
    let mut imports = Imports { source, found: Vec::new() };
    for comment in &program.comments {
        imports.reference(comment.span);
    }
    imports.visit_program(program);
    imports.found
}

/// The imports of the module with the text `source`. A text with an error that ends the parser has none.
pub fn imports_of(source: &str) -> Vec<Written> {
    let allocator = Allocator::default();
    imports(&Parser::new(&allocator, source, SourceType::ts()).parse().program, source)
}

/// Finds the imports in a text.
struct Imports<'t> {
    source: &'t str,
    found: Vec<Written>,
}

impl Imports<'_> {
    fn place(&self, at: u32) -> Place {
        place_in(self.source, at)
    }

    fn add(&mut self, name: &StringLiteral<'_>, how: How, whole: Span) {
        self.found.push(Written {
            specifier: name.value.display().to_string(),
            how,
            at: self.place(name.span.start),
            whole: (self.place(whole.start), self.place(whole.end)),
        });
    }

    fn statement(&mut self, name: &StringLiteral<'_>, kind: ImportOrExportKind) {
        let types = kind == ImportOrExportKind::Type;
        self.add(name, if types { How::Types } else { How::Import }, name.span);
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
        let at = self.place(comment.start + (before.len() + "path=\"".len()) as u32);
        let relative = path.starts_with(['.', '/']);
        let specifier = if relative { path.to_owned() } else { format!("./{path}") };
        self.found.push(Written { specifier, how: How::Types, at, whole: (at, at) });
    }
}

impl<'a> Visit<'a> for Imports<'_> {
    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        self.statement(&it.source, it.import_kind);
    }

    fn visit_export_from_declaration(&mut self, it: &ExportFromDeclaration<'a>) {
        self.statement(&it.source, it.export_kind);
    }

    fn visit_export_all_declaration(&mut self, it: &ExportAllDeclaration<'a>) {
        self.statement(&it.source, it.export_kind);
    }

    fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
        if let Expression::StringLiteral(name) = &it.source {
            self.add(name, How::Lazy, it.span);
        }
        walk::walk_import_expression(self, it);
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some(name) = it.common_js_require() {
            self.add(name, How::Require, it.span);
        }
        walk::walk_call_expression(self, it);
    }

    fn visit_ts_import_type(&mut self, it: &TSImportType<'a>) {
        self.add(&it.source, How::TypeName, it.span);
        walk::walk_ts_import_type(self, it);
    }
}
