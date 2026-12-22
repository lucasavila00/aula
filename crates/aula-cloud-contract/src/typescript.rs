//! The contract as one TypeScript file.

use std::any::TypeId;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use ts_rs::{Config, TS, TypeVisitor};

use crate::{Shown, write_actions, write_components, write_pages};

/// The TypeScript file: the types, their parsers, and the declaration of the web app.
#[must_use]
pub fn typescript() -> String {
    let mut file = File {
        // The data is JSON: a large integer is a `number` too, and never a `bigint`.
        config: Config::new().with_large_int("number"),
        types: BTreeMap::new(),
        checked: BTreeSet::new(),
        tables: String::new(),
    };
    file.table("components", write_components);
    file.table("pages", write_pages);
    file.table("actions", write_actions);
    // The view of the cards trusts the answer of `show`.
    file.visit::<Shown>();
    let types: String = file.types.into_values().collect();
    let checked: String =
        file.checked.iter().fold(String::new(), |all, name| all + &format!("  {name}: {name};\n"));
    format!(
        "// Written by crates/aula-cloud-contract from its Rust types.\n\
         // Do not edit: `pnpm build:engine` replaces it.\n\
         import parse from \"../../generated/contract/parser.js\";\n\
         {types}\n\
         const parsers = parse.buildParsers<{{\n{checked}}}>();\n\n\
         /** The declaration of the web app: the props of each component, each page and each action. */\n\
         export const declaration = {{\n{}}} as const;\n",
        file.tables
    )
}

/// The parts of the file.
pub struct File {
    config: Config,
    /// The declaration of each type, by its name.
    types: BTreeMap<String, String>,
    /// The names of the types that need a parser.
    checked: BTreeSet<String>,
    tables: String,
}

impl File {
    fn table(&mut self, name: &str, write: fn(&mut Self)) {
        let _ = writeln!(self.tables, "  {name}: {{");
        write(self);
        self.tables.push_str("  },\n");
    }

    /// The line of a component or of an action: the parser of its props or of its body.
    pub fn line<T: TS + 'static>(&mut self, name: &str) {
        let parser = self.parser::<T>();
        let _ = writeln!(self.tables, "    {name:?}: {parser},");
    }

    /// The line of a page. `()` is no path parameters, or no query.
    pub fn page<P: TS + 'static, S: TS + 'static>(&mut self, path: &str, component: &str) {
        let _ = write!(self.tables, "    {path:?}: {{ component: {component:?}");
        if TypeId::of::<P>() != TypeId::of::<()>() {
            let params = self.parser::<P>();
            let _ = write!(self.tables, ", params: {params}");
        }
        if TypeId::of::<S>() != TypeId::of::<()>() {
            let search = self.parser::<S>();
            let _ = write!(self.tables, ", search: {search}");
        }
        self.tables.push_str(" },\n");
    }

    /// The parser of a type.
    fn parser<T: TS + 'static>(&mut self) -> String {
        self.visit::<T>();
        let name = T::name(&self.config);
        let parser = format!("parsers.{name}");
        self.checked.insert(name);
        parser
    }
}

impl TypeVisitor for File {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // A type of Rust itself has no file and no declaration.
        if T::output_path().is_none() || self.types.contains_key(&T::ident(&self.config)) {
            return;
        }
        let docs = T::docs().unwrap_or_default();
        // The types of the TypeScript code: a parser of Beff takes a missing field for `null`.
        let declaration = T::decl(&self.config)
            .replace("Array<", "ReadonlyArray<")
            .replace(" | null", " | null | undefined");
        let declaration = format!("\n{docs}export {declaration}\n");
        self.types.insert(T::ident(&self.config), declaration);
        T::visit_dependencies(self);
    }
}
