//! # What it is
//!
//! A writer of TypeScript: it puts Rust types and constants in one TypeScript file, with
//! [ts-rs](https://github.com/Aleph-Alpha/ts-rs). It knows only the words of the two languages: type, name, constant, package.
//!
//! ```
//! use aula_typescript::File;
//! use serde::Serialize;
//! use ts_rs::TS;
//!
//! /// A recipe.
//! #[derive(Serialize, TS)]
//! struct Recipe { name: String, steps: Vec<String>, photo: Option<String> }
//!
//! let mut file = File::new("Written by a program. Do not edit.");
//! file.add::<Recipe>();
//! file.constant("LIMIT", "The most recipes of a list.", &50);
//! assert_eq!(file.text(""), "\
//! // Written by a program. Do not edit.
//!
//! /**
//!  * A recipe.
//!  */
//! export type Recipe = { name: string, steps: ReadonlyArray<string>, photo: string | null | undefined, };
//!
//! /** The most recipes of a list. */
//! export const LIMIT = 50 as const;
//! ");
//! ```
//!
//! # What it refuses
//!
//! A type, a name or a text of one program. The comment at the start of a file looks right here, because each file needs one. But
//! it says which command writes the file, so the caller gives it.
//!
//! # What it exports
//!
//! | Concept | Why a writer of TypeScript has it | The same in |
//! | --- | --- | --- |
//! | `File` | The text of one file, from its types and its constants | `Typescript` of `specta-typescript` |
//! | `File::import`, `File::names` | A type has one declaration: the file of another package imports it | `#[ts(export_to)]` of `ts-rs`, which imports by the path of a file |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Say how a type looks in TypeScript | `ts-rs`, with `#[derive(TS)]` and the attributes of serde |
//! | Make a parser from a type | [Beff](https://github.com/beff-org/beff), from the file |
//! | Write the pages and the actions of a web app | `aula-inertia`, in `typescript` |
//! | Write the file to the disk | The caller |
//!
//! # The types
//!
//! | Rust | TypeScript |
//! | --- | --- |
//! | A number, also `i64` and `usize` | `number` |
//! | `Vec<T>` | `ReadonlyArray<T>` |
//! | `Option<T>` | `T \| null \| undefined`: Rust writes `null` |
//! | `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: Rust leaves `None` out | `field?: T \| null \| undefined` |
//! | `Option<T>` with `#[ts(optional = nullable)]`: TypeScript can leave the field out in its own data | `field?: T \| null \| undefined` |

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use serde::Serialize;
use ts_rs::{Config, TS, TypeVisitor};

/// A TypeScript file.
pub struct File {
    header: String,
    config: Config,
    /// The declaration of each type, by its name.
    types: BTreeMap<String, String>,
    /// The package of each type that the file imports and does not declare, by the name of the type.
    packages: BTreeMap<String, String>,
    /// Those of `packages` that the file uses, by their package.
    imported: BTreeMap<String, BTreeSet<String>>,
    constants: String,
}

impl File {
    /// A file with no types. Each line of `header` is a comment at its start: it says which program writes the file.
    #[must_use]
    pub fn new(header: &str) -> Self {
        Self {
            header: header.lines().fold(String::new(), |all, line| all + "// " + line + "\n"),
            // The data is JSON: a large integer is a `number` too, and never a `bigint`.
            config: Config::new().with_large_int("number"),
            types: BTreeMap::new(),
            packages: BTreeMap::new(),
            imported: BTreeMap::new(),
            constants: String::new(),
        }
    }

    /// The types `names` come from the package `package`: the file imports those that it uses, and does not declare them.
    /// Call it before [`File::add`].
    pub fn import<'a>(&mut self, package: &str, names: impl IntoIterator<Item = &'a str>) {
        self.packages.extend(names.into_iter().map(|name| (name.to_owned(), package.to_owned())));
    }

    /// Adds the type `T` and each type that it has. Gives its name.
    pub fn add<T: TS + 'static>(&mut self) -> String {
        self.visit::<T>();
        T::name(&self.config)
    }

    /// The name of each type that the file declares.
    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.types.keys().map(String::as_str)
    }

    /// Adds the constant `name` with the comment `docs`.
    ///
    /// # Panics
    ///
    /// The value cannot be JSON.
    pub fn constant(&mut self, name: &str, docs: &str, value: &impl Serialize) {
        let value = serde_json::to_string(value).expect("a constant is JSON");
        let _ =
            write!(self.constants, "\n/** {docs} */\nexport const {name} = {value} as const;\n");
    }

    /// The text of the file. `imports` is TypeScript that goes before the types: the other import statements of the file.
    #[must_use]
    pub fn text(self, imports: &str) -> String {
        let types: String = self.types.into_values().collect();
        let imported = self.imported.into_iter().fold(String::new(), |all, (package, names)| {
            let names: Vec<_> = names.into_iter().collect();
            all + &format!("\nimport type {{ {} }} from \"{package}\";\n", names.join(", "))
        });
        format!("{}{imported}{imports}{types}{}", self.header, self.constants)
    }
}

impl TypeVisitor for File {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // A type of Rust itself has no file and no declaration.
        if T::output_path().is_none() || self.types.contains_key(&T::ident(&self.config)) {
            return;
        }
        let name = T::ident(&self.config);
        if let Some(package) = self.packages.get(&name) {
            self.imported.entry(package.clone()).or_default().insert(name);
            return;
        }
        let docs = T::docs().unwrap_or_default();
        // The types of the TypeScript code: a parser of Beff takes a missing field for `null`.
        let declaration = T::decl(&self.config)
            .replace("Array<", "ReadonlyArray<")
            .replace(" | null", " | null | undefined");
        let declaration = format!("\n{docs}export {declaration}\n");
        self.types.insert(name, declaration);
        T::visit_dependencies(self);
    }
}
