---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

A project is one TypeScript module: `export default defineProject({ title, article, storyboard, chapters })`, with the chapter scenes imported in order. The workspace's `package.json` `"lonim"` field names one `entry` module whose default export lists the projects. `recipe.json`, the project-level `storyboard.md`, `NN-` chapter folders and the word "recipe" are gone: commands name a project by the slug of its title or by its index.

Math readings are removed (`readings.json`, the `--readings` option of `narrate.py`, the readings argument of `estimateNarration` and `E-READINGS`). The text of `s.say` is the spoken text: write math as words. A `say` with LaTeX is the error `E-SCENE-SAY-LATEX`.

A part of a video is a chapter, as in the web player: `chapters` in `defineProject`, `lonim chapter <project> <chapter>`, `chapters-15fps/` and `chapters-5fps/`, `chapters` in `narration.meta.json`, and codes such as `E-PROJECT-CHAPTER`. `defineScene` keeps its name.
