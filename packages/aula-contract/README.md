# aula-contract

The TypeScript of the contracts between two programs. The Rust crates have the types, and this package writes them as TypeScript.

| Entry | Contents |
| --- | --- |
| `.` | The records and the messages of a player and its host ([the contract](../../docs/contracts/build-play.md)), and the data of the page of `aula speak` and `aula music`, from [`crates/aula-contract`](../../crates/aula-contract), and their readers. A reader refuses a wrong record in one line. |
| `./either` | A failure that a caller handles is a value: `Either<E, A>`. `parseJson` gives one for a text that can be bad JSON, and `settled` for a promise that can fail. The [rules of the errors](../../AGENTS.md#errors) say when to use it. It imports nothing. The errors that have a diagnostic of the engine (`fault`, `AulaError`) are in `aula-engine`. |
| `./cloud-contract.txt` | The types of the pages and the actions of aula-cloud, from [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract). `aula-cloud-client` copies it, and makes its parsers. |
| `./test-data/*.json` | Test data, not a contract: the answers of the tests of [`crates/aula-cloud-bff`](../../crates/aula-cloud-bff), and the list of the videos in them. The stories of `aula-storybook` show these answers. No program ships them. |

The web app of aula-cloud shows a player and draws no video, so this package imports no engine.

To change a type, change it in Rust and run `pnpm install`.
