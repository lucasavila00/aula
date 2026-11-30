---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

A project is one TypeScript module: `export default defineProject({ title, article, storyboard, sections })`, with the section scenes imported in order. The workspace's `package.json` `"lonim"` field names one `entry` module whose default export lists the projects. `recipe.json`, the project-level `storyboard.md`, `NN-` section folders and the word "recipe" are gone: commands name a project by the slug of its title or by its index.

Math readings are removed (`readings.json`, the `--readings` option of `narrate.py`, the readings argument of `estimateNarration` and `E-READINGS`). The text of `s.say` is the spoken text: write math as words. A `say` with LaTeX is the error `E-SCENE-SAY-LATEX`.
