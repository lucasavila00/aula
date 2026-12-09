---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Every folder has an `index.ts`. A group of videos is `defineSeries` (#1003).

- Each command reads only `<folder>/index.ts`. With no `index.ts`, it stops: `no index.ts in <folder>: export default defineProject(...) or defineSeries(...)`. There is no folder scan, no order prefix and no section folder.
- `defineSeries({ id, title, videos, recommendedNarrator?, theme?, card?, fonts?, lexicon? })` lists its videos and nested series in order. A video uses its own value of each optional field, else the value of the nearest series above it, as a whole value.
- `defineProject`, `defineSeries({ id, title, videos })` and `defineChapter` need an `id`: lowercase letters and digits, in words joined by one `-`. It is the URL of a video, its name in `aula check` and in `--video`, and the chapter name (`double-the-side`, with no number; a chapter id is not `title`). The title is a display string only.
- `preview`, `export`, `script` and `timeline` take `--video <id>` on a series.
- `aula site --title` and `--voice` are removed: the title and the voice come from `index.ts`.
- The web app shows the id of each video under its title.

To migrate: add an `id` to each `defineProject` (its folder name without the number prefix keeps its URL) and to each `defineChapter`. A chapter name loses its `NN-` number: `01-double-the-side` is now `double-the-side`. Add an `index.ts` with `defineSeries({ id, title, videos })` that imports and lists the videos of a folder.
