---
"@beff/aula": minor
"@beff/aula-method": minor
---

The rules `project-layout` and `project-import` are gone. A theme that sets one of them must remove the line. `aula.json` names the files of each video, and the error `import-outside` stops an import that leaves the project. The method still recommends one folder for each video.

- `@beff/aula-method` no longer has `projectLayout` and `projectImport`.
- `ProjectFacts`, the argument of the hook `project` of a rule, has only `files`. `themes`, `modules`, `videos` and `imports` are gone, with the types `ProjectModule`, `ProjectVideo` and `ProjectImport`.
