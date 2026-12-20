---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": minor
---

`aula site --narration` now only turns narration on. It takes no URL.

`--narrator-url <url>` is the base URL of the narration service of the host. It needs `--narration`. `--narrator-url` without `--narration` is a wrong argument.

The host command is:

```sh
aula site dist --narration --narrator-url <url> --json-metadata aula-build.json --thumbnails <folder>
```
