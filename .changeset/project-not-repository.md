---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A folder with an `aula.json` is called a project in each command, error, type and text. "Repository" now means only a git repository.

| Place | Before | Now |
| --- | --- | --- |
| The option of the commands | `--repository <folder>` | `--project <folder>` |
| The rules of the method | `repository-layout`, `repository-import` | `project-layout`, `project-import` |
| The exports of `@beff/aula-method` | `repositoryLayout`, `repositoryImport` | `projectLayout`, `projectImport` |
| The hook of a rule | `repository` | `project` |
| The types of the hook | `RepositoryFacts`, `RepositoryFile`, `RepositoryModule`, `RepositoryVideo`, `RepositoryImport` | `ProjectFacts`, `ProjectFile`, `ProjectModule`, `ProjectVideo`, `ProjectImport` |
| A field of `VideoInputs` | `repositoryTheme` | `projectTheme` |
| A function of `@beff/aula` | `repositoryFindings` | `projectFindings` |

In your project, change the option, the names of the rules in `theme.ts` and the hook of your own rules.
