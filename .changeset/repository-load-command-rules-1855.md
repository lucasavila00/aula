---
"@beff/aula-cli": patch
---

The engine now owns the remaining rules of the repository load and of the CLI arguments: the plan of a repository, the theme error of its bundle, the lazy part findings, the package paths and file names of the Node host, the source line of a diagnostic, the language rules of `aula tokens`, the version check and the command plan. The CLI uses one host and one `run-videos` call for each repository load. The output is the same.
