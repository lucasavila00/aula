# ADR 24: A project is one folder with an `aula.json`, and it has all its files

## The one unit

A project is a folder with an `aula.json`. aula has no other unit, and no other name for it.

In aula-cloud, one git repository is one project, with `aula.json` at its top. The web app shows the playlists and the videos of the project in the order of its entry module. aula-cloud adds no format of its own.

## All its files are in the folder

Each file that a video uses is in the folder of the `aula.json` or below it: a video, a chapter, shared code, a theme, a picture. So a person can copy or push the folder, and the build is the same.

- An import that leaves the folder is the error `import-outside`, in each command. So is an absolute path, and an import only for a type. No setting turns it off.
- `entry` and `theme` of `aula.json` have the same rule (`bad-entry`).
- aula reads the path as written: a symbolic link in the folder is a file of the folder. [aula-cloud refuses](45-files-of-the-cli-and-the-cloud.md) a link that leaves it.
- A package of `package.json` is not a path, and the rule does not change it. The error does not propose a package, because a local package works on one computer only.

One project has one language. Videos in two languages are two projects.
