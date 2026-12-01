---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Each command takes the path of a project folder (the folder with `index.ts`). There is no workspace: aula does not search upward for a `projects/` folder, and the name `projects/` has no meaning.

- `aula check <folder> [<chapter> ...] [--json]`, `aula preview <folder> <out> …`, `aula render <folder> <file.mp4>`, `aula bundle <folder> <file.zip>`, `aula script <folder>` and `aula timeline <folder> …`. `check` checks one project: the `projects` list of `check --json` has one row.
- `aula web [<folder>]` (default: the current folder) shows each subfolder that has `index.ts`, and the folder itself if it has `index.ts`. The page of a folder that you open, and of a zip, finds the projects in the same way.
- Messages name files by their paths from the working directory.
- `@beff/aula-method`: the type `SourcesWorkspace` is now `SourcesRoot`, and the message of `missingSources` is `this path is not a file`.

Migration, with no compatibility layer:

1. Give the project folder to each command: `aula check projects/first-video` in place of `aula check first-video`. To check all the projects, run `aula check` for each folder.
2. Run `aula web projects` (or `aula web` in that folder) in place of `aula web`.
3. The projects can stay in `projects/`, or move to any folder. Keep the packages that they import (their kit) in a `node_modules` folder of the folder that `aula web` shows, for example by making that folder a package.
4. In a sources check, rename `SourcesWorkspace` to `SourcesRoot`.
