---
"@beff/aula-cli": patch
---

The code of the `aula` command and of the player calls the folder with `aula.json` a repository, not a "workspace": "workspace" is also the name of a group of npm packages. One error text changes with it: "…, which the repository does not have". The temporary folder of a bundle is `aula-repository-…`.

The function that bundles a repository gets esbuild from the capabilities of the run, not as a parameter: its type now shows that it starts esbuild. The commands work as before.
