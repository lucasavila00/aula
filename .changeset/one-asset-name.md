---
"@beff/aula-cli": patch
---

Each file of a kit now has one name: its real path from the root, after the links. A kit that is a link to a folder in the root (a `file:` or workspace package, such as `"ay-kit": "file:./ay-kit"`) gives `ay-kit/brand/logo.svg`. `aula check`, `aula web` and `aula site` give the same name. Before, `aula site` wrote each file of such a kit two times, at `media/ay-kit/…` and at `media/node_modules/ay-kit/…`. Now it writes each file one time. The old `node_modules/<name>/…` URLs of the files of a linked kit in the root change to the real paths. A package whose real folder is outside the root keeps `node_modules/<name>/<path>`.
