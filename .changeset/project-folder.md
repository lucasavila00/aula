---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A project is a folder with `index.ts`. This is the one shape: in a workspace, in a project zip and in the web app.

- **Project**: `projects/<name>/` has `index.ts`, whose default export is `defineProject({ title, theme, storyboard, chapters })`, the chapter modules and the project's other files. A project imports only the files of its folder and packages.
- **Theme**: `defineProject` takes the `theme` (required): `import { theme } from "<kit>"`. `readChapter` and `renderChapter` read the theme of the project: their options have no `theme`. `missingSources(projects, { root, exists })` takes no `theme`.
- **Workspace**: the nearest folder upward that has a `projects` folder. aula finds each `projects/<name>/index.ts`, in the order of the folder names. The `aula` field of `package.json` (`entry`, `theme`) and the entry module that listed the projects are gone.
- **Zip**: `aula bundle` writes the project folder at the root of the zip, and `node_modules/<name>/` for each package that the project imports (its kit). The zip has no root `package.json`. `bundle` stops when the project imports a file that is outside its folder and in no package.
- **Web app**: the page opens a project folder (a zip, or an unzipped zip: `index.ts` at its root) or a workspace (`projects/<name>/index.ts`). A kit is in the bundle of the projects: the page loads no separate theme module.

Migration, with no compatibility layer:

1. Put each project in `projects/<name>/` of the workspace root, with its project module as `index.ts`. Run `aula` from that root or below it. Two sets of projects are two workspaces, each with its own `projects/` folder.
2. In each `index.ts`, add `import { theme } from "<kit>"` and give `theme` to `defineProject`.
3. Delete the entry module that listed the projects, and the `aula` field of `package.json`.
4. Move each file that two projects import into a kit (a package). Move a kit that is in `projects/` out of it.
5. In a sources check, import each `projects/<name>/index.ts` and remove `theme` from the `missingSources` call. In tests, remove `theme` from the options of `readChapter` and `renderChapter`.
6. Make each project zip again with `aula bundle`: the page does not open an old zip.
