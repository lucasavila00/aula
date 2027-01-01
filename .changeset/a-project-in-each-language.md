---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

**One install of aula-cloud can have projects in English, Brazilian Portuguese and Spanish.**

**Before:** an install had one language for all its projects, `videoLanguage` of its config, and it could only be `en`. The build of a project in another language failed.

**Now:** each project has the language of its `aula.json`, as on your computer. Nobody sets a language in aula-cloud.

- Remove `videoLanguage` from `aula-cloud-bff.jsonc`: the frontend server does not start with it.
- The MCP tool `voices` gives the voices of all the languages, and each one has its language.
- `aula build-cloud` has no option `--language`.
