---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` makes each diagnostic one time, and it checks the sources.

- `@beff/aula`: the paragraph checks of a kit run one time, after the chapter is drawn (`renderChapter`), with what was on screen. `readChapter` gives the text and the text problems only.
- `@beff/aula`: `Host` has `exists(path)`: true when `path`, from the working directory, is a file. A paragraph check gets it as `chapter.exists(path)` (`CheckedChapter`). The CLI reads the file system. The web app gives true.
- `@beff/aula`: `check` of `@beff/aula/text` checks one chapter: `check(narration, index, text)`.
- `@beff/aula-method`: `findings` reports each path in `sources` that is not a file, as a warning at the paragraph's line. `missingSources` and `SourcesRoot` are removed.
- `@beff/aula-cli`: the CLI loads the project one time, and the commands take its `ProjectDefinition`. `aula check` prints the sources findings.

Migration, with no compatibility layer:

1. Delete your sources check script (such as `check-sources.ts`) and its `package.json` script. Run `aula check <folder>` from the folder that the source paths start from, such as the repository root.
2. A test of a paragraph check draws the chapter: `renderChapter(project, 1, { narration: estimateNarration(project.title, [text]), lint: true })` in place of `readChapter(project, 1)`.
3. A `Host` that you make gives `exists`, for example `exists: (path) => existsSync(path)`.
4. Call `check(narration, index, text)` for each chapter in place of `check(texts, narration)`.
