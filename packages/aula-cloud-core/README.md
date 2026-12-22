# aula-cloud-core

The data of aula-cloud's web pages and chat cards, the declaration of its web app, the finished narration cues, and the link formats that the web app and the player share. It has no I/O and no React. Its layer is `core`: it imports only the core package `aula-inertia`.

| File | Contents |
| --- | --- |
| `src/generated/contract.ts` | The types of the pages, the actions and the cards, their parsers, and the declaration of the web app. `pnpm install` writes it from the Rust types of [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract), and Git does not keep it. To change a type, change it in Rust and run `pnpm install`. |
| `src/app.ts` | `cloudApp` (`defineApp` of `aula-inertia`), made from that declaration. Each link, each action call and each check in the browser comes from it. |
| `src/pages.ts` | What the pages write from their data: `codeUrl`, which picks one of the three code paths, and the texts of counts, times and changes (`countLine`, `dayTime`, `changesLine`, `videoChangesLine`, `videoRowLine`). |
| `src/snapshot.ts` | `Snapshot` and its items, chapters and videos. |
| `src/parsers.ts` | The records of contract 1 (`docs/contracts/build-play.md`), by hand: the metadata file (`BuildMetadata`, a union of `BuildBuilt` and `BuildFailed`, and their parts), the cues that a build misses (`MissingCue`), the host data (`HostData`), the lite start data (`LiteStart`), the answer of the tool `watch`, which has the lite start data (`Watched`), and the messages of a player in a frame (`PlayerMessage`); and their Beff parsers (`Parsers`). |
| `src/contract.ts` | `CONTRACT` (1), `CONTRACT_AULA` (the first and the last aula of each contract), the readers of the host data, the lite start data and the messages of a player (`readHostData`, `readLiteStart`, `readPlayerMessage`: `contract` first, then the Beff type). |
| `src/index.ts` | The package entry: every type and helper above. |

`@beff/aula-cli` uses it for the metadata file and the narration answers of `aula build`; `aula-cloud-client` uses it for the pages and the card view; `aula-player` reads the host data and the lite start data.
