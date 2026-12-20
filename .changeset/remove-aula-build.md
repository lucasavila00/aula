---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": minor
---

`aula build` is removed. `aula site <out>` is the only command that makes a site.

`aula site` takes optional cloud arguments. Each is independent of the others. `--narration <url>` narrates with the voice of that aula-cloud install. `--json-metadata <file>` writes the metadata file of contract 1, with the snapshot. A check error is then not a failed command. `--thumbnails <folder>` writes a PNG of each video into `<folder>/<id>.png`, and the metadata file names each path.

A plain `aula site` works as before. It draws no picture.

The cloud build runs `npm ci` and one `aula site` command:

```sh
aula site dist --narration http://narration --json-metadata aula-build.json --thumbnails /tmp/aula-thumbnails
```

The Worker reads each thumbnail from the metadata file. It stores each PNG at the same R2 key as before.
