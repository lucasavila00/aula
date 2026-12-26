---
"@beff/aula-cli": patch
---

The rules of a repository get the path of each video and chapter from the folder of `aula.json`, also when aula starts in a folder that is not above the repository. Before, `aula check` and `aula build` with `--repository` then gave wrong `repository-layout` errors.
