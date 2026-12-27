---
"@beff/aula-cli": patch
---

The rules of a project get the path of each video and chapter from the folder of `aula.json`, also when aula starts in a folder that is not above the project. Before, `aula check` and `aula build` with `--project` then gave wrong `project-layout` errors.
