# aula-cloud-contract

<!-- cargo-rdme start -->

## What it is

The web interface of aula-cloud, as data: each path, who can ask for it, and the types of what it takes and gives. The server
and the web app read the same declaration: `aula-cloud-bff` uses these types, and the program of this crate writes them as
TypeScript.

It knows the words of aula-cloud, and it opens nothing outside the process. Its program only prints a text.

## What it refuses

- **An answer that no page and no card reads.** The answer of the tool `errors` looks right here, because it has the errors of
  the page of a run. But only an agent reads it, so `aula-cloud-bff` has it, beside the tool.
- **A field that no page, no card and no agent reads.** The server keeps the value for itself.
- **What only the server needs to make an answer:** a row, a query, a handler.

Its API has no table, no object of the bucket and no word of the protocol of Inertia.

## What it exports

| Concept | Why it is here | The same in |
| --- | --- | --- |
| `ROUTES`, and one constant for each path, for example `PROJECT` | The table of the routes (`routes.rs`): the path, its parameters, its page or its body, who can ask, and who can keep the answer. The server makes its router and its links from it, and the web app its links and its actions | The paths of an OpenAPI file |
| `who`, `Who`, `Credential` | Who can ask for a path, as a type that the server gives a guard, and as data | The security schemes of an OpenAPI file |
| `is_reserved` | The addresses that an organization cannot have, because a path of the table starts with them | |
| The props of each page, for example `ProjectProps`, with their parts | What the server sends and a page shows | The response schemas of an OpenAPI file |
| `PageOf`, `PageAfter` | The two forms of a long list, for a page and for a tool: `docs/adr/52-a-long-list-is-in-pages.md` | The connections of Relay |
| The body of each action, for example `CreateOrg`, and the errors of the forms | What the web app sends, and what a form shows after a refusal | The request schemas of an OpenAPI file |
| `Refusal`, with `limit_text`, the text of a limit, and `minute`, the form of a time, both for an agent | Why the server did not do what a person or their agent asked, as a code with its values. The web app has the text of each code in each language, and the English text here is for an agent | The problem types of RFC 9457 |
| `Shown`, `Watched` | What a card in a chat shows: it is a page in the frame of another program, and the tools `show` and `watch` give it its data | |
| `code_key` | The name under which the browser keeps the changed files between two commits. The server reads it in a request, and then does not send them again | The key of a query of TanStack Query |
| `typescript` | The text of the TypeScript file | `openapi-typescript` |

The TypeScript file is `packages/aula-cloud-client/src/generated/contract.ts`. `pnpm install` and `pnpm build:engine` write
it, and git does not keep it. It has:

| Part | Contents |
| --- | --- |
| The types | Each type that the web app can get or send, with its comment |
| The parsers | One for the props of each component, the path and the query of each page, the body of each action, the answer of `watch`, the lines of a log, and the errors of each form. Beff makes their code from the types. |
| `EMBED_HEADERS` | The headers of the embed page: the web tests serve their embed page with them |
| `ROLE_RIGHTS` | A table of `aula-cloud-rules`: the rights of each role |
| `declaration` | The components, the pages and the actions, with their parsers. `cloudApp` of `aula-cloud-client` is made from it. |

## What it does not do

| Work | Who does it |
| --- | --- |
| The form of a table of routes, the router, the protocol between the page and the server, and the form of `declaration` | `aula-inertia` |
| Check who asks, and make the data | `aula-cloud-bff` |
| The answers and the inputs of the tools for an agent | `aula-cloud-bff` |
| Say what a role, a right or a state is | `aula-cloud-rules` |
| The calls between the two servers | `aula-cloud-rules`, in `s2s` |
| The messages between the web app and a player | `aula-contract` |
| Write the text of the TypeScript types | `aula-typescript` |

## Change a page or an action

1. Change the type here. A new page or action is a row of the table of the routes (`routes.rs`): `routes!` of
   `aula-inertia` says how to write it. A new component is a line of `components!`.
2. Give a new row its handler in `Handlers`, in `aula-cloud-bff` (`routes.rs`). A row that has no handler does
   not compile.
3. Run `pnpm install`. `pnpm check:static` then gives an error for each place in the web app that does not
   agree with the change.

<!-- cargo-rdme end -->
