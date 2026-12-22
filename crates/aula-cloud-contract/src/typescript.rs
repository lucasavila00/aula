//! The contract as one TypeScript file.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use ts_rs::{Config, TS, TypeVisitor};

use crate::{write_actions, write_components, write_pages};

/// The TypeScript file: the types, then the tables of the pages, the components and the actions.
#[must_use]
pub fn typescript() -> String {
    let mut file = File {
        // The data is JSON: a large integer is a `number` too, and never a `bigint`.
        config: Config::new().with_large_int("number"),
        types: BTreeMap::new(),
        tables: String::new(),
    };
    file.table(
        "The pages: the component, the path parameters and the query of each path.",
        "Pages",
        write_pages,
    );
    file.table("The props of each component.", "Components", write_components);
    file.table("The body of each action.", "Actions", write_actions);
    let types: String = file.types.into_values().collect();
    format!(
        "// Written by crates/aula-cloud-contract from its Rust types.\n\
         // Do not edit: `pnpm build:engine` replaces it.\n{types}{}",
        file.tables
    )
}

/// The parts of the file.
pub struct File {
    config: Config,
    /// The declaration of each type, by its name.
    types: BTreeMap<String, String>,
    tables: String,
}

impl File {
    fn table(&mut self, comment: &str, name: &str, write: fn(&mut Self)) {
        let _ = writeln!(self.tables, "\n/** {comment} */\nexport type {name} = {{");
        write(self);
        self.tables.push_str("};\n");
    }

    /// A line of a table.
    pub fn field(&mut self, name: &str, value: &str) {
        let _ = writeln!(self.tables, "  {name:?}: {value};");
    }

    /// The line of a page. A page with no parameters or no query has `null` for it.
    pub fn page<P: TS + 'static, S: TS + 'static>(&mut self, path: &str, component: &str) {
        let (params, search) = (self.name::<P>(), self.name::<S>());
        let page = format!("{{ component: {component:?}; params: {params}; search: {search} }}");
        self.field(path, &page);
    }

    /// The name of a type. The file gets its declaration, and those of the types that it uses.
    pub fn name<T: TS + 'static>(&mut self) -> String {
        self.visit::<T>();
        T::name(&self.config)
    }
}

impl TypeVisitor for File {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // A type of Rust itself has no file and no declaration.
        if T::output_path().is_none() || self.types.contains_key(&T::ident(&self.config)) {
            return;
        }
        let docs = T::docs().unwrap_or_default();
        let declaration = format!("\n{docs}export {}\n", T::decl(&self.config));
        self.types.insert(T::ident(&self.config), declaration);
        T::visit_dependencies(self);
    }
}
