//! Writes the Rust types and constants that TypeScript also uses as one TypeScript file, with
//! [ts-rs](https://github.com/Aleph-Alpha/ts-rs). `pnpm install` and `pnpm build:engine` run a program of
//! each crate that has such types (`scripts/engine-build.ts` of `packages/aula-engine`, `scripts/build.ts` of `packages/aula-contract` and of `packages/aula-voice`,
//! `scripts/contract.ts` of `packages/aula-cloud-client`), and Git does not keep the files:
//!
//! | Crate | File |
//! | --- | --- |
//! | `aula-contract` | `packages/aula-contract/src/generated/contract.ts` |
//! | `aula-site` | `packages/aula-engine/src/generated/site.ts` |
//! | `aula-narration` | `packages/aula-engine/src/generated/narration.ts` |
//! | `aula-check` | `check.ts` in `packages/aula-engine/src/generated/` |
//! | `aula-text-voice` | `packages/aula-voice/src/generated/text-voice.ts` |
//! | `aula-cloud-contract` | `packages/aula-cloud-client/src/generated/contract.ts` |
//!
//! Beff makes the parsers from the types.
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

use std::collections::BTreeMap;
use std::fmt::Write as _;

use serde::Serialize;
use ts_rs::{Config, TS, TypeVisitor};

/// A TypeScript file.
pub struct File {
    config: Config,
    /// The declaration of each type, by its name.
    types: BTreeMap<String, String>,
    constants: String,
}

impl Default for File {
    fn default() -> Self {
        Self {
            // The data is JSON: a large integer is a `number` too, and never a `bigint`.
            config: Config::new().with_large_int("number"),
            types: BTreeMap::new(),
            constants: String::new(),
        }
    }
}

impl File {
    /// Adds the type `T` and each type that it has. Gives its name.
    pub fn add<T: TS + 'static>(&mut self) -> String {
        self.visit::<T>();
        T::name(&self.config)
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

    /// The text of the file, which the crate `from` writes. `imports` is its import statements.
    #[must_use]
    pub fn text(self, from: &str, imports: &str) -> String {
        let types: String = self.types.into_values().collect();
        format!(
            "// Written by crates/{from} from its Rust types.\n\
             // Do not edit: `pnpm build:engine` replaces it.\n{imports}{types}{}",
            self.constants
        )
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
