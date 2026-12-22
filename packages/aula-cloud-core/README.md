# aula-cloud-core

The data of aula-cloud's web pages and chat cards, the declaration of its web app, the finished narration cues, and the link formats that the web app and the player share. It has no I/O and no React. Its layer is `core`: it imports only the core packages `aula-ui` and `aula-inertia`.

| File | Contents |
| --- | --- |
| `src/pages.ts` | `Check`, `Video`, `Series`, `RepositoryRow`, `Published`, `BranchRow` (the draft name, its branch id, the state, the check and the time of a draft), `DraftState`, `Changes` and its videos, chapters and paragraphs (`changesLine`, `videoChangesLine`, `videoRowLine`), `Version` (a commit of `main`, ADR 31), `VersionRow`, `CommitRow`, `CommitDetail`, `BranchVideo`, `CodeLocation`, `BuildState`, `BuildRow`, `DeploymentRow`, `BuildStep`, `BuildDetail`, the props of each page including `Deployments` and `RepositoryDeployments`, `codeUrl`, which picks one of the three code paths, and the `retryable` prop of the commit and build pages. |
| `src/app.ts` | `cloudApp` (`defineApp` of `aula-inertia`): each page component and the parser of its props, each page path and its component, and each action path and the parser of its body. Each link, action call, handler type and run-time check of the web app comes from it. |
| `src/actions.ts` | The body of each action (`CreateProject`, `RenameProject`, `ArchiveProject`, `RenameDraft`, `PublishDraft`, `CloseDraft`, `RetryBuild`, `SetCodeMode`, `SignOut`), the query of a page (`CommitsSearch`, `CodeSearch`, `BuildsSearch`, `VideoSearch`) and the path parameters with a number or a union (`VersionParams`, `VersionVideoParams`, `BuildParams`). |
| `src/snapshot.ts` | `Snapshot` and its items, chapters and videos. |
| `src/card.ts` | `Card`, the data of one card of the tool `show` (the title, project, draft or published, and link). |
| `src/parsers.ts` | The records of contract 1 (`docs/contracts/build-play.md`): the metadata file (`BuildMetadata`, a union of `BuildBuilt` and `BuildFailed`, and their parts), the cues that a build misses (`MissingCue`), the host data (`HostData`), the lite start data (`LiteStart`), the answer of the tool `watch` (`Watched`) and the messages of a player in a frame (`PlayerMessage`); the props of each page and the types of `actions.ts`; and their Beff parsers (`Parsers`). |
| `src/contract.ts` | `CONTRACT` (1), `CONTRACT_AULA` (the first and the last aula of each contract), the readers of the host data, the lite start data and the messages of a player (`readHostData`, `readLiteStart`, `readPlayerMessage`: `contract` first, then the Beff type). |
| `src/generated/contract.ts` | The pages and the actions that the server in Rust has, as types. `pnpm build:engine` writes it from [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), and Git does not keep it. Nothing imports it yet (#2573), and no test compares it with the types of the web app. To compare them by hand, open it next to `pages.ts` and `actions.ts`. |
| `src/index.ts` | The package entry: every type and helper above. |

`@beff/aula-cli` uses it for the metadata file and the narration answers of `aula build`; `aula-cloud-client` uses it for the pages and the card view; `aula-player` reads the host data and the lite start data.
