---
"@beff/aula": minor
---

One rule for every file that a project or a kit names (#922): a path starts at the folder of the source file that gives the path. This applies to `m.Image`, to `embed` (the file and `image`) and to `fonts`.

- `asset("./brand/logo.svg")` is new. It makes a file value at the line of the call, and you can pass it to another file. `m.Image`, `embed` and `fonts` take a string or an asset.
- A kit ships its own files: a logo, pictures, fonts. `aula bundle`, `aula site` and `aula web` carry the asset files of each package that a project imports, at `node_modules/<name>/<path>`. A project replaces a kit file with its own asset (refer to `examples/kit-logo`).
- A picture on the title card works (`heading.chapter === 0` in a card). The title card runs with the project file, so each error of a card has a place.
- Each file error is at the line that gave the path, with `used at` and `title card of` lines and the frames of the kit. The codes are `asset-missing`, `asset-outside`, `asset-path`, `asset-kind`, `asset-file` and `font-file`.

What breaks:

| Call | Before | Now | Breaks when |
| --- | --- | --- | --- |
| `m.Image("x")` in a chapter file | From the chapter file | The same | Never |
| `m.Image("x")` in a helper file, a card or a kit | From the chapter file that runs | From the file of the call | The file of the call is in another folder |
| ``embed`…`("x")`` and `{ image }` | From the project folder | From the chapter file | The chapter file is in a subfolder |
| `fonts: [{ path: "x" }]` | From the project folder | From `index.ts`: the same folder | Never |

How to find it: run `aula check`. When a path has no file under the new rule but has one under the old rule, the error (`asset-missing`) gives the old file in its hint: `Note: X is a file. Before 0.18 this path started at the chapter file` (or `at the project folder` for an `embed`). To fix it, correct the path from the file of the call, or make the asset in the file next to the picture with `asset("./x")` and pass it.
