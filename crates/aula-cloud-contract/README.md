# aula-cloud-contract

<!-- cargo-rdme start -->

The contract between the frontend server and the web app of aula-cloud: the table of the routes (`routes.rs`), who can
ask for each one (`access.rs`), and the types of the data of each page and action. It is the one source of both sides: `aula-cloud-bff` uses the
types, and the program of this crate writes them as TypeScript with `aula_contract::typescript`.

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-cloud-client/src/generated/contract.ts`. Git does not keep that file. It has:

| Part | Contents |
| --- | --- |
| The types | One for each type of this crate, with its comment |
| The parsers | One for the props of each component, the path and the query of each page, and the body of each action. Beff makes their code from the types. |
| `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-client` is made from it. |

`inertia` is the server half of Inertia: the form of a page and of an action, and their protocol. The table of the routes
makes the router of the server from it.

The crate also has six answers of the MCP server: those to the cards of the videos in a chat, of the tools
`show` (`Shown`) and `watch` (`Watched`), and those of the tools `errors` (`RunErrors`), `warnings`
(`RunWarnings`), `issues` (`ProjectIssues`) and `comments` (`DraftComments`).

## Change a page or an action

1. Change the type here. A new page or action is a row of the table of the routes (`routes.rs`): `routes!` of
   `inertia` says how to write it. A new component is a line of `components!`.
2. Give a new row its handler in `Handlers`, in `aula-cloud-bff` (`routes.rs`). A row that has no handler does
   not compile.
3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
   agree with the change.

<!-- cargo-rdme end -->
