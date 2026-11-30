---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A project has a file format: the project zip. `aula bundle <project> <file.zip>` writes it. The zip has the source files that the project uses (found with a bundle run), its kit at `node_modules/<kit>/`, the `package.json` of each package, the other files of the project folder, and a root `package.json` whose `aula` field names the project module. `@beff/aula` and `@beff/aula-method` are not in the zip: the web app provides them.

The web app opens a zip as it opens a folder. Drop the zip on the page of `aula web` or of the Pages site, or click "Open a .zip file". The Pages site also opens `?src=<URL of the zip>`, after one click that names the host. The Pages examples are zips that the build makes with `aula bundle`.

The default export of the entry module can be one project, not only a list of projects. aula has seven commands. The aula skill names `aula bundle` for a video that the person wants to send or host.
