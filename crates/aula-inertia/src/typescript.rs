//! The declaration of a web app for the browser, as one TypeScript file: [`Declaration`].
//!
//! The package `aula-inertia` makes the links, the forms and the checks of the browser from it (`defineApp`).

use std::any::TypeId;
use std::collections::BTreeSet;
use std::fmt::Write as _;

use aula_typescript::File;
use ts_rs::TS;

/// The TypeScript file of a web app: its types, their parsers, and the `declaration` that `defineApp` takes.
///
/// ```
/// use aula_inertia::typescript::Declaration;
/// use aula_typescript::File;
/// # use serde::Serialize;
/// # use ts_rs::TS;
/// # #[derive(Serialize, TS)]
/// # struct RecipeProps { name: String }
/// # #[derive(Serialize, TS)]
/// # struct RecipePath { id: String }
/// # #[derive(Serialize, TS)]
/// # struct Cook { people: u8 }
/// # #[derive(Serialize, TS)]
/// # struct CookErrors { people: Option<String> }
///
/// let mut declaration = Declaration::new(File::new("Written by a program. Do not edit."));
/// declaration.table("components", |table| table.line::<RecipeProps>("Recipe"));
/// // With a table of `routes!`, these two are `declaration.table("pages", declare_pages)` and
/// // `declaration.table("actions", declare_actions)`.
/// declaration.table("pages", |table| table.page::<RecipePath, ()>("/recipes/{id}", "Recipe"));
/// declaration.table("actions", |table| table.action::<Cook>("/actions/recipe/cook"));
/// declaration.parser::<CookErrors>("cookErrorsParser", "The parser of the errors of the form.");
/// declaration.file().constant("MOST_PEOPLE", "The most people of a recipe.", &12);
///
/// let text = declaration.text("import parse from \"./generated/parser.js\";\n");
/// assert!(text.ends_with(r#"
/// const parsers = parse.buildParsers<{
///   Cook: Cook;
///   CookErrors: CookErrors;
///   RecipePath: RecipePath;
///   RecipeProps: RecipeProps;
/// }>();
///
/// /** The parser of the errors of the form. */
/// export const cookErrorsParser = parsers.CookErrors;
///
/// /** The declaration of the web app: the props of each component, each page and each action. */
/// export const declaration = {
///   components: {
///     "Recipe": parsers.RecipeProps,
///   },
///   pages: {
///     "/recipes/{id}": { component: "Recipe", params: parsers.RecipePath },
///   },
///   actions: {
///     "/actions/recipe/cook": parsers.Cook,
///   },
/// } as const;
/// "#));
/// ```
pub struct Declaration {
    file: File,
    /// The names of the types that need a parser.
    checked: BTreeSet<String>,
    /// The parsers that the file exports.
    parsers: String,
    tables: String,
}

impl Declaration {
    /// The declaration of an app in `file`.
    #[must_use]
    pub fn new(file: File) -> Self {
        Self { file, checked: BTreeSet::new(), parsers: String::new(), tables: String::new() }
    }

    /// The file, for the constants of the app and for a type that needs no parser.
    pub fn file(&mut self) -> &mut File {
        &mut self.file
    }

    /// Adds the table `name` of `defineApp`: `components`, `pages` or `actions`. `write` adds its lines.
    pub fn table(&mut self, name: &str, write: impl FnOnce(&mut Self)) {
        let _ = writeln!(self.tables, "  {name}: {{");
        write(self);
        self.tables.push_str("  },\n");
    }

    /// The line of a component or of an action: the parser of its props or of its body.
    pub fn line<T: TS + 'static>(&mut self, name: &str) {
        let parser = self.parser_of::<T>();
        let _ = writeln!(self.tables, "    {name:?}: {parser},");
    }

    /// The line of an action.
    pub fn action<B: TS + 'static>(&mut self, path: &str) {
        self.line::<B>(path);
    }

    /// The line of a page. `()` is no path parameters, or no query.
    pub fn page<P: TS + 'static, S: TS + 'static>(&mut self, path: &str, component: &str) {
        let _ = write!(self.tables, "    {path:?}: {{ component: {component:?}");
        if TypeId::of::<P>() != TypeId::of::<()>() {
            let params = self.parser_of::<P>();
            let _ = write!(self.tables, ", params: {params}");
        }
        if TypeId::of::<S>() != TypeId::of::<()>() {
            let search = self.parser_of::<S>();
            let _ = write!(self.tables, ", search: {search}");
        }
        self.tables.push_str(" },\n");
    }

    /// Exports the parser of the type `T` as `name`, with the comment `docs`: for data that is not of a page or of an action.
    pub fn parser<T: TS + 'static>(&mut self, name: &str, docs: &str) {
        let parser = self.parser_of::<T>();
        let _ = write!(self.parsers, "/** {docs} */\nexport const {name} = {parser};\n\n");
    }

    /// The text of the file. `imports` is its import statements. One of them gives `parse`, the parsers that Beff makes from
    /// this file.
    #[must_use]
    pub fn text(self, imports: &str) -> String {
        let checked = self
            .checked
            .iter()
            .fold(String::new(), |all, name| all + &format!("  {name}: {name};\n"));
        format!(
            "{}\n\
             const parsers = parse.buildParsers<{{\n{checked}}}>();\n\n\
             {}\
             /** The declaration of the web app: the props of each component, each page and each action. */\n\
             export const declaration = {{\n{}}} as const;\n",
            self.file.text(imports),
            self.parsers,
            self.tables
        )
    }

    /// The parser of a type.
    fn parser_of<T: TS + 'static>(&mut self) -> String {
        let name = self.file.add::<T>();
        let parser = format!("parsers.{name}");
        self.checked.insert(name);
        parser
    }
}
