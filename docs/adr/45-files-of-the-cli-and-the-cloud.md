# ADR 45: A person trusts their own project, and aula-cloud trusts none

The projects of an install come from other people, and its server has the files of all of them. On a computer, the person runs their own project.

| | A command on a computer | A command in aula-cloud (`--isolation sandbox`) |
| --- | --- | --- |
| The files | All that the person can read or write | The current folder and a new temporary folder. The asset cache, only to read. |
| A link that leaves the project | Works: npm and pnpm make such links | An error |
| The addresses | All | One: that of the install |

- The code of a project has no function that reaches a file or an address. Native code outside the isolates does it ([the runtime](../../crates/aula-runtime/README.md)), so the code cannot change the rule.
- Only aula writes the asset cache: the files that it downloads and checks, and the speech and the times that it makes.

## The speech server

The code of a project cannot reach the speech server: it has no authentication, and its provider can take money for each sentence.

- `aula narrate` runs no code of a project. It gets the speech from a port that is open only while it runs.
- `aula build` and `aula mix` run the code of the project, in the sandbox. This is why aula-cloud has one command for each step ([ADR 63](63-aula-build-and-aula-cloud-share-each-step.md)).
