//! The contract as one TypeScript file.

use std::any::TypeId;
use std::collections::BTreeSet;
use std::fmt::Write as _;

use ts_rs::TS;

use crate::routes::{write_actions, write_pages};
use crate::{
    ARTIFACTS, BuildLog, FilePath, ProjectErrors, Shown, TextErrors, Watched, write_components,
};

/// The TypeScript file: the types, their parsers, and the declaration of the web app.
#[must_use]
pub fn typescript() -> String {
    let mut file = File::default();
    file.table("components", write_components);
    file.table("pages", write_pages);
    file.table("actions", write_actions);
    // The view of the cards trusts the answer of `show`.
    file.types.add::<Shown>();
    let watched = file.parser::<Watched>();
    let build_log = file.parser::<BuildLog>();
    let project_errors = file.parser::<ProjectErrors>();
    let text_errors = file.parser::<TextErrors>();
    let checked: String =
        file.checked.iter().fold(String::new(), |all, name| all + &format!("  {name}: {name};\n"));
    let artifacts = ARTIFACTS.href(&FilePath { path: String::new() });
    let artifacts = artifacts.trim_end_matches('/');
    format!(
        "{}\n\
         const parsers = parse.buildParsers<{{\n{checked}}}>();\n\n\
         /** The parser of the answer of the tool `watch`. */\n\
         export const watchedParser = {watched};\n\n\
         /** The parser of the lines of the log of a build. */\n\
         export const buildLogParser = {build_log};\n\n\
         /** The parser of the errors of the form of a project. */\n\
         export const projectErrorsParser = {project_errors};\n\n\
         /** The parser of the errors of a form with one text. */\n\
         export const textErrorsParser = {text_errors};\n\n\
         /** The path of the API of the Code tab. */\n\
         export const ARTIFACTS_API = {artifacts:?};\n\n\
         /** The declaration of the web app: the props of each component, each page and each action. */\n\
         export const declaration = {{\n{}}} as const;\n",
        file.types
            .text("aula-cloud-contract", "import parse from \"../../generated/parser.js\";\n"),
        file.tables
    )
}

/// The parts of the file.
#[derive(Default)]
pub struct File {
    types: aula_typescript::File,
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
        let name = self.types.add::<T>();
        let parser = format!("parsers.{name}");
        self.checked.insert(name);
        parser
    }
}
