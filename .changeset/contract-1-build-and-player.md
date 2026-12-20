---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
---

aula-cloud and the aula of a video talk through contract 1, which has a build API and a player API. Refer to `reference/build.md` of `@beff/aula-method`.

- `aula build` needs both `--json-metadata <file>` and `--narration <url>`. Its first request to the narration service is `POST /start` with the contract, the version of aula and the language. A refusal stops the command with one line.
- The metadata file is a union on `result` (`"built"` or `"failed"`). A built site gives each fact as a named field: the videos and their pages, the series, the player files with their SHA-256, the hosted files, and the cloud voice.
- `dist/` has no `aula-cloud-voice.json` and no `aula-cue/` folder. The host gives the player its host data at `aula-host.json`, and the card gives the lite player the `aula-lite` element.
- The command `aula narrate` is removed. Use `aula build`.

This is a breaking change: aula-cloud refuses a build of an older aula with one line, and an install must deploy again with its data deleted (ADR 27).
