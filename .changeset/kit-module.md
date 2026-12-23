---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

`theme` in `aula.json` takes only the relative path of a module, and the default export of that module is the theme. A kit is a folder of modules that a video imports with a relative path, for example `import { kit } from "../shared/my-kit/index.ts"`. A video can also import a module, a picture or a font that is next to the repository.

An entry module or a theme module with no default export gives one error at that module, with its fix.

aula-cloud installs only the packages of npm, so a kit that was a local package worked on a computer and failed after a push. A kit that is a module needs no install.

The tradeoffs:

- `theme` does not take the name of a package. To use a theme of a package, export it from a module: `export { theme as default } from "a-package";`.
- aula finds a package only in `node_modules`. It does not read `pnpm-workspace.yaml` or `workspaces` of `package.json`.
- aula does not check the types of a linked package: it is a package as any other. It checks the types of each module that a relative path imports.
- `theme` of `RepositoryFacts` always has a value.
