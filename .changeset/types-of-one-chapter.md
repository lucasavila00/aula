---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula check <chapter>` checks the types of that chapter and of what it imports. Before, TypeScript read each file of the project for one chapter, so the check took longer in a project with more chapters. Now the time of the type check does not depend on the number of chapters, and it grows only a little with the number of videos.

- A type error in another video does not stop the check of a chapter, or a command with `--video`. `aula check` with no chapter and no `--video` finds each type error.
- The code of the entry runs before its types are checked: the output of its `console.log` comes also with a type error.
