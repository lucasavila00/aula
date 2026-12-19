---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula-player": minor
"@beff/aula-cloud": minor
---

Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".
