---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` warns `repository-layout` and `repository-import` when a repository is not in the suggested layout. A video module is `<id>/index.ts`, its chapters are directly in its folder, other code is in a video folder or `shared/`, videos import only their own folder, `shared/` and packages, and `shared/` and the theme import only `shared/` and packages. A repository of one video with no folders gets no warning. The warnings do not change the exit code unless `aula.json` has `"warningsAreErrors": true`. The reference and the `aula-video` skill describe the layout.
