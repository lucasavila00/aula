# ADR 58: every file of a repository is in the folder of its aula.json

## Context

A repository is a folder with an `aula.json`. A video could import a file from a folder above it. aula-cloud and the site get only the folder, and `aula build` named such a file wrongly: it made a site with no chapters, and showed no error.

## Decision

Each file that a video uses is in the folder of its `aula.json`, or in a folder below it. This is true for a video, a chapter, shared code, a theme, a picture and each other file.

```text
finance/
├── aula.json
├── index.ts                 correct
├── shared/names.ts          correct
└── compound-interest/
    └── index.ts             correct
other/
└── hello/index.ts           error: not in the folder of aula.json
```

The rules:

1. An import with a path that goes out of the folder is the error `import-outside`, in each command. So is an absolute path, and an import for the types only.
2. `entry` and `theme` of `aula.json` also name files in the folder. If not, the error is `bad-entry`.
3. Code from out of the folder comes from a package: `import { kit } from "example-kit"`. The folder of the package can be anywhere.
4. A package can also give a video, with its chapters and its files.
5. aula reads the path as the import has it. A symbolic link in the folder is a file of the folder: aula does not look where it points.

The error is at the line of the import, one time for each import. No setting turns it off.

aula does not support one repository of videos in many languages: each language is its own repository.

## Why

- The folder has all that the video needs. A person can copy it or push it, and the build is the same.
- A path that leaves the folder works on one computer only. A package has a name and a version.
- One rule is easier to follow than a rule for each kind of file.

## Consequences

- Two repositories share code with a package, or each has its own copy.
- The rules `repository-layout` and `repository-import` of the method are for the places in the folder. A theme can still turn them off.
- A symbolic link to a file out of the folder works only where that file is. aula-cloud refuses it ([ADR 45](45-files-of-the-cli-and-the-cloud.md)).
