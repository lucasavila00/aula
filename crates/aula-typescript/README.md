# aula-typescript

<!-- cargo-rdme start -->

## What it is

A writer of TypeScript: it puts Rust types and constants in one TypeScript file, with
[ts-rs](https://github.com/Aleph-Alpha/ts-rs). It knows only the words of the two languages: type, name, constant, package.

```rust
use aula_typescript::File;
use serde::Serialize;
use ts_rs::TS;

/// A recipe.
#[derive(Serialize, TS)]
struct Recipe { name: String, steps: Vec<String>, photo: Option<String> }

let mut file = File::new("Written by a program. Do not edit.");
file.add::<Recipe>();
file.constant("LIMIT", "The most recipes of a list.", &50);
assert_eq!(file.text(""), "\
// Written by a program. Do not edit.

/**
 * A recipe.
 */
export type Recipe = { name: string, steps: ReadonlyArray<string>, photo: string | null | undefined, };

/** The most recipes of a list. */
export const LIMIT = 50 as const;
");
```

## What it refuses

A type, a name or a text of one program. The comment at the start of a file looks right here, because each file needs one. But
it says which command writes the file, so the caller gives it.

## What it exports

| Concept | Why a writer of TypeScript has it | The same in |
| --- | --- | --- |
| `File` | The text of one file, from its types and its constants | `Typescript` of `specta-typescript` |
| `File::import`, `File::names` | A type has one declaration: the file of another package imports it | `#[ts(export_to)]` of `ts-rs`, which imports by the path of a file |

## What it does not do

| Work | Who does it |
| --- | --- |
| Say how a type looks in TypeScript | `ts-rs`, with `#[derive(TS)]` and the attributes of serde |
| Make a parser from a type | [Beff](https://github.com/beff-org/beff), from the file |
| Write the pages and the actions of a web app | `aula-inertia`, in `typescript` |
| Write the file to the disk | The caller |

## The types

| Rust | TypeScript |
| --- | --- |
| A number, also `i64` and `usize` | `number` |
| `Vec<T>` | `ReadonlyArray<T>` |
| `Option<T>` | `T \| null \| undefined`: Rust writes `null` |
| `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: Rust leaves `None` out | `field?: T \| null \| undefined` |
| `Option<T>` with `#[ts(optional = nullable)]`: TypeScript can leave the field out in its own data | `field?: T \| null \| undefined` |

<!-- cargo-rdme end -->
