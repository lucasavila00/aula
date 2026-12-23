# aula-cloud-contract

<!-- cargo-rdme start -->

The contract between the server and the web app of aula-cloud: the path of each page and of each
action, and the types of their data. It is the one source of both sides: `aula-cloud-server` uses the
types, and the program of this crate writes them as TypeScript with
[ts-rs](https://github.com/Aleph-Alpha/ts-rs).

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-cloud-core/src/generated/contract.ts`. Git does not keep that file. It has:

| Part | Contents |
| --- | --- |
| The types | One for each type of this crate, with its comment |
| The parsers | One for the props of each component, the path and the query of each page, and the body of each action. Beff makes their code from the types. |
| `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-core` is made from it. |

The crate also has the answers of two tools of the MCP server: the cards of the videos in a chat
(`Shown`), of `show`, and `BuildWarnings`, of `warnings`.

## Change a page or an action

1. Change the type here. A new page is a line of `pages!`, a new component a line of `components!`, and a
   new action a line of `actions!`.
2. Give a new page or action its handler in `Pages` or `Actions`, in `aula-cloud-server`. One that has no
   handler does not compile.
3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
   agree with the change.

## The types

| Rust | TypeScript |
| --- | --- |
| A number, also `i64` and `usize` | `number` |
| `Vec<T>` | `ReadonlyArray<T>` |
| `Option<T>` | `T \| null \| undefined`: the server writes `null` |
| `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: the server leaves `None` out | `field?: T \| null \| undefined` |
| `Option<T>` with `#[ts(optional = nullable)]`: the server writes `null`, and the web app can leave the field out in its own data | `field?: T \| null \| undefined` |

<!-- cargo-rdme end -->
