# aula-contract

The TypeScript of the contracts between two programs. The Rust crates have the types, and this package writes them as TypeScript.

| Entry | Contents |
| --- | --- |
| `.` | The records and the messages of a player and its host ([the contract](../../docs/contracts/build-play.md)), and the data of the page of `aula speak` and `aula music`, from [`crates/aula-contract`](../../crates/aula-contract), and their readers. A reader refuses a wrong record in one line. |
| `./cloud-contract.txt` | The types of the pages and the actions of aula-cloud, from [`crates/aula-cloud-contract`](../../crates/aula-cloud-contract). `aula-cloud-client` copies it, and makes its parsers. |

The web app of aula-cloud shows a player and draws no video, so this package imports no engine.

To change a type, change it in Rust and run `pnpm install`.
