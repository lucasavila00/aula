# aula-contract

The TypeScript of the contract between aula and a page or a host. The crate [`aula-contract`](../../crates/aula-contract) has the types, and this package writes them as TypeScript.

| Entry | Contents |
| --- | --- |
| `.` | The records and the messages of a player and its host ([the contract](../../docs/contracts/build-play.md)), and the data of the page of `aula speak` and `aula music`, and their readers. A reader refuses a wrong record in one line. |
| `./either` | A failure that a caller handles is a value: `Either<E, A>`. `parseJson` gives one for a text that can be bad JSON, and `settled` for a promise that can fail. The [rules of the errors](../../AGENTS.md#errors) say when to use it. It imports nothing. The errors that have a diagnostic of the engine (`fault`, `AulaError`) are in `aula-engine`. |

It has nothing of aula-cloud: the types of its pages and its actions are in [`aula-cloud-client`](../aula-cloud-client/README.md).

The web app of aula-cloud shows a player and draws no video, so this package imports no engine.

To change a type, change it in Rust and run `pnpm install`.
