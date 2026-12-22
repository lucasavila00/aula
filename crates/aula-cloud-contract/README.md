# aula-cloud-contract

<!-- cargo-rdme start -->

The contract between the server and the web app of aula-cloud: the path of each page and of each
action, and the types of their data. `aula-cloud-server` uses the types, and the program of this
crate writes them as TypeScript with [ts-rs](https://github.com/Aleph-Alpha/ts-rs).

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-cloud-core/src/generated/contract.ts`. Git does not keep that file. It has:

| Type | Contents |
| --- | --- |
| `Pages` | The component, the type of the path parameters and the type of the query of each path |
| `Components` | The type of the props of each component |
| `Actions` | The type of the body of each action |
| The other types | One for each type of this crate, with its comment |

The web app does not use the file yet (#2573): it has its own types, and no test compares the two. To
compare them by hand, open the file next to `pages.ts` and `actions.ts` of `packages/aula-cloud-core/src`.

## Change a page or an action

1. Change the type here, and in `packages/aula-cloud-core/src`.
2. Run `pnpm build:engine`, and compare the two by hand.

A new page is a line of `pages!`, a new component a line of `components!`, and a new action a line of
`actions!`.

## The types

| Rust | TypeScript |
| --- | --- |
| A number, also `i64` and `usize` | `number` |
| `Option<T>` | `T \| null` |
| `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: the server leaves `None` out | `field?: T \| null` |
| `Option<T>` with `#[ts(optional = nullable)]`: the server writes `null`, and the web app also takes a missing field | `field?: T \| null` |

<!-- cargo-rdme end -->
