# aula-cloud-contract

<!-- cargo-rdme start -->

The contract between the server and the web app of aula-cloud: the path of each page and of each
action, and the types of their data. It is the one source of both sides: `aula-cloud-server` uses the
types, and the program of this crate writes them as TypeScript with `aula-typescript`.

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-cloud-client/src/generated/contract.ts`. Git does not keep that file. It has:

| Part | Contents |
| --- | --- |
| The types | One for each type of this crate, with its comment |
| The parsers | One for the props of each component, the path and the query of each page, and the body of each action. Beff makes their code from the types. |
| `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-client` is made from it. |

The crate also has five answers of the MCP server: those to the cards of the videos in a chat, of the tools
`show` (`Shown`) and `watch` (`Watched`), and those of the tools `warnings` (`BuildWarnings`), `comments`
(`ProjectComments`) and `threads` (`DraftThreads`).

## Change a page or an action

1. Change the type here. A new page is a line of `pages!`, a new component a line of `components!`, and a
   new action a line of `actions!`.
2. Give a new page or action its handler in `Pages` or `Actions`, in `aula-cloud-server`. One that has no
   handler does not compile.
3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
   agree with the change.

<!-- cargo-rdme end -->
