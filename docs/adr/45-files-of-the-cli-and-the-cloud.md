# ADR 45: A person trusts their own project, and aula-cloud trusts none

The projects of an install come from other people, and its server has the files of all of them. On a computer, the person runs their own project.

| | A command on a computer | A command in aula-cloud (`--isolation sandbox`) |
| --- | --- | --- |
| The files | All that the person can read or write | The current folder and a new temporary folder. The files that aula downloads (`cdn/` of the asset cache), only to read. |
| A link of a package that leaves the project | Works: npm and pnpm make such links | An error |
| The addresses | All | One: that of the install |

- The code of a project has no function that reaches a file or an address. Native code outside the isolates does it ([the runtime](../../crates/aula-runtime/README.md)), so the code cannot change the rule.
- Only aula writes the asset cache: the files that it downloads and checks, and the speech, the times, the checks, the drawings, the final sounds and the parts of the MP4 files that it makes.

## The speech server

The code of a project cannot reach the speech server: its provider can take money for each sentence, and the only key is its URL.

- `aula build-cloud` runs the code of a project in the sandbox. The native code of the same process asks the speech server for each sentence.
- `aula export`, `aula speak` and `aula build --prebuilt` get the URL from the option `--speech-server`. Native code asks the server there too. No output, no log and no status of the aula daemon has the path of the URL.
- The code cannot send a request to the speech server, read the options of the command, or read the speech in the asset cache. It gets only the answers of the functions of aula.
