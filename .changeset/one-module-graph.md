---
"@beff/aula-cli": patch
---

`aula check` finds the files of a project in one way, for the code, for the types and for the rules of the theme.

- With `--video`, the rules of the theme read each module that the video loads. Before, they did not read the module of another video that it imports.
- A video that imports only a type from its chapter, without the word `type`, has no error `chapter-static-import`: that import loads nothing.
