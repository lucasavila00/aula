# aula-contract

## What it is

The TypeScript of the contract between aula and a page or a host of its videos. The crate [`aula-contract`](../../crates/aula-contract) has the types, and this package writes them as TypeScript.

It knows the words of a player and its host: video, build, message, voice.

## What it refuses

- **A type that Rust does not have.** To change a type, change it in Rust and run `pnpm install`. A type in TypeScript only is a second source of the contract.
- **A type of aula-cloud.** The types of its pages and its actions look right here, but only its own server and web app exchange them. They are in [`aula-cloud-client`](../aula-cloud-client/README.md).
- **An import of the engine.** The web app of aula-cloud shows a player and draws no video.

## What it exports

| Entry | Why a contract has it |
| --- | --- |
| `.` | The records and the messages of a player and its host ([the contract](../../docs/contracts/build-play.md)), the data of the page of `aula speak` and `aula music`, and their readers. A reader refuses a wrong record in one line. |
| `./either` | A failure that a caller handles is a value: `Either<E, A>`. `parseJson` gives one for a text that can be bad JSON, and `settled` for a promise that can fail. The [rules of the errors](../../AGENTS.md#errors) say when to use it. It imports nothing. |
| `./either/types` | The declarations of `./either`, for the types that aula publishes. |
| `./types` | The declarations of the records and the messages, for the types that aula publishes. |

## What it does not do

| Work | Who does it |
| --- | --- |
| Declare the types, and write them as TypeScript | `crates/aula-contract` |
| Send the messages, and answer them | `aula-player` and `aula-cloud-client` |
| The errors that have a diagnostic of the engine (`fault`, `AulaError`) | `aula-engine` |
